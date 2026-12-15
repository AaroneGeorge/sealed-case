// Sealing, pick, opening, banker, last call: everything between Play and the payout.
import { useEffect, useState } from "react";
import { Phase } from "../chain/contract";
import { LIE_FEE_PCT, OPENS, blockUrl } from "../config";
import { averageLeft, bankerRead, fmt, maskToCases, whatIsLeft } from "../game/logic";
import type { GameApi } from "../game/useGame";
import { CountUp, DecryptStatus, StepRow, TxStatus } from "./bits";
import { Case, CaseGrid, type CaseLook } from "./Cases";
import { Host } from "./Host";

const ALL = [0, 1, 2, 3, 4, 5, 6, 7];

export function Sealing({ g }: { g: GameApi }) {
  const dealt = g.data?.events.dealt;
  return (
    <section className="stage">
      <h2 className="stage-title">Sealing 8 cases with on-chain encrypted randomness</h2>
      <CaseGrid>
        {ALL.map((i) => (
          <Case
            key={i}
            index={i}
            look={g.tx?.hash || dealt ? "locking" : "sealed"}
            flipped={false}
            lockDelay={0.35 + i * 0.45}
          />
        ))}
      </CaseGrid>
      <div className="panel">
        <TxStatus tx={g.tx} />
        {dealt && (
          <p className="note">
            Sealed in block{" "}
            <a href={blockUrl(dealt.block)} target="_blank" rel="noreferrer">
              {dealt.block.toString()}
            </a>
            . Nobody knows which prize is in which case.
          </p>
        )}
        {g.tx?.state === "error" && (
          <button className="btn" onClick={g.actions.toLobby}>
            Back
          </button>
        )}
      </div>
    </section>
  );
}

export function Play({ g }: { g: GameApi }) {
  const d = g.data!;
  const { view } = d;
  const p = g.priv;
  const [keep, setKeep] = useState<number | null>(null);
  const [sel, setSel] = useState<number[]>([]);
  const [choosing, setChoosing] = useState(false);

  // Leave selection mode whenever the phase moves on.
  useEffect(() => {
    setSel([]);
    setChoosing(false);
  }, [view.phase]);

  const opened = new Set(maskToCases(view.openedMask));
  const round = view.phase >= Phase.Offer1 && view.phase <= Phase.Offer3 ? view.phase - Phase.Offer1 + 1 : 0; // 1..3
  const picking = view.phase === Phase.Sealed;
  const need = picking ? OPENS[0] : choosing ? OPENS[round] : 0;
  const keptIdx = picking ? keep : view.kept;
  const busy = g.busy || g.flipping;

  const shownValues = [...p.shown].map((c) => p.seen.get(c)!).filter((v) => v !== undefined);
  const avg = averageLeft(shownValues);

  const tap = (i: number) => {
    if (busy) return;
    if (picking && keep === null) return setKeep(i);
    if (picking && keep === i) {
      setKeep(null);
      return setSel([]);
    }
    if (i === keptIdx || opened.has(i)) return;
    setSel((s) => (s.includes(i) ? s.filter((x) => x !== i) : s.length < need ? [...s, i] : s));
  };

  const look = (i: number): CaseLook => {
    if (opened.has(i)) return p.shown.has(i) ? "open" : "opening";
    if (i === keptIdx) return "kept";
    if (sel.includes(i)) return "selected";
    return "sealed";
  };
  const canTap = (i: number) => !busy && (picking || choosing) && !opened.has(i) && (picking || i !== keptIdx);

  // The banker's call for this round: shown once the offer is decrypted and the flips are done.
  const offer = round ? p.offers[round - 1] : undefined;
  const allShown = [...opened].every((c) => p.shown.has(c));
  const showBanker = round > 0 && offer !== undefined && allShown && !g.flipping && !choosing;
  const openedValues = [...opened].map((c) => p.seen.get(c)).filter((v): v is bigint => v !== undefined);
  const left = whatIsLeft(openedValues);
  const read = offer !== undefined && openedValues.length === opened.size ? bankerRead(offer, left.sum, left.n) : null;
  const stamp = p.bluff && p.bluff.round === round ? (p.bluff.value ? "BLUFF" : "TRUTH") : null;
  const lieUsedEarlier = view.lieRound !== 0 && view.lieRound !== round;

  let headline = "";
  if (picking)
    headline = keep === null ? "Tap the case you keep" : `Now tap ${need} cases to open (${sel.length}/${need})`;
  else if (choosing) headline = `No deal. Tap ${need} more case${need > 1 ? "s" : ""} to open (${sel.length}/${need})`;
  else if (showBanker) headline = round === 3 ? "Last call" : `The banker calls: offer ${round}`;
  else if (round) headline = g.flipping || !allShown ? "Opening, for your eyes only" : "The phone is ringing...";

  // What the host says: the banker's offer is read out as a negotiation.
  let say = "";
  if (picking)
    say =
      keep === null
        ? "Welcome to the table! Pick the case you keep. Nobody knows what is inside it, not even me."
        : `Good choice. Now open ${need} cases. Every one you open tells you what is NOT in yours.`;
  else if (choosing) say = `No deal! Brave. Open ${need} more case${need > 1 ? "s" : ""} and let's see what he says next.`;
  else if (showBanker && offer !== undefined) {
    const amount = fmt(offer);
    if (stamp === "BLUFF")
      say = `The Lie Detector says... BLUFF! He is playing you. Still want his ${amount}?`;
    else if (stamp === "TRUTH")
      say = `The Lie Detector says he is telling the truth. ${amount} on the table. Does that change your mind?`;
    else if (round === 3)
      say = `Last call. The banker puts ${amount} on the table${read ? ` and says your case is ${read} average` : ""}. Take it, or open your own case?`;
    else
      say = `The banker is offering ${amount}.${read ? ` He reckons your case is ${read} the average.` : ""} But one call in four is a bluff... Deal, or no deal?`;
  } else if (round) say = g.flipping || !allShown ? "Let's see what you knocked out..." : "Hold on... that's the banker on the line.";

  return (
    <section className="stage">
      {say && <Host say={say} />}
      <div className="stage-head">
        <h2 className="stage-title">{headline}</h2>
        {!picking && (
          <div className="avg">
            Average of what is left: <b>{avg ? <CountUp to={avg} ms={700} from={avg} /> : "-"}</b>
          </div>
        )}
      </div>
      <div className={`table-row${keptIdx !== null ? " has-kept" : ""}`}>
        <div className="your-case" aria-live="polite">
          <span className="your-case-label">Your case</span>
          {keptIdx !== null ? (
            <div className="your-case-slot" key={keptIdx}>
              <Case
                index={keptIdx}
                look="kept"
                flipped={false}
                big
                onClick={picking && !busy ? () => tap(keptIdx) : undefined}
              />
            </div>
          ) : (
            <div className="your-case-empty">Tap a case to keep it</div>
          )}
          {picking && keptIdx !== null && <span className="your-case-hint">Tap it again to change</span>}
        </div>
        <CaseGrid>
          {ALL.map((i) =>
            i === keptIdx ? (
              <div key={i} className="case-gap" aria-hidden="true">
                <span>#{i + 1}</span>
              </div>
            ) : (
              <Case
                key={i}
                index={i}
                look={look(i)}
                value={p.seen.get(i)}
                flipped={opened.has(i) && p.shown.has(i)}
                onClick={canTap(i) ? () => tap(i) : undefined}
              />
            ),
          )}
        </CaseGrid>
      </div>

      <div className="panel">
        {(picking || choosing) && (
          <div className="actions">
            <button
              className="btn btn-gold btn-lg"
              disabled={busy || sel.length !== need || keptIdx === null}
              onClick={() => (picking ? g.actions.pickAndOpen(keep!, sel) : g.actions.openMore(sel))}
            >
              Open {need}
            </button>
            {choosing && !busy && (
              <button className="btn" onClick={() => setChoosing(false)}>
                Back to the offer
              </button>
            )}
          </div>
        )}

        {/* Opening: step 1 on chain, step 2 decrypting, then the flips */}
        {!showBanker &&
          (g.tx?.state === "doing" || g.tx?.state === "error" || g.decrypt.state !== "ok" || g.flipping) && (
            <div className="steps">
              <TxStatus tx={g.tx} />
              <DecryptStatus line={g.decrypt} onPermit={g.actions.decryptNow} onAgain={g.actions.decryptAgain} />
              {g.flipping && <StepRow state="doing" label="Opening the cases one at a time" />}
            </div>
          )}

        {showBanker && (
          <div className={`banker${stamp ? ` banker-${stamp.toLowerCase()}` : ""}`}>
            <div className="banker-offer">
              <span className="banker-label">Offer {round}</span>
              <span className="banker-amount">
                <CountUp to={Number(offer)} key={`${g.data?.id}-${round}`} />
              </span>
              <span className="banker-unit">cUSDT</span>
            </div>
            {read && (
              <p className="banker-read">
                Banker&apos;s read: your case is <b className={`read-${read.toLowerCase()}`}>{read}</b> the average of
                what is left
              </p>
            )}
            <p className="banker-rule">High offer = he thinks your case is above average. 1 call in 4 is a bluff.</p>
            {stamp && <div className={`stamp stamp-${stamp.toLowerCase()}`}>{stamp}</div>}
            {lieUsedEarlier && p.bluff && (
              <p className="note">
                Lie Detector used in round {p.bluff.round}: that call was {p.bluff.value ? "a bluff" : "the truth"}.
              </p>
            )}
            <div className="actions">
              <button className="btn btn-deal btn-lg" disabled={busy} onClick={g.actions.deal}>
                DEAL
              </button>
              {round < 3 ? (
                <button className="btn btn-nodeal btn-lg" disabled={busy} onClick={() => setChoosing(true)}>
                  NO DEAL
                </button>
              ) : (
                <button className="btn btn-nodeal btn-lg" disabled={busy} onClick={g.actions.keepCase}>
                  OPEN MY CASE
                </button>
              )}
              {view.lieRound === 0 && (
                <button className="btn btn-lie" disabled={busy} onClick={g.actions.lie}>
                  LIE DETECTOR
                  <small>costs {LIE_FEE_PCT} % of your winnings, once</small>
                </button>
              )}
            </div>
            {(g.tx?.state === "doing" ||
              g.tx?.state === "error" ||
              (g.decrypt.state !== "ok" && g.decrypt.state !== "idle")) && (
              <div className="steps">
                {(g.tx?.state === "doing" || g.tx?.state === "error") && <TxStatus tx={g.tx} />}
                {g.decrypt.state !== "ok" && (
                  <DecryptStatus line={g.decrypt} onPermit={g.actions.decryptNow} onAgain={g.actions.decryptAgain} />
                )}
              </div>
            )}
            {g.decrypt.state === "ok" && g.tx?.state !== "doing" && (
              <button className="btn-link small" onClick={g.actions.decryptAgain}>
                Decrypt again
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
