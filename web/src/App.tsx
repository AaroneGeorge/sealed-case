import { useCallback, useEffect, useMemo, useState } from "react";
import { readBudget } from "./chain/contract";
import {
  chooseWallet,
  connectInjected,
  hasInjectedWallet,
  injectedChainId,
  injectedProvider,
  instantSigner,
  reconnectInjected,
  savedMode,
  type GameSigner,
} from "./chain/signer";
import { DripRefused, dripHealth, ensureGas, pingRelayer, type DripStatus, type RelayerStatus } from "./chain/status";
import { CHAIN_ID, GAME_ADDRESS, LOW_BUDGET, addressUrl } from "./config";
import { fmt, struckPrizes } from "./game/logic";
import { useGame } from "./game/useGame";
import { addResult, browserStats, parseResults, type BrowserResult } from "./game/stats";
import { BrowserStatsPanel } from "./components/Stats";
import { plainTxError } from "./game/plain";
import { PrizeColumn } from "./components/bits";
import { Profile } from "./components/Profile";
import { Lobby } from "./components/Lobby";
import { Result } from "./components/Result";
import { Play, Sealing } from "./components/Stage";

export interface GasState {
  working: boolean;
  line?: string;
  error?: string;
}

const RESULTS_KEY = "sealedcase:results";

type Page = "game" | "profile";
const pageFromHash = (): Page => (window.location.hash === "#profile" ? "profile" : "game");

export default function App() {
  // Instant mode comes back after a reload (same throwaway key); otherwise wait for the wallet.
  const [signer, setSigner] = useState<GameSigner | null>(() => (savedMode() === "burner" ? instantSigner() : null));
  const [gas, setGas] = useState<GasState>({ working: false });
  const [pendingStart, setPendingStart] = useState(false);
  const [drip, setDrip] = useState<DripStatus | null>(null);
  const [page, setPageState] = useState<Page>(pageFromHash);
  const [results, setResults] = useState<BrowserResult[]>(() => parseResults(localStorage.getItem(RESULTS_KEY)));
  const [connectError, setConnectError] = useState<string | null>(null);
  const [wrongChain, setWrongChain] = useState(false);
  const [budget, setBudget] = useState<bigint | null>(null);
  const [relayer, setRelayer] = useState<RelayerStatus | null>(null);
  const g = useGame(signer);

  const setPage = useCallback((next: Page) => {
    setPageState(next);
    const hash = next === "profile" ? "#profile" : "";
    if (window.location.hash !== hash) history.pushState(null, "", hash || window.location.pathname);
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    const onPop = () => setPageState(pageFromHash());
    window.addEventListener("popstate", onPop);
    window.addEventListener("hashchange", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("hashchange", onPop);
    };
  }, []);

  // Silent reconnect, and follow the wallet's account and network (wallet mode only).
  useEffect(() => {
    if (savedMode() === "wallet")
      void reconnectInjected()
        .then(setSigner)
        .catch(() => {});
    const eth = injectedProvider();
    if (!eth?.on) return;
    const onAccounts = () => {
      if (savedMode() === "wallet") void reconnectInjected().then(setSigner);
    };
    const onChain = (id: unknown) => setWrongChain(parseInt(String(id), 16) !== CHAIN_ID);
    eth.on("accountsChanged", onAccounts);
    eth.on("chainChanged", onChain);
    void injectedChainId().then((id) => setWrongChain(id !== null && id !== CHAIN_ID));
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts);
      eth.removeListener?.("chainChanged", onChain);
    };
  }, []);

  useEffect(() => {
    if (signer) setConnectError(null);
  }, [signer]);

  const connect = useCallback(async () => {
    setConnectError(null);
    setGas({ working: false });
    try {
      const s = await connectInjected();
      chooseWallet();
      setSigner(s);
      setWrongChain(false);
    } catch (e) {
      const err = e as { shortMessage?: string; message?: string; code?: number };
      setConnectError(plainTxError(err.shortMessage ?? err.message ?? String(e), err.code));
    }
  }, []);

  /** Starts a game; a throwaway key first makes sure it holds enough free test gas. */
  const startGame = useCallback(async () => {
    if (!signer) return;
    if (signer.kind === "burner") {
      setGas({ working: true, line: "Checking your test gas…" });
      try {
        await ensureGas(signer.address, (line) => setGas({ working: true, line }));
        setGas({ working: false });
      } catch (e) {
        setGas({
          working: false,
          error:
            e instanceof DripRefused
              ? e.message
              : "Could not check this key's test gas; the network did not answer. Try again in a moment.",
        });
        return;
      }
    }
    await g.actions.play();
  }, [signer, g.actions]);

  /** Instant mode: make (or reuse) this browser's throwaway key and show it on the profile page. */
  const goInstant = useCallback(() => {
    setConnectError(null);
    setGas({ working: false });
    setPendingStart(false);
    setSigner(instantSigner());
    setPage("profile");
  }, [setPage]);

  /** "Play" from the profile page: back to the table, and start once the resume check has run. */
  const playFromProfile = useCallback(() => {
    setPage("game");
    if (g.screen === "lobby") setPendingStart(true);
  }, [setPage, g.screen]);

  // A queued start runs once the signer's resume check has run (an unfinished game wins).
  useEffect(() => {
    if (!pendingStart || !signer || g.resuming) return;
    const t = setTimeout(() => {
      setPendingStart(false);
      if (g.screen === "lobby" && !g.busy) void startGame();
    }, 300);
    return () => clearTimeout(t);
  }, [pendingStart, signer, g.resuming, g.screen, g.busy, startGame]);

  const connectWallet = useCallback(() => {
    setPendingStart(false);
    setGas({ working: false });
    void connect();
  }, [connect]);

  // Table budget (lobby and after each game) and the relayer ping (every minute).
  useEffect(() => {
    if (g.screen === "lobby" || g.screen === "result")
      void readBudget()
        .then(setBudget)
        .catch(() => {});
  }, [g.screen]);
  useEffect(() => {
    const ping = () => {
      void pingRelayer().then(setRelayer);
      void dripHealth().then(setDrip);
    };
    ping();
    const t = setInterval(ping, 60_000);
    return () => clearInterval(t);
  }, []);

  const d = g.data;
  // "This browser" stats: record each audited game once (an abandoned game counts as 0).
  useEffect(() => {
    if (!d || !g.audit || !d.events.audited) return;
    const r: BrowserResult = {
      id: d.id.toString(),
      paid: (d.view.forfeited ? 0n : g.audit.paid).toString(),
      forfeited: d.view.forfeited,
      at: Date.now(),
    };
    setResults((list) => {
      if (list.some((x) => x.id === r.id)) return list;
      const next = addResult(list, r);
      localStorage.setItem(RESULTS_KEY, JSON.stringify(next));
      return next;
    });
  }, [d, g.audit]);
  const stats = useMemo(() => browserStats(results), [results]);

  const struck = useMemo(() => {
    if (g.audit && g.screen === "result") return struckPrizes(g.audit.values);
    return struckPrizes([...g.priv.shown].map((c) => g.priv.seen.get(c)!).filter((v) => v !== undefined));
  }, [g.audit, g.priv, g.screen]);
  const txCount = d?.events.txs.length ?? 0;

  return (
    <div className="app">
      <header className="top">
        <button
          className="brand"
          onClick={() => {
            setPage("game");
            if (g.screen === "result") g.actions.toLobby();
          }}
        >
          Sealed <span>Case</span>
        </button>
        <nav className="nav">
          <button className={`nav-link ${page === "game" ? "is-on" : ""}`} onClick={() => setPage("game")}>
            Game
          </button>
          <button className={`nav-link ${page === "profile" ? "is-on" : ""}`} onClick={() => setPage("profile")}>
            Profile
          </button>
        </nav>
        <div className="top-right">
          {d && (
            <span className="counter" title="Transactions in this game">
              Game #{d.id.toString()} · {txCount} tx
            </span>
          )}
          {signer ? (
            <button className="who" onClick={() => setPage("profile")} title="Your profile">
              {signer.kind === "burner" && <span className="who-mode">Instant</span>}
              {signer.address.slice(0, 6)}...{signer.address.slice(-4)}
            </button>
          ) : (
            <button className="btn btn-small btn-gold" onClick={goInstant} title="Make a throwaway key: no wallet needed">
              Instant mode
            </button>
          )}
        </div>
      </header>

      {relayer && !relayer.ok && (
        <div className="banner banner-warn">
          Zama&apos;s decryption network is not answering right now. Your game is safe on chain; decrypts work again
          when it is back. Every decrypt has a &quot;Decrypt again&quot; button.
        </div>
      )}
      {budget !== null && budget < LOW_BUDGET && (
        <div className="banner banner-warn">
          The table budget is low ({fmt(budget)} cUSDT). New games may fail until someone tops it up (see the README).
        </div>
      )}
      {signer?.kind === "injected" && wrongChain && (
        <div className="banner banner-warn">
          Your wallet is not on Sepolia.{" "}
          <button className="btn-link" onClick={() => void signer.ensureChain().then(() => setWrongChain(false))}>
            Switch to Sepolia
          </button>
        </div>
      )}

      {page === "profile" ? (
        <main className="main main-profile">
          <div className="center">
            <Profile
              signer={signer}
              hasWallet={hasInjectedWallet()}
              wrongChain={wrongChain}
              connectError={connectError}
              budget={budget}
              relayer={relayer}
              drip={drip}
              onInstant={goInstant}
              onConnect={connectWallet}
              onSwitchChain={() => {
                if (signer) void signer.ensureChain().then(() => setWrongChain(false));
              }}
              onPlay={playFromProfile}
            />
          </div>
        </main>
      ) : (
      <main className={`main main-${g.screen}`}>
        <PrizeColumn side="low" struck={struck} />
        <div className="center">
          {g.screen === "lobby" && (
            <Lobby
              g={g}
              signer={signer}
              hasWallet={hasInjectedWallet()}
              onConnect={() => setPage("profile")}
              onSetup={() => setPage("profile")}
              onPlay={startGame}
              gas={gas}
            />
          )}
          {g.screen === "sealing" && <Sealing g={g} />}
          {g.screen === "play" && d && <Play g={g} />}
          {g.screen === "result" && d && <Result g={g} stats={<BrowserStatsPanel s={stats} />} />}
        </div>
        <PrizeColumn side="high" struck={struck} />
      </main>
      )}

      <footer className="bottom">
        <div className="foot">
          Sepolia ·{" "}
          <a href={addressUrl(GAME_ADDRESS)} target="_blank" rel="noreferrer">
            contract
          </a>{" "}
          · values decrypted through Zama&apos;s decryption network
        </div>
        <div className="foot foot-disclaimer">
          This project is not audited, endorsed or operated by Zama. Use at your own risk.
        </div>
      </footer>
    </div>
  );
}
