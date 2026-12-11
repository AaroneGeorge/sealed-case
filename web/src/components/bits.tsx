// Small shared pieces: status lines, count-up numbers, the lock icon, the chips row, the prize board.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PRIZES, txUrl } from "../config";
import { fmt, type Chip } from "../game/logic";
import type { DecryptLine, StepState, TxLine } from "../game/useGame";

export function Lock({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="10" width="16" height="11" rx="2" fill="currentColor" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2.4" />
    </svg>
  );
}

export function Spinner() {
  return <span className="spin" aria-hidden="true" />;
}

/** Animated number in cUSDT, counting from the previous value to `to`. */
export function CountUp({ to, ms = 1100, from }: { to: number; ms?: number; from?: number }) {
  const [v, setV] = useState(from ?? 0);
  const prev = useRef(from ?? 0);
  useEffect(() => {
    const start = prev.current;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      setV(start + (to - start) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
      else prev.current = to;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return <>{(v / 1e6).toFixed(2)}</>;
}

const ICON: Record<StepState, string> = { todo: "", doing: "", done: "✓", error: "!" };

export function StepRow({
  state,
  label,
  hash,
  children,
}: {
  state: StepState;
  label: string;
  hash?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`step step-${state}`}>
      <span className="step-dot">{state === "doing" ? <Spinner /> : ICON[state]}</span>
      <span className="step-label">{label}</span>
      {hash && (
        <a className="txlink" href={txUrl(hash)} target="_blank" rel="noreferrer">
          tx {hash.slice(0, 8)}...
        </a>
      )}
      {children}
    </div>
  );
}

export function TxStatus({ tx }: { tx: TxLine | null }) {
  if (!tx) return null;
  return (
    <div className="txstatus">
      <StepRow
        state={tx.state}
        label={tx.state === "doing" && !tx.hash ? `${tx.label}: confirm in your wallet` : tx.label}
        hash={tx.hash}
      />
      {tx.error && <div className="err">{tx.error}</div>}
    </div>
  );
}

/** A decrypt status line with its "Decrypt again" button (and the one-time signature button). */
export function DecryptStatus({
  line,
  onPermit,
  onAgain,
}: {
  line: DecryptLine;
  onPermit: () => void;
  onAgain: () => void;
}) {
  if (line.state === "idle") return null;
  return (
    <div className="decrypt">
      {line.state === "need-permit" ? (
        <div className="permit">
          <p>
            Your values are sealed on chain. One signature lets this browser read the ones that are yours, for your eyes
            only. You sign once; it is not a transaction and costs nothing.
          </p>
          <button className="btn btn-gold" onClick={onPermit}>
            Decrypt for my eyes only
          </button>
        </div>
      ) : (
        <StepRow
          state={
            line.state === "working"
              ? "doing"
              : line.state === "ok"
                ? "done"
                : line.state === "error"
                  ? "error"
                  : "todo"
          }
          label={line.label}
        >
          {line.state !== "working" && (
            <button className="btn-link" onClick={onAgain}>
              Decrypt again
            </button>
          )}
        </StepRow>
      )}
      {line.error && <div className="err">{line.error}</div>}
    </div>
  );
}

/** The four chips. A tap opens the Verify drawer on that chip (the hover title keeps the one-line summary). */
export function Chips({
  chips,
  selected,
  onSelect,
}: {
  chips: Chip[];
  selected: number | null;
  onSelect: (i: number) => void;
}) {
  return (
    <div className="chips" role="list">
      {chips.map((c, i) => (
        <button
          key={c.title}
          role="listitem"
          className={`chip chip-${c.state}${selected === i ? " chip-open" : ""}`}
          title={`${c.detail} (tap for every check)`}
          aria-expanded={selected === i}
          onClick={() => onSelect(i)}
        >
          <span className="chip-dot">{c.state === "ok" ? "✓" : c.state === "bad" ? "✕" : i + 1}</span>
          <span className="chip-text">
            <span className="chip-title">{c.title}</span>
            <span className="chip-detail">{c.detail}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export function PrizeColumn({ side, struck }: { side: "low" | "high"; struck: Set<number> }) {
  const idx = side === "low" ? [0, 1, 2, 3] : [4, 5, 6, 7];
  return (
    <div className={`prizes prizes-${side}`} aria-label={side === "low" ? "Low prizes" : "High prizes"}>
      {idx.map((i) => (
        <div key={i} className={`prize${struck.has(i) ? " prize-struck" : ""}`}>
          {fmt(PRIZES[i])}
        </div>
      ))}
    </div>
  );
}
