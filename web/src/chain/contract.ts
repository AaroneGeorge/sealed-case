// Reads go through a public RPC; transactions go through the GameSigner.
import {
  createPublicClient,
  encodeFunctionData,
  formatLog,
  http,
  parseEventLogs,
  type Address,
  type Hex,
  type TransactionReceipt,
} from "viem";
import { sepolia } from "viem/chains";
import { sealedCaseAbi } from "../abi/sealedCase";
import { CUSDT_ADDRESS, DEPLOY_BLOCK, GAME_ADDRESS, GAS, READ_RPC } from "../config";
import type { AuditData } from "../game/logic";
import { plainTxError } from "../game/plain";
import type { GameSigner } from "./signer";

export const publicClient = createPublicClient({ chain: sepolia, transport: http(READ_RPC), pollingInterval: 2_000 });

export enum Phase {
  None = 0,
  Sealed = 1,
  Offer1 = 2,
  Offer2 = 3,
  Offer3 = 4,
  Settled = 5,
  Audited = 6,
}

export interface GameView {
  player: Address;
  phase: Phase;
  kept: number;
  openedMask: number;
  lieRound: number;
  endRound: number;
  forfeited: boolean;
  lastActionAt: number;
  dealtBlock: bigint;
  roundMask: number[];
}

export interface Handles {
  cases: Hex[];
  bluffs: Hex[];
  offers: Hex[];
  paid: Hex;
}

const game = { address: GAME_ADDRESS, abi: sealedCaseAbi } as const;

export async function readActiveGame(player: Address): Promise<bigint> {
  return publicClient.readContract({ ...game, functionName: "activeGame", args: [player] });
}

export async function readGame(id: bigint): Promise<GameView> {
  const r = await publicClient.readContract({ ...game, functionName: "getGame", args: [id] });
  return {
    player: r[0],
    phase: r[1] as Phase,
    kept: r[2],
    openedMask: r[3],
    lieRound: r[4],
    endRound: r[5],
    forfeited: r[6],
    lastActionAt: r[7],
    dealtBlock: r[8],
    roundMask: [...r[9]],
  };
}

export async function readHandles(id: bigint): Promise<Handles> {
  const r = await publicClient.readContract({ ...game, functionName: "handlesOf", args: [id] });
  return { cases: [...r[0]], bluffs: [...r[1]], offers: [...r[2]], paid: r[3] };
}

export async function readKeptReadable(id: bigint): Promise<boolean> {
  return publicClient.readContract({ ...game, functionName: "keptReadable", args: [id] });
}

export async function readAuditHandles(id: bigint): Promise<Hex[]> {
  return [...(await publicClient.readContract({ ...game, functionName: "auditHandles", args: [id] }))];
}

export async function readBudget(): Promise<bigint> {
  return publicClient.readContract({ ...game, functionName: "budget" });
}

export async function readConfidentialBalanceHandle(owner: Address): Promise<Hex> {
  return publicClient.readContract({
    address: CUSDT_ADDRESS,
    abi: [
      {
        type: "function",
        name: "confidentialBalanceOf",
        stateMutability: "view",
        inputs: [{ name: "account", type: "address" }],
        outputs: [{ name: "", type: "bytes32" }],
      },
    ] as const,
    functionName: "confidentialBalanceOf",
    args: [owner],
  });
}

// ------------------------------------------------------------------ events

export interface GameEvents {
  dealt?: { block: bigint; tx: Hex; cases: Hex[]; bluffs: Hex[] };
  opened: { round: number; block: bigint; tx: Hex; cases: number[] }[];
  lie?: { round: number; tx: Hex };
  settled?: { block: bigint; tx: Hex; endRound: number; forfeited: boolean; basis: Hex };
  audited?: AuditData;
  /** Distinct transactions that touched this game, oldest first. */
  txs: Hex[];
}

const MAX_RANGE = 49_000n; // the public RPC refuses ranges over 50,000 blocks

async function getLogsChunked(from: bigint, args: { id?: bigint; player?: Address }, newestFirst = false) {
  const latest = await publicClient.getBlockNumber();
  const out: Awaited<ReturnType<typeof publicClient.getLogs>> = [];
  const ranges: [bigint, bigint][] = [];
  for (let a = from; a <= latest; a += MAX_RANGE + 1n)
    ranges.push([a, a + MAX_RANGE > latest ? latest : a + MAX_RANGE]);
  if (newestFirst) ranges.reverse();
  for (const [fromBlock, toBlock] of ranges) {
    const topics: (Hex | null)[] = [];
    if (args.id !== undefined) topics.push(`0x${args.id.toString(16).padStart(64, "0")}`);
    else if (args.player) topics.push(null, `0x${args.player.slice(2).toLowerCase().padStart(64, "0")}`);
    const logs = await publicClient.request({
      method: "eth_getLogs",
      params: [
        {
          address: GAME_ADDRESS,
          fromBlock: `0x${fromBlock.toString(16)}`,
          toBlock: `0x${toBlock.toString(16)}`,
          // topic0 left open: every event of this contract, filtered by the indexed id (or player)
          topics: [null, ...topics] as never,
        },
      ],
    });
    out.push(...(logs as never[]).map((l) => formatLog(l) as never));
    if (newestFirst && out.length) break;
  }
  return out;
}

/** Every event of one game, read from its sealing block on. */
export async function readGameEvents(id: bigint, fromBlock: bigint): Promise<GameEvents> {
  const raw = await getLogsChunked(fromBlock > 0n ? fromBlock : DEPLOY_BLOCK, { id });
  const logs = parseEventLogs({ abi: sealedCaseAbi, logs: raw as never });
  const ev: GameEvents = { opened: [], txs: [] };
  for (const l of logs) {
    if (!ev.txs.includes(l.transactionHash)) ev.txs.push(l.transactionHash);
    switch (l.eventName) {
      case "Dealt":
        ev.dealt = {
          block: l.blockNumber,
          tx: l.transactionHash,
          cases: [...l.args.values],
          bluffs: [...l.args.bluffs],
        };
        break;
      case "Opened":
        ev.opened.push({ round: l.args.round, block: l.blockNumber, tx: l.transactionHash, cases: [...l.args.cases] });
        break;
      case "LieDetectorUsed":
        ev.lie = { round: l.args.round, tx: l.transactionHash };
        break;
      case "Settled":
        ev.settled = {
          block: l.blockNumber,
          tx: l.transactionHash,
          endRound: l.args.endRound,
          forfeited: l.args.forfeited,
          basis: l.args.basis,
        };
        break;
      case "Audited":
        ev.audited = {
          values: [...l.args.values],
          bluffs: [...l.args.bluffs],
          offers: [...l.args.offers],
          paid: l.args.paid,
          expectedPaid: l.args.expectedPaid,
          exact: l.args.exact,
          paidInFull: l.args.paidInFull,
          txHash: l.transactionHash,
          block: l.blockNumber,
        };
        break;
    }
  }
  return ev;
}

/** The player's most recent game id, from Dealt events (newest block ranges first). */
export async function findLastGame(player: Address): Promise<bigint | null> {
  const raw = await getLogsChunked(DEPLOY_BLOCK, { player }, true);
  const dealt = parseEventLogs({ abi: sealedCaseAbi, logs: raw as never, eventName: "Dealt" });
  if (!dealt.length) return null;
  return dealt.reduce((m, l) => (l.args.id > m ? l.args.id : m), 0n);
}

// ------------------------------------------------------------------ transactions

export class TxError extends Error {
  constructor(
    message: string,
    readonly hash?: Hex,
    readonly rejected = false,
  ) {
    super(message);
  }
}

function plainError(e: unknown): TxError {
  const err = e as { shortMessage?: string; message?: string; code?: number; cause?: { code?: number } };
  const code = err.code ?? err.cause?.code;
  const raw = err.shortMessage ?? err.message ?? String(e);
  const msg = plainTxError(raw, code);
  return new TxError(msg, undefined, code === 4001 || /cancelled/.test(msg));
}

/**
 * Fees from the chain's own numbers (4x the base fee as headroom), so the wallet does not hold back its own,
 * much larger default for a hand-set 8M gas limit. A player with a few faucet drops can then start a game.
 */
export async function suggestFees(): Promise<{ maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } | object> {
  try {
    const [block, tip] = await Promise.all([publicClient.getBlock(), publicClient.estimateMaxPriorityFeePerGas()]);
    if (block.baseFeePerGas === null) return {};
    const priority = tip * 2n > 100_000n ? tip * 2n : 100_000n;
    return { maxFeePerGas: block.baseFeePerGas * 4n + priority, maxPriorityFeePerGas: priority };
  } catch {
    return {}; // let the wallet decide
  }
}

/**
 * Sends one call with a hand-set gas limit and waits for it to be mined.
 * `onHash` fires as soon as the wallet returns the hash, so the screen can link the transaction at once.
 */
async function send(
  signer: GameSigner,
  data: Hex,
  gas: bigint,
  onHash?: (h: Hex) => void,
): Promise<TransactionReceipt> {
  await signer.ensureChain();
  const fees = await suggestFees();
  let hash: Hex;
  try {
    hash = await signer.walletClient.sendTransaction({
      account: signer.walletClient.account ?? signer.address,
      chain: sepolia,
      to: GAME_ADDRESS,
      data,
      gas,
      ...fees,
    });
  } catch (e) {
    throw plainError(e);
  }
  onHash?.(hash);
  const rc = await publicClient.waitForTransactionReceipt({ hash, timeout: 5 * 60_000 });
  if (rc.status !== "success") throw new TxError("The transaction was mined but reverted.", hash);
  return rc;
}

type OnHash = (h: Hex) => void;
const enc = encodeFunctionData;

export async function txStart(signer: GameSigner, onHash?: OnHash) {
  const rc = await send(signer, enc({ abi: sealedCaseAbi, functionName: "start" }), GAS.start, onHash);
  const [dealt] = parseEventLogs({ abi: sealedCaseAbi, logs: rc.logs, eventName: "Dealt" });
  if (!dealt) throw new TxError("Sealed, but the Dealt event is missing from the receipt.", rc.transactionHash);
  return { rc, id: dealt.args.id };
}

export const txPickAndOpen = (s: GameSigner, id: bigint, keep: number, cases: number[], onHash?: OnHash) =>
  send(s, enc({ abi: sealedCaseAbi, functionName: "pickAndOpen", args: [id, keep, cases] }), GAS.play, onHash);

export const txOpen = (s: GameSigner, id: bigint, cases: number[], onHash?: OnHash) =>
  send(s, enc({ abi: sealedCaseAbi, functionName: "open", args: [id, cases] }), GAS.play, onHash);

export const txLieDetector = (s: GameSigner, id: bigint, onHash?: OnHash) =>
  send(s, enc({ abi: sealedCaseAbi, functionName: "lieDetector", args: [id] }), GAS.lieDetector, onHash);

export const txDeal = (s: GameSigner, id: bigint, onHash?: OnHash) =>
  send(s, enc({ abi: sealedCaseAbi, functionName: "deal", args: [id] }), GAS.play, onHash);

export const txKeepCase = (s: GameSigner, id: bigint, onHash?: OnHash) =>
  send(s, enc({ abi: sealedCaseAbi, functionName: "keepCase", args: [id] }), GAS.play, onHash);

export const txPublishAudit = (s: GameSigner, id: bigint, clear: Hex, proof: Hex, onHash?: OnHash) =>
  send(s, enc({ abi: sealedCaseAbi, functionName: "publishAudit", args: [id, clear, proof] }), GAS.play, onHash);
