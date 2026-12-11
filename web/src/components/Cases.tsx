// The eight cases. A case is a 3D card: the sealed briefcase in front, its value on the back.
import type { CSSProperties, ReactNode } from "react";
import { fmt } from "../game/logic";
import { Lock } from "./bits";

export type CaseLook = "sealed" | "kept" | "selected" | "opening" | "open" | "locking";

export interface CaseProps {
  index: number;
  look: CaseLook;
  value?: bigint;
  flipped: boolean;
  /** Seconds of delay for the lock animation while sealing. */
  lockDelay?: number;
  onClick?: () => void;
  big?: boolean;
}

export function Case({ index, look, value, flipped, lockDelay, onClick, big }: CaseProps) {
  const clickable = !!onClick;
  return (
    <button
      type="button"
      className={`case case-${look}${flipped ? " case-flipped" : ""}${clickable ? " case-clickable" : ""}${big ? " case-big" : ""}`}
      onClick={onClick}
      disabled={!clickable}
      aria-label={`Case ${index + 1}${flipped && value !== undefined ? `: ${fmt(value)}` : look === "kept" ? ", your case" : ""}`}
      style={lockDelay !== undefined ? ({ "--lock-delay": `${lockDelay}s` } as CSSProperties) : undefined}
    >
      <span className="case-inner">
        <span className="case-face case-front">
          <span className="case-handle" />
          <span className="case-plate">{index + 1}</span>
          <span className="case-lock">
            <Lock size={14} />
          </span>
          {look === "kept" && <span className="case-tag">YOURS</span>}
          {look === "selected" && <span className="case-tag case-tag-open">OPEN</span>}
        </span>
        <span className="case-face case-back">
          <span className="case-num">#{index + 1}</span>
          <span className="case-value">{value !== undefined ? fmt(value) : "?"}</span>
        </span>
      </span>
    </button>
  );
}

export function CaseGrid({ children }: { children: ReactNode }) {
  return <div className="case-grid">{children}</div>;
}
