// The lobby: the hook, how a round works, the two numbers, and the judges' box.
import { FAUCETS, GAME_ADDRESS, LOW_BUDGET, addressUrl } from "../config";
import type { RelayerStatus } from "../chain/fhe";
import { fmt } from "../game/logic";
import type { GameApi } from "../game/useGame";
import { Spinner, TxStatus } from "./bits";
import { Case, CaseGrid } from "./Cases";

interface Props {
  g: GameApi;
  connected: boolean;
  hasWallet: boolean;
  onConnect: () => void;
  connectError: string | null;
  budget: bigint | null;
  relayer: RelayerStatus | null;
}

export function Lobby({ g, connected, hasWallet, onConnect, connectError, budget, relayer }: Props) {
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
            <button className="btn btn-gold btn-xl" disabled={g.busy || g.resuming} onClick={g.actions.play}>
              {g.resuming ? (
                <>
                  <Spinner /> Looking for your game
                </>
              ) : (
                "Play"
              )}
            </button>
          ) : (
            <button className="btn btn-gold btn-xl" onClick={onConnect} disabled={!hasWallet}>
              Connect wallet
            </button>
          )}
          {connected && g.lastGameId !== null && !g.resuming && (
            <button className="btn" onClick={() => g.actions.showGame(g.lastGameId!)}>
              See your last game (#{g.lastGameId.toString()})
            </button>
          )}
        </div>
        {!hasWallet && <p className="err">No browser wallet found. Install MetaMask, then reload this page.</p>}
        {connectError && <p className="err">{connectError}</p>}
        <TxStatus tx={g.tx?.state === "error" ? g.tx : null} />
      </div>

      <aside className="judges">
        <h3>For judges: 3 steps</h3>
        <p className="free">Free to play: no stake, no token setup. Prizes are paid in confidential cUSDT on Sepolia.</p>
        <ol>
          <li>
            Get a little Sepolia ETH (a full game costs well under 0.001):{" "}
            {FAUCETS.map((f, i) => (
              <span key={f.url}>
                {i > 0 && " or "}
                <a href={f.url} target="_blank" rel="noreferrer">
                  {f.name}
                </a>
              </span>
            ))}
            .
          </li>
          <li>Connect MetaMask. The page asks it to switch to Sepolia.</li>
          <li>Press Play. About two minutes, 5 or 6 wallet clicks and one free signature.</li>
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
