// The slim bar shown in instant mode: what the throwaway key is, how to take it to a wallet, and the way back.
// The private key is never drawn on the page: "Download key file" saves it to a small text file instead.
import { burnerKey, type GameSigner } from "../chain/signer";
import { addressUrl } from "../config";

function downloadKey(address: string) {
  const key = burnerKey();
  if (!key) return;
  const text = [
    "Sealed Case: throwaway key from instant play (Sepolia test network only).",
    `Address: ${address}`,
    `Private key: ${key}`,
    "To use it in MetaMask: account menu > Add account or hardware wallet > Import account, then paste the private key.",
    "Anyone with this key controls the address. Do not use it on mainnet.",
    "",
  ].join("\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `sealed-case-key-${address.slice(0, 8)}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function InstantBar({ signer, onUseWallet }: { signer: GameSigner; onUseWallet: () => void }) {
  return (
    <div className="instant-bar">
      <span>
        Instant mode: a throwaway key kept in this browser. Prizes go to it (
        <a href={addressUrl(signer.address)} target="_blank" rel="noreferrer">
          {signer.address.slice(0, 6)}…{signer.address.slice(-4)}
        </a>
        ).
      </span>
      <button
        className="btn-link"
        onClick={() => downloadKey(signer.address)}
        title="Saves the key to a text file, to import it into a wallet"
      >
        Download key file
      </button>
      <button className="btn-link" onClick={onUseWallet}>
        Use my wallet instead
      </button>
    </div>
  );
}
