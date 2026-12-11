// "This browser": the average paid over the games finished here, on one scale with the three published averages,
// and the last five results. One series (the player's, in gold); the reference lines are labelled directly.
import type { BrowserStats } from "../game/stats";

const MAX = 100; // scale end, cUSDT

export function BrowserStatsPanel({ s, compact = false }: { s: BrowserStats; compact?: boolean }) {
  if (!s.games || s.average === null) return null;
  const pos = (v: number) => `${Math.min(100, (v / MAX) * 100)}%`;
  return (
    <section className={`bstats${compact ? " bstats-compact" : ""}`} aria-label="Your results in this browser">
      <div className="bstats-head">
        <span className="bstats-tag">this browser</span>
        <span>
          Your average <b>{s.average.toFixed(2)}</b> over {s.games} game{s.games === 1 ? "" : "s"}
        </span>
      </div>
      <div
        className="bstats-scale"
        role="img"
        aria-label={`Your average ${s.average.toFixed(2)} against ${s.refs.map((r) => `${r.label} ${r.value}`).join(", ")}`}
      >
        <div className="bstats-track" />
        <div className="bstats-you" style={{ width: pos(s.average) }} title={`Your average: ${s.average.toFixed(2)}`} />
        {s.refs.map((r, i) => (
          <div
            key={r.label}
            className={`bstats-ref bstats-ref-${i}`}
            style={{ left: pos(r.value) }}
            title={`${r.label}: ${r.value}`}
          >
            <span>
              {r.label} {r.value}
            </span>
          </div>
        ))}
      </div>
      <ol className="bstats-last" aria-label="Last five results, newest last">
        {s.last5.map((g) => (
          <li key={g.id} title={`Game #${g.id}${g.forfeited ? " (abandoned)" : ""}: ${g.paid.toFixed(2)} cUSDT`}>
            <small>#{g.id}</small>
            {g.forfeited ? "0 (left)" : g.paid.toFixed(2)}
          </li>
        ))}
      </ol>
    </section>
  );
}
