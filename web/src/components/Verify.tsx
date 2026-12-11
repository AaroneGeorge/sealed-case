// The Verify drawer: the seven checks behind the four chips, grouped by chip, each with its evidence.
import type { VerifyRow } from "../game/verify";

const CHIP_NAMES = [
  "Sealed before you chose",
  "Your case stayed sealed",
  "Checked on chain",
  "What you saw is what was sealed",
];

interface Props {
  rows: VerifyRow[];
  /** Chip index 0-3 that opened the drawer. */
  selected: number;
  onSelect: (i: number) => void;
  onClose: () => void;
}

export function VerifyDrawer({ rows, selected, onSelect, onClose }: Props) {
  return (
    <section className="drawer" aria-label="Every check behind the four chips">
      <div className="drawer-head">
        <h3>Verify: seven checks behind the four chips</h3>
        <span className="drawer-note">The browser only compares numbers; the contract does the maths.</span>
        <button className="btn-link" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="drawer-grid">
        {CHIP_NAMES.map((name, c) => (
          <div key={name} className={`drawer-col${selected === c ? " drawer-col-on" : ""}`} onClick={() => onSelect(c)}>
            <h4>
              {c + 1}. {name}
            </h4>
            {rows
              .filter((r) => r.chip === c + 1)
              .map((r) => (
                <div key={r.id} className={`vrow vrow-${r.state}`}>
                  <div className="vrow-title">
                    <span className="vrow-id">{r.id}</span>
                    {r.title}
                    <span className="vrow-mark">{r.state === "ok" ? "✓" : r.state === "bad" ? "✕" : "…"}</span>
                  </div>
                  <p>{r.detail}</p>
                  {r.items && r.items.length > 0 && (
                    <ul className={`vitems${r.id === "V4" ? " vitems-board" : ""}`}>
                      {r.items.map((x) => (
                        <li key={x.label} className={x.ok === false ? "vbad" : x.ok ? "vok" : ""}>
                          <span>{x.label}</span> <b>{x.value}</b>
                        </li>
                      ))}
                    </ul>
                  )}
                  {r.links && r.links.length > 0 && (
                    <div className="vlinks">
                      {r.links.map((l) => (
                        <a key={l.href} href={l.href} target="_blank" rel="noreferrer">
                          {l.label}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
          </div>
        ))}
      </div>
    </section>
  );
}
