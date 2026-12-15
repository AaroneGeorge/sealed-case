// The show's host: an original drawn character in a tuxedo, and a speech box. Lines are plain strings from the caller.
import type { ReactNode } from "react";

function HostFigure() {
  return (
    <svg className="host-figure" viewBox="14 14 92 112" aria-hidden="true">
      {/* spotlight */}
      <ellipse cx="60" cy="146" rx="46" ry="5" fill="rgba(0,0,0,0.45)" />
      {/* jacket */}
      <path d="M18 150 C20 112 34 96 60 94 C86 96 100 112 102 150 Z" fill="#14110d" />
      {/* lapels */}
      <path d="M48 96 L60 128 L40 150 L30 150 C32 122 38 104 48 96 Z" fill="#26211a" />
      <path d="M72 96 L60 128 L80 150 L90 150 C88 122 82 104 72 96 Z" fill="#26211a" />
      {/* shirt */}
      <path d="M50 95 L60 126 L70 95 Z" fill="#f5f1e8" />
      {/* bow tie */}
      <path d="M60 101 L49 95 L49 107 Z M60 101 L71 95 L71 107 Z" fill="#c8102e" />
      <circle cx="60" cy="101" r="3" fill="#8f0b20" />
      {/* neck */}
      <rect x="53" y="80" width="14" height="16" rx="5" fill="#e2a77f" />
      {/* head */}
      <ellipse cx="60" cy="58" rx="22" ry="26" fill="#efb995" />
      {/* ears */}
      <ellipse cx="38" cy="60" rx="4" ry="7" fill="#e2a77f" />
      <ellipse cx="82" cy="60" rx="4" ry="7" fill="#e2a77f" />
      {/* hair, slicked back */}
      <path d="M37 52 C36 30 50 24 62 25 C78 26 86 36 83 52 C80 42 72 37 60 38 C49 38 41 43 37 52 Z" fill="#2a1a10" />
      <path d="M50 30 C58 26 70 27 77 33" stroke="#4a3020" strokeWidth="2" fill="none" />
      {/* eyebrows and eyes */}
      <path d="M46 51 Q51 47 56 50" stroke="#2a1a10" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M64 50 Q69 46 74 50" stroke="#2a1a10" strokeWidth="3" fill="none" strokeLinecap="round" />
      <ellipse cx="51" cy="57" rx="3.4" ry="3.8" fill="#1a120c" />
      <circle cx="52.2" cy="55.6" r="1.1" fill="#fff" />
      <ellipse cx="69" cy="57" rx="3.4" ry="3.8" fill="#1a120c" />
      <circle cx="70.2" cy="55.6" r="1.1" fill="#fff" />
      {/* nose and grin */}
      <path d="M60 60 Q63 67 59 69" stroke="#c98a66" strokeWidth="2" fill="none" strokeLinecap="round" />
      <path d="M48 72 Q60 83 72 72 Q60 77 48 72 Z" fill="#fff" stroke="#8a3b2a" strokeWidth="1.6" />
      {/* hand with microphone */}
      <rect x="86" y="98" width="7" height="22" rx="3" fill="#2b2b2b" transform="rotate(18 89 109)" />
      <circle cx="86" cy="96" r="7" fill="#4a4a4a" />
      <circle cx="86" cy="96" r="7" fill="url(#mesh)" />
      <ellipse cx="92" cy="120" rx="8" ry="7" fill="#efb995" />
      <defs>
        <pattern id="mesh" width="3" height="3" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="0.7" fill="#9a9a9a" />
        </pattern>
      </defs>
    </svg>
  );
}

/** The host and what he says. `say` changes trigger a short fade-in so each new line reads as speech. */
export function Host({ say, name = "Your host" }: { say: ReactNode; name?: string }) {
  return (
    <div className="host">
      <div className="host-frame">
        <HostFigure />
      </div>
      <div className="host-box">
        <span className="host-name">{name}</span>
        <p className="host-line" key={typeof say === "string" ? say : undefined}>
          {say}
        </p>
      </div>
    </div>
  );
}
