// Payout, then every case opens for everyone, the banker's hand, one verdict line per offer.
import { useEffect, useState, type ReactNode } from "react";
import { Phase } from "../chain/contract";
import { LIE_FEE_PCT } from "../config";
import { KEEP_CASE, bankerHand, basisOf, fmt, maskToCases, verdictLines } from "../game/logic";
import type { GameApi } from "../game/useGame";
import { DecryptStatus, StepRow, TxStatus } from "./bits";
import { Case, CaseGrid } from "./Cases";

const ALL = [0, 1, 2, 3, 4, 5, 6, 7];

export function Result({ g, stats }: { g: GameApi; stats?: ReactNode }) {
  const d = g.data!;
  const { view } = d;
  const p = g.priv;
  const a = g.audit;
  const opened = new Set(maskToCases(view.openedMask));

  // Once the audit is in, the remaining cases flip one after another.
  const [revealed, setRevealed] = useState(0);
  useEffect(() => {
    if (!a) return;
    setRevealed(0);
    let k = 0;
    const t = setInterval(() => {
      k++;
      setRevealed(k);
      if (k >= 8) clearInterval(t);
    }, 260);
    return () => clearInterval(t);
  }, [a]);

  const closedOrder = ALL.filter((i) => !opened.has(i) && i !== view.kept).concat(view.kept);
  const flipped = (i: number) => opened.has(i) || (!!a && closedOrder.indexOf(i) < revealed);
  const valueOf = (i: number) => (a ? a.values[i] : p.seen.get(i));

  const endText = view.forfeited
    ? "This game was abandoned: nothing was paid and every case was opened to the public."
    : view.endRound === KEEP_CASE
      ? "You opened your own case."
      : view.endRound
        ? `You took offer ${view.endRound}.`
        : "";

  return (
    <section className="stage">
      <div className="stage-head">
        <h2 className="stage-title">{view.forfeited ? "Game abandoned" : "Paid in confidential cUSDT"}</h2>
      </div>

      <div className="result-grid">
        <div className="result-left">
          {!view.forfeited && (
            <div className="payout">
              <div className="payout-amount">
                {p.paid !== undefined ? fmt(p.paid) : "..."} <span>cUSDT</span>
              </div>
              <div className="payout-sub">
                {endText}
                {view.lieRound !== 0 && ` The Lie Detector fee (${LIE_FEE_PCT} %) is already taken.`}
                {a &&
                  view.endRound !== 0 &&
                  view.lieRound !== 0 &&
                  ` Before the fee: ${fmt(basisOf(a, view.kept, view.endRound))}.`}
              </div>
              <DecryptStatus line={g.decrypt} onPermit={g.actions.decryptNow} onAgain={g.actions.decryptAgain} />
              <div className="balance">
                {p.balance !== undefined && (
                  <span>
                    Your cUSDT balance: <b>{fmt(p.balance)}</b>
                  </span>
                )}
                {g.balanceLine.state === "idle" ? (
                  <button className="btn-link" onClick={g.actions.decryptBalance}>
                    Check my cUSDT balance
                  </button>
                ) : (
                  <DecryptStatus
                    line={g.balanceLine}
                    onPermit={g.actions.decryptBalance}
                    onAgain={g.actions.decryptBalance}
                  />
                )}
              </div>
            </div>
          )}

          <CaseGrid>
            {ALL.map((i) => (
              <Case
                key={i}
                index={i}
                look={i === view.kept && !view.forfeited ? "kept" : flipped(i) ? "open" : "sealed"}
                value={valueOf(i)}
                flipped={flipped(i)}
              />
            ))}
          </CaseGrid>
          {stats}
        </div>

        <div className="result-right">
          <div className="steps">
            {g.tx && g.tx.state !== "done" && <TxStatus tx={g.tx} />}
            <StepRow state={g.auditSteps.open} label="Opening every case for everyone" />
            <StepRow
              state={g.auditSteps.write}
              label={
                g.auditSteps.write === "doing" && !g.auditSteps.hash
                  ? "Writing the proof on chain: confirm in your wallet"
                  : "Writing the proof on chain"
              }
              hash={g.auditSteps.hash}
            />
            {g.auditSteps.error && (
              <div className="err">
                {g.auditSteps.error}{" "}
                <button className="btn-link" onClick={g.actions.retryAudit}>
                  Try again
                </button>
              </div>
            )}
            {view.phase === Phase.Settled && g.auditSteps.open === "todo" && (
              <button className="btn" onClick={g.actions.retryAudit}>
                Open every case for everyone
              </button>
            )}
          </div>

          {a && (
            <div className="reveal">
              <div className="hand">
                <h3>The banker&apos;s hand</h3>
                {view.forfeited && (
                  <div className="hand-row">
                    <span>
                      This game was abandoned, so the banker&apos;s offers were not recomputed. The board above is the
                      audited one.
                    </span>
                  </div>
                )}
                {!view.forfeited &&
                  bankerHand(a, view.roundMask).map((r) => (
                    <div key={r.round} className={`hand-row ${r.bluff ? "is-bluff" : "is-truth"}`}>
                      <b>
                        Round {r.round} <em className="tag">{r.bluff ? "BLUFF" : "truth"}</em>
                      </b>
                      <span>
                        called {r.call}, offered {fmt(r.offer)} ({r.pct} % of the average {(r.average / 1e6).toFixed(2)}
                        )
                      </span>
                    </div>
                  ))}
              </div>
              {!view.forfeited && view.endRound !== 0 && (
                <div className="verdicts">
                  <h3>Your calls</h3>
                  {!view.forfeited &&
                    verdictLines(a, view.kept, view.endRound, view.roundMask).map((l) => (
                      <div key={l} className={`verdict ${/: -/.test(l) ? "verdict-bad" : "verdict-good"}`}>
                        {l}
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          <div className="actions">
            <button className="btn btn-gold btn-lg" disabled={g.busy} onClick={g.actions.play}>
              Play again
            </button>
            <button className="btn" onClick={g.actions.toLobby}>
              Lobby
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
