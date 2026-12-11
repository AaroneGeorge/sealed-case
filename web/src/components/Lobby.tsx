// The lobby: the hook, how a round works, the two numbers, and the judges' box.
import { FAUCETS, GAME_ADDRESS, LOW_BUDGET, addressUrl } from "../config";
import type { GameSigner } from "../chain/signer";
import type { DripStatus, RelayerStatus } from "../chain/status";
import type { GasState } from "../App";
import { fmt } from "../game/logic";
import type { GameApi } from "../game/useGame";
import { Spinner, TxStatus } from "./bits";
import { Case, CaseGrid } from "./Cases";

interface Props {
  g: GameApi;
  signer: GameSigner | null;
  hasWallet: boolean;
  onConnect: () => void;
  onInstant: () => void;
  onPlay: () => void;
  gas: GasState;
  connectError: string | null;
  budget: bigint | null;
  relayer: RelayerStatus | null;
  drip: DripStatus | null;
}

const Faucets = () => (
  <>
    {FAUCETS.map((f, i) => (
      <span key={f.url}>
        {i > 0 && " or "}
        <a href={f.url} target="_blank" rel="noreferrer">
          {f.name}
        </a>
      </span>
    ))}
  </>
);

export function Lobby(p: Props) {
  const { g, signer, hasWallet, onConnect, onInstant, onPlay, gas, connectError, budget, relayer, drip } = p;
  const connected = !!signer;
  const waiting = g.resuming || gas.working;
  return (
    <section className="lobby">
      <div className="hero">
        <h1 className="title">
          Sealed <span>Case</span>
        </h1>
        <p className="hook">
          Eight sealed cases and a banker who has already looked inside yours. His offer is a tell, one time in four he
          bluffs, and nobody can see what he saw: not you, not us, not the chain.
        </p>
        <CaseGrid>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <Case key={i} index={i} look="sealed" flipped={false} />
          ))}
        </CaseGrid>
        <ol className="how">
          <li>
            <b>Keep one case, open three.</b> They open for your eyes only.
          </li>
          <li>
            <b>The banker makes an offer.</b> High offer = he thinks your case is above average. 1 call in 4 is a bluff.
          </li>
          <li>
            <b>Deal, or no deal.</b> Once a game, the Lie Detector tells you if he is bluffing, for 20 % of your
            winnings.
          </li>
        </ol>
        <p className="numbers">
          Coin-flip players average <b>51.66</b>. The best reader averages <b>66.07</b>.
          <span> Your decisions are worth 14.4 cUSDT a game.</span>
        </p>
        <div className="actions">
          {connected ? (
            <button className="btn btn-gold btn-xl" disabled={g.busy || waiting} onClick={onPlay}>
              {waiting ? (
                <>
                  <Spinner /> {gas.working ? (gas.line ?? "Getting free test gas…") : "Looking for your game"}
                </>
              ) : (
                "Play"
              )}
            </button>
          ) : (
            <>
              <button className="btn btn-gold btn-xl" onClick={onInstant}>
                Play instantly <small>(no wallet)</small>
              </button>
              <button className="btn btn-lg" onClick={onConnect} disabled={!hasWallet}>
                Connect wallet
              </button>
            </>
          )}
          {connected && g.lastGameId !== null && !g.resuming && (
            <button className="btn" onClick={() => g.actions.showGame(g.lastGameId!)}>
              See your last game (#{g.lastGameId.toString()})
            </button>
          )}
        </div>
        {signer?.kind === "injected" && !waiting && (
          <p className="muted-line">
            <button className="btn-link" onClick={onInstant}>
              Play instantly instead (no wallet)
            </button>
          </p>
        )}
        {!hasWallet && !connected && (
          <p className="muted-line">No browser wallet here? Play instantly: nothing to install.</p>
        )}
        {gas.error && (
          <div className="err">
            {gas.error}{" "}
            {hasWallet && (
              <button className="btn-link" onClick={onConnect}>
                Connect wallet
              </button>
            )}
            <div className="faucets">
              Test ETH: <Faucets />
            </div>
          </div>
        )}
        {connectError && <p className="err">{connectError}</p>}
        <TxStatus tx={g.tx?.state === "error" ? g.tx : null} />
      </div>

      <aside className="judges">
        <h3>For judges: 3 steps</h3>
        <p className="free">
          Free to play: no stake, no token setup. Prizes are paid in confidential cUSDT on Sepolia.
        </p>
        <ol>
          <li>
            Press <b>Play instantly</b>: no wallet, no popups. A throwaway key in this browser gets free test gas.
          </li>
          <li>
            Or connect MetaMask with a little Sepolia ETH (a game costs well under 0.001): <Faucets />.
          </li>
          <li>About two minutes a game. Tap a chip at the bottom to see every check behind it.</li>
        </ol>
        <dl>
          <dt>Table budget</dt>
          <dd>
            {budget === null ? "..." : `${fmt(budget).replace(/\B(?=(\d{3})+(?!\d))/g, ",")} cUSDT`}
            {budget !== null && budget < LOW_BUDGET && <span className="warn"> low</span>}
          </dd>
          <dt>Contract</dt>
          <dd>
            <a href={addressUrl(GAME_ADDRESS)} target="_blank" rel="noreferrer">
              {GAME_ADDRESS.slice(0, 10)}...{GAME_ADDRESS.slice(-6)} on Etherscan
            </a>
          </dd>
          <dt>Free test gas</dt>
          <dd>
            {drip === null ? (
              "checking..."
            ) : drip.ok ? (
              <span className={drip.low ? "warn" : "ok"}>
                {drip.low ? "running low" : "online"}
                {drip.today !== undefined && drip.cap ? ` (${drip.cap - drip.today} of ${drip.cap} left today)` : ""}
              </span>
            ) : drip.reachable ? (
              <span className="warn">empty for now: use a wallet</span>
            ) : (
              <span className="warn">not answering: use a wallet</span>
            )}
          </dd>
          <dt>Zama&apos;s decryption network</dt>
          <dd>
            {relayer === null ? (
              "checking..."
            ) : relayer.ok ? (
              <span className="ok">online ({relayer.ms} ms)</span>
            ) : (
              <span className="warn">not answering</span>
            )}
          </dd>
        </dl>
      </aside>
    </section>
  );
}
