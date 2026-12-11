// The slim bar shown in instant mode: what the throwaway key is, how to take it to a wallet, and the way back.
import { useState } from "react";
import { burnerKey, type GameSigner } from "../chain/signer";
import { addressUrl } from "../config";

export function InstantBar({ signer, onUseWallet }: { signer: GameSigner; onUseWallet: () => void }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const key = shown ? burnerKey() : null;
  return (
    <div className="instant-bar">
      <span>
        Instant mode: a throwaway key kept in this browser. Prizes go to it (
        <a href={addressUrl(signer.address)} target="_blank" rel="noreferrer">
          {signer.address.slice(0, 6)}…{signer.address.slice(-4)}
        </a>
        ).
      </span>
      <button className="btn-link" onClick={() => (setShown(!shown), setCopied(false))}>
        {shown ? "Hide key" : "Show key"}
      </button>
      <button className="btn-link" onClick={onUseWallet}>
        Use my wallet instead
      </button>
      {key && (
        <div className="instant-key">
          <code>{key}</code>
          <button
            className="btn-link"
            onClick={() => void navigator.clipboard?.writeText(key).then(() => setCopied(true))}
          >
            {copied ? "Copied" : "Copy"}
          </button>
          <small>
            Import it into a wallet to keep this key&apos;s cUSDT. Test networks only: anyone with this key controls the
            address.
          </small>
        </div>
      )}
    </div>
  );
}
