// The lobby: the hook, how a round works, the two numbers, and Play. Instant mode and the wallet live on Profile.
import { FAUCETS } from "../config";
import type { GameSigner } from "../chain/signer";
import type { GasState } from "../App";
import type { GameApi } from "../game/useGame";
import { Spinner, TxStatus } from "./bits";
import { Case, CaseGrid } from "./Cases";
import { Host } from "./Host";

interface Props {
  g: GameApi;
  signer: GameSigner | null;
  hasWallet: boolean;
  onConnect: () => void;
  onSetup: () => void;
  onPlay: () => void;
  gas: GasState;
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
  const { g, signer, hasWallet, onConnect, onSetup, onPlay, gas } = p;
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
        <Host
          say={
            connected
              ? "Eight cases, one banker, and he has already peeked inside yours. Ready? Press Play!"
              : "Welcome! Pick how you play on your Profile (instant mode needs no wallet), then press Play."
          }
        />
        <CaseGrid>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <Case key={i} index={i} look="sealed" flipped={false} />
          ))}
        </CaseGrid>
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
            <button className="btn btn-gold btn-xl" onClick={onSetup}>
              Play
            </button>
          )}
          {connected && g.lastGameId !== null && !g.resuming && (
            <button className="btn" onClick={() => g.actions.showGame(g.lastGameId!)}>
              See your last game (#{g.lastGameId.toString()})
            </button>
          )}
        </div>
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
        <TxStatus tx={g.tx?.state === "error" ? g.tx : null} />
        <p className="numbers">
          Coin-flip players average <b>51.66</b>. The best reader averages <b>66.07</b>.
          <span> Your decisions are worth 14.4 cUSDT a game.</span>
        </p>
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
      </div>

    </section>
  );
}
