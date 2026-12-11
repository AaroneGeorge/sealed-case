// The game loop as the browser drives it. On-chain state is the source of truth (re-read after every
// transaction and on load); decrypted values live only in this browser (and in the SDK's cache).
import { useCallback, useEffect, useRef, useState } from "react";
import type { Hex } from "viem";
import {
  Phase,
  TxError,
  findLastGame,
  publicClient,
  readActiveGame,
  readAuditHandles,
  readConfidentialBalanceHandle,
  readGame,
  readGameEvents,
  readHandles,
  readKeptReadable,
  txDeal,
  txKeepCase,
  txLieDetector,
  txOpen,
  txPickAndOpen,
  txPublishAudit,
  txStart,
  type GameEvents,
  type GameView,
  type Handles,
} from "../chain/contract";
import type { GameSigner } from "../chain/signer";
import { CUSDT_ADDRESS } from "../config";
import { maskToCases, roundsPlayed, type AuditData } from "./logic";
import { plainDecryptError, plainTxError } from "./plain";

// The Zama SDK (and its WASM loaders) is the heavy part of the app: load it only once a player is connected.
const fhe = () => import("../chain/fhe");

export type Screen = "lobby" | "sealing" | "play" | "result";
export type StepState = "todo" | "doing" | "done" | "error";

export interface TxLine {
  label: string;
  state: StepState;
  hash?: Hex;
  error?: string;
}

export interface DecryptLine {
  state: "idle" | "need-permit" | "working" | "ok" | "error";
  label: string;
  error?: string;
}

export interface PrivateValues {
  /** Case index -> value decrypted in this browser. */
  seen: Map<number, bigint>;
  /** Cases whose flip has played on screen (a subset of `seen`). */
  shown: Set<number>;
  /** Offers decrypted, per round. */
  offers: (bigint | undefined)[];
  bluff?: { round: number; value: boolean };
  paid?: bigint;
  balance?: bigint;
}

export interface GameData {
  id: bigint;
  view: GameView;
  handles: Handles;
  events: GameEvents;
}

const FLIP_MS = 1200;
const emptyPrivate = (): PrivateValues => ({
  seen: new Map(),
  shown: new Set(),
  offers: [undefined, undefined, undefined],
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lastKey = (a: string) => `sealedcase:last:${a.toLowerCase()}`;
const rawText = (e: unknown) =>
  (e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error)?.message ?? String(e);
/** Error text for a transaction step (TxError is already in plain words). */
const txText = (e: unknown) => (e instanceof TxError ? e.message : plainTxError(rawText(e)));
/** Error text for a decryption step. */
const decryptText = (e: unknown) => (e instanceof TxError ? e.message : plainDecryptError(rawText(e)));

export function useGame(signer: GameSigner | null) {
  const [screen, setScreen] = useState<Screen>("lobby");
  const [resuming, setResuming] = useState(false);
  const [data, setData] = useState<GameData | null>(null);
  const [priv, setPriv] = useState<PrivateValues>(emptyPrivate);
  const [readings, setReadings] = useState<boolean[]>([]);
  const [tx, setTx] = useState<TxLine | null>(null);
  const [decrypt, setDecrypt] = useState<DecryptLine>({ state: "idle", label: "" });
  const [audit, setAudit] = useState<AuditData | null>(null);
  const [auditSteps, setAuditSteps] = useState<{ open: StepState; write: StepState; error?: string; hash?: Hex }>({
    open: "todo",
    write: "todo",
  });
  const [flipping, setFlipping] = useState(false);
  const [balanceLine, setBalanceLine] = useState<DecryptLine>({ state: "idle", label: "" });
  const [lastGameId, setLastGameId] = useState<bigint | null>(null);

  const signerRef = useRef(signer);
  const dataRef = useRef(data);
  const privRef = useRef(priv);
  const busy = useRef(false);
  const permitOk = useRef(false);
  const auditing = useRef(false);
  signerRef.current = signer;
  dataRef.current = data;
  privRef.current = priv;

  const updPriv = (f: (p: PrivateValues) => PrivateValues) =>
    setPriv((p) => {
      const n = f(p);
      privRef.current = n;
      return n;
    });

  // ---------------------------------------------------------------- reads

  /** Re-reads the game; after a transaction, waits until the read node has its block. */
  const refresh = useCallback(async (id: bigint, minBlock?: bigint): Promise<GameData> => {
    if (minBlock !== undefined) {
      for (let i = 0; i < 15 && (await publicClient.getBlockNumber()) < minBlock; i++) await sleep(1500);
    }
    const view = await readGame(id);
    const [handles, events] = await Promise.all([readHandles(id), readGameEvents(id, view.dealtBlock)]);
    const d = { id, view, handles, events };
    dataRef.current = d;
    setData(d);
    if (events.audited) setAudit(events.audited);
    return d;
  }, []);

  const readLive = useCallback(async (id: bigint) => {
    // The check is about play: once a game is settled its board is public by design.
    const cur = dataRef.current;
    if (cur && cur.id === id && cur.view.phase >= Phase.Settled) return;
    try {
      const r = await readKeptReadable(id);
      setReadings((x) => [...x, r]);
    } catch {
      /* a failed read is not a reading */
    }
  }, []);

  // ---------------------------------------------------------------- private decrypts

  /** Decrypts everything the player may see and has not seen yet. Never blocks on-chain play. */
  const decryptPending = useCallback(async (opts: { animate: boolean; userClick?: boolean; force?: boolean }) => {
    const s = signerRef.current;
    const d = dataRef.current;
    if (!s || !d) return;
    // `force` asks again for everything (the SDK answers from its cache when it can).
    const p = opts.force ? emptyPrivate() : privRef.current;
    const { view, handles, events } = d;
    const want: { h: Hex; apply: (v: bigint | boolean, p: PrivateValues) => void }[] = [];
    const newCases: number[] = [];
    for (const c of maskToCases(view.openedMask)) {
      if (p.seen.has(c)) continue;
      newCases.push(c);
      want.push({ h: handles.cases[c], apply: (v, q) => q.seen.set(c, v as bigint) });
    }
    const n = roundsPlayed(view.roundMask);
    for (let r = 0; r < n; r++) {
      if (p.offers[r] !== undefined) continue;
      want.push({ h: handles.offers[r], apply: (v, q) => (q.offers[r] = v as bigint) });
    }
    if (view.lieRound && !p.bluff) {
      const round = view.lieRound;
      want.push({ h: handles.bluffs[round - 1], apply: (v, q) => (q.bluff = { round, value: Boolean(v) }) });
    }
    if (view.phase >= Phase.Settled && !view.forfeited && p.paid === undefined) {
      want.push({ h: handles.paid, apply: (v, q) => (q.paid = v as bigint) });
    }
    if (!want.length) return;

    const label =
      view.phase >= Phase.Settled
        ? "Decrypting your payout, for your eyes only"
        : view.lieRound && !p.bluff && newCases.length === 0
          ? "Asking the chain if he is lying, for your eyes only"
          : "Decrypting for your eyes only";

    if (!permitOk.current) {
      permitOk.current = await (await fhe()).hasPermit(s);
      // A throwaway key signs the permit itself, with no popup, so it never needs the first click.
      if (!permitOk.current && !opts.userClick && s.kind !== "burner") {
        setDecrypt({ state: "need-permit", label });
        return;
      }
    }
    setDecrypt({ state: "working", label });
    try {
      const { decryptPrivate, grantPermit } = await fhe();
      if (!permitOk.current) {
        await grantPermit(s);
        permitOk.current = true;
      }
      const res = await decryptPrivate(
        s,
        want.map((w) => w.h),
      );
      // Order the new cases as they were opened (latest round last), so the flips follow the player's taps.
      const order = events.opened.flatMap((o) => o.cases).filter((c) => newCases.includes(c));
      for (const c of newCases) if (!order.includes(c)) order.push(c);
      updPriv((q) => {
        const nq: PrivateValues = { ...q, seen: new Map(q.seen), shown: new Set(q.shown), offers: [...q.offers] };
        for (const w of want) w.apply(res[w.h], nq);
        if (!opts.animate) for (const c of newCases) nq.shown.add(c);
        return nq;
      });
      setDecrypt({ state: "ok", label });
      if (opts.animate && order.length) {
        setFlipping(true);
        for (const c of order) {
          await sleep(FLIP_MS);
          updPriv((q) => ({ ...q, shown: new Set(q.shown).add(c) }));
        }
        await sleep(600);
        setFlipping(false);
      }
    } catch (e) {
      setFlipping(false);
      setDecrypt({ state: "error", label, error: decryptText(e) });
    }
  }, []);

  const decryptBalance = useCallback(async () => {
    const s = signerRef.current;
    if (!s) return;
    const label = "Reading your cUSDT balance, for your eyes only";
    setBalanceLine({ state: "working", label });
    try {
      const { decryptPrivate, grantPermit } = await fhe();
      if (!permitOk.current) {
        await grantPermit(s);
        permitOk.current = true;
      }
      const h = await readConfidentialBalanceHandle(s.address);
      const r = await decryptPrivate(s, [h], CUSDT_ADDRESS);
      updPriv((q) => ({ ...q, balance: r[h] as bigint }));
      setBalanceLine({ state: "ok", label });
    } catch (e) {
      setBalanceLine({ state: "error", label, error: decryptText(e) });
    }
  }, []);

  // ---------------------------------------------------------------- audit (after the payout)

  const runAudit = useCallback(async () => {
    const s = signerRef.current;
    const d = dataRef.current;
    if (!s || !d || auditing.current) return;
    if (d.events.audited) {
      setAudit(d.events.audited);
      setAuditSteps({ open: "done", write: "done", hash: d.events.audited.txHash as Hex });
      return;
    }
    if (d.view.phase !== Phase.Settled) return;
    auditing.current = true;
    setAuditSteps({ open: "doing", write: "todo" });
    try {
      const handles = await readAuditHandles(d.id);
      const pub = await (await fhe()).decryptPublic(s, handles);
      setAuditSteps({ open: "done", write: "doing" });
      let hash: Hex | undefined;
      try {
        const rc = await txPublishAudit(s, d.id, pub.abiEncodedClearValues, pub.decryptionProof, (h) => {
          hash = h;
          setAuditSteps({ open: "done", write: "doing", hash: h });
        });
        hash = rc.transactionHash;
        await refresh(d.id, rc.blockNumber);
      } catch (e) {
        // Someone else may have audited this game meanwhile: then the event is there and all is well.
        const again = await refresh(d.id);
        if (!again.events.audited) throw e;
        hash = again.events.audited.txHash as Hex;
      }
      setAuditSteps({ open: "done", write: "done", hash });
    } catch (e) {
      setAuditSteps((x) => ({
        open: x.open === "doing" ? "error" : x.open,
        write: x.write === "doing" ? "error" : x.write,
        error: decryptText(e),
        hash: x.hash,
      }));
    } finally {
      auditing.current = false;
    }
  }, [refresh]);

  // ---------------------------------------------------------------- transactions

  /** Runs one transaction with a status line; returns the receipt block, or null if it failed. */
  const step = useCallback(
    async (
      label: string,
      run: (onHash: (h: Hex) => void) => Promise<{ blockNumber: bigint; transactionHash: Hex }>,
    ) => {
      if (busy.current) return null;
      busy.current = true;
      setTx({ label, state: "doing" });
      try {
        const rc = await run((hash) => setTx({ label, state: "doing", hash }));
        setTx({ label, state: "done", hash: rc.transactionHash });
        return rc;
      } catch (e) {
        setTx({ label, state: "error", hash: e instanceof TxError ? e.hash : undefined, error: txText(e) });
        return null;
      } finally {
        busy.current = false;
      }
    },
    [],
  );

  const resetGame = () => {
    setData(null);
    dataRef.current = null;
    updPriv(emptyPrivate);
    setReadings([]);
    setAudit(null);
    setAuditSteps({ open: "todo", write: "todo" });
    setDecrypt({ state: "idle", label: "" });
    setBalanceLine({ state: "idle", label: "" });
    setFlipping(false);
  };

  const play = useCallback(async () => {
    const s = signerRef.current;
    if (!s || busy.current) return;
    resetGame();
    setScreen("sealing");
    let id = 0n;
    const rc = await step("Sealing 8 cases with on-chain encrypted randomness", async (onHash) => {
      const r = await txStart(s, onHash);
      id = r.id;
      return r.rc;
    });
    if (!rc) {
      setScreen("lobby");
      return;
    }
    localStorage.setItem(lastKey(s.address), id.toString());
    await refresh(id, rc.blockNumber);
    void readLive(id);
    await sleep(1200); // let the last lock land
    setScreen("play");
  }, [refresh, readLive, step]);

  const afterPlayTx = useCallback(
    async (rc: { blockNumber: bigint } | null) => {
      const d = dataRef.current;
      if (!rc || !d) return;
      await refresh(d.id, rc.blockNumber);
      void readLive(d.id);
      await decryptPending({ animate: true });
    },
    [refresh, readLive, decryptPending],
  );

  const pickAndOpen = useCallback(
    async (keep: number, cases: number[]) => {
      const s = signerRef.current;
      const d = dataRef.current;
      if (!s || !d) return;
      await afterPlayTx(await step("Opening 3 cases on chain", (h) => txPickAndOpen(s, d.id, keep, cases, h)));
    },
    [afterPlayTx, step],
  );

  const openMore = useCallback(
    async (cases: number[]) => {
      const s = signerRef.current;
      const d = dataRef.current;
      if (!s || !d) return;
      const n = cases.length;
      await afterPlayTx(await step(`Opening ${n} case${n > 1 ? "s" : ""} on chain`, (h) => txOpen(s, d.id, cases, h)));
    },
    [afterPlayTx, step],
  );

  const lie = useCallback(async () => {
    const s = signerRef.current;
    const d = dataRef.current;
    if (!s || !d) return;
    const rc = await step("Lie Detector: asking the chain", (h) => txLieDetector(s, d.id, h));
    if (!rc) return;
    await refresh(d.id, rc.blockNumber);
    void readLive(d.id);
    await decryptPending({ animate: false });
  }, [refresh, readLive, decryptPending, step]);

  const settle = useCallback(
    async (kind: "deal" | "keep") => {
      const s = signerRef.current;
      const d = dataRef.current;
      if (!s || !d) return;
      const rc = await step("Paying you in confidential cUSDT", (h) =>
        kind === "deal" ? txDeal(s, d.id, h) : txKeepCase(s, d.id, h),
      );
      if (!rc) return;
      await refresh(d.id, rc.blockNumber);
      setScreen("result");
      void decryptPending({ animate: false });
      void runAudit();
    },
    [refresh, decryptPending, runAudit, step],
  );

  /** Shows a finished game (resume or "see your last game"). */
  const showGame = useCallback(
    async (id: bigint) => {
      resetGame();
      const d = await refresh(id);
      void readLive(id);
      setScreen("result");
      void decryptPending({ animate: false });
      if (d.view.phase === Phase.Settled || d.view.phase === Phase.Audited) void runAudit();
    },
    [refresh, readLive, decryptPending, runAudit],
  );

  const toLobby = useCallback(() => {
    setScreen("lobby");
    setTx(null);
  }, []);

  // ---------------------------------------------------------------- resume on connect

  useEffect(() => {
    resetGame();
    setScreen("lobby");
    setTx(null);
    setLastGameId(null);
    permitOk.current = false;
    if (!signer) return;
    void fhe(); // start fetching the SDK while the game is looked up
    let stop = false;
    (async () => {
      setResuming(true);
      try {
        const active = await readActiveGame(signer.address);
        if (stop) return;
        if (active !== 0n) {
          const d = await refresh(active);
          if (stop) return;
          void readLive(active);
          setScreen("play");
          permitOk.current = await (await fhe()).hasPermit(signer);
          if (d.view.phase >= Phase.Offer1) void decryptPending({ animate: false });
          return;
        }
        const stored = localStorage.getItem(lastKey(signer.address));
        const last = stored ? BigInt(stored) : await findLastGame(signer.address);
        if (stop || !last) return;
        const v = await readGame(last);
        if (stop || v.player.toLowerCase() !== signer.address.toLowerCase()) return;
        setLastGameId(last);
        // A paid game still waiting for its audit: finish it.
        if (v.phase === Phase.Settled && !v.forfeited) {
          permitOk.current = await (await fhe()).hasPermit(signer);
          await showGame(last);
        }
      } catch {
        /* resume is best effort; the lobby still works */
      } finally {
        if (!stop) setResuming(false);
      }
    })();
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signer?.address]);

  // Live check of "your case stayed sealed" while a game is in play.
  useEffect(() => {
    if (screen !== "play" || !data) return;
    const id = data.id;
    const t = setInterval(() => void readLive(id), 20_000);
    return () => clearInterval(t);
  }, [screen, data?.id, readLive]);

  return {
    screen,
    resuming,
    data,
    priv,
    readings,
    tx,
    decrypt,
    audit,
    auditSteps,
    flipping,
    balanceLine,
    lastGameId,
    busy: tx?.state === "doing",
    actions: {
      play,
      pickAndOpen,
      openMore,
      lie,
      deal: () => settle("deal"),
      keepCase: () => settle("keep"),
      decryptNow: () => decryptPending({ animate: true, userClick: true }),
      decryptAgain: () => decryptPending({ animate: false, userClick: true, force: true }),
      decryptBalance,
      retryAudit: runAudit,
      showGame,
      toLobby,
    },
  };
}

export type GameApi = ReturnType<typeof useGame>;
