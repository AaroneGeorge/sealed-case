import { useCallback, useEffect, useMemo, useState } from "react";
import { readBudget } from "./chain/contract";
import { pingRelayer, type RelayerStatus } from "./chain/fhe";
import {
  connectInjected,
  hasInjectedWallet,
  injectedChainId,
  injectedProvider,
  reconnectInjected,
  type GameSigner,
} from "./chain/signer";
import { CHAIN_ID, GAME_ADDRESS, LOW_BUDGET, addressUrl } from "./config";
import {
  chipCheckedOnChain,
  chipSealedBefore,
  chipStayedSealed,
  chipWhatYouSaw,
  dealtMatches,
  basisMatches,
  fmt,
  struckPrizes,
} from "./game/logic";
import { useGame } from "./game/useGame";
import { Chips, PrizeColumn } from "./components/bits";
import { Lobby } from "./components/Lobby";
import { Result } from "./components/Result";
import { Play, Sealing } from "./components/Stage";

export default function App() {
  const [signer, setSigner] = useState<GameSigner | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [wrongChain, setWrongChain] = useState(false);
  const [budget, setBudget] = useState<bigint | null>(null);
  const [relayer, setRelayer] = useState<RelayerStatus | null>(null);
  const g = useGame(signer);

  // Silent reconnect, and follow the wallet's account and network.
  useEffect(() => {
    void reconnectInjected()
      .then(setSigner)
      .catch(() => {});
    const eth = injectedProvider();
    if (!eth?.on) return;
    const onAccounts = () => void reconnectInjected().then(setSigner);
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
    try {
      setSigner(await connectInjected());
      setWrongChain(false);
    } catch (e) {
      setConnectError((e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message);
    }
  }, []);

  // Table budget (lobby and after each game) and the relayer ping (every minute).
  useEffect(() => {
    if (g.screen === "lobby" || g.screen === "result")
      void readBudget()
        .then(setBudget)
        .catch(() => {});
  }, [g.screen]);
  useEffect(() => {
    const ping = () => void pingRelayer().then(setRelayer);
    ping();
    const t = setInterval(ping, 60_000);
    return () => clearInterval(t);
  }, []);

  const d = g.data;
  const chips = useMemo(
    () => [
      chipSealedBefore(
        d?.events.dealt?.block,
        d?.events.opened.find((o) => o.round === 1)?.block,
        dealtMatches(d?.events.dealt, d?.handles),
      ),
      chipStayedSealed(g.readings),
      chipCheckedOnChain(g.audit),
      chipWhatYouSaw(
        g.priv.seen,
        g.priv.offers,
        g.audit,
        basisMatches(d?.events.settled?.basis, d?.view.endRound ?? 0, d?.view.kept ?? 0, d?.handles),
      ),
    ],
    [d, g.readings, g.audit, g.priv],
  );
  const struck = useMemo(() => {
    if (g.audit && g.screen === "result") return struckPrizes(g.audit.values);
    return struckPrizes([...g.priv.shown].map((c) => g.priv.seen.get(c)!).filter((v) => v !== undefined));
  }, [g.audit, g.priv, g.screen]);
  const txCount = d?.events.txs.length ?? 0;

  return (
    <div className="app">
      <header className="top">
        <button className="brand" onClick={g.screen === "result" ? g.actions.toLobby : undefined}>
          Sealed <span>Case</span>
        </button>
        <div className="top-right">
          {d && (
            <span className="counter" title="Transactions in this game">
              Game #{d.id.toString()} · {txCount} tx
            </span>
          )}
          {signer ? (
            <a className="who" href={addressUrl(signer.address)} target="_blank" rel="noreferrer">
              {signer.address.slice(0, 6)}...{signer.address.slice(-4)}
            </a>
          ) : (
            <button className="btn btn-small" onClick={connect} disabled={!hasInjectedWallet()}>
              Connect wallet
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
      {signer && wrongChain && (
        <div className="banner banner-warn">
          Your wallet is not on Sepolia.{" "}
          <button className="btn-link" onClick={() => void signer.ensureChain().then(() => setWrongChain(false))}>
            Switch to Sepolia
          </button>
        </div>
      )}

      <main className={`main main-${g.screen}`}>
        <PrizeColumn side="low" struck={struck} />
        <div className="center">
          {g.screen === "lobby" && (
            <Lobby
              g={g}
              connected={!!signer}
              hasWallet={hasInjectedWallet()}
              onConnect={connect}
              connectError={connectError}
              budget={budget}
              relayer={relayer}
            />
          )}
          {g.screen === "sealing" && <Sealing g={g} />}
          {g.screen === "play" && d && <Play g={g} />}
          {g.screen === "result" && d && <Result g={g} />}
        </div>
        <PrizeColumn side="high" struck={struck} />
      </main>

      <footer className="bottom">
        <Chips chips={chips} />
        <div className="foot">
          Sepolia ·{" "}
          <a href={addressUrl(GAME_ADDRESS)} target="_blank" rel="noreferrer">
            contract
          </a>{" "}
          · values decrypted through Zama&apos;s decryption network
        </div>
      </footer>
    </div>
  );
}
