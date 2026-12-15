// The profile page: how you play (instant mode with a throwaway key, or your own wallet), the key file, and the
// table's live status. The private key is never drawn on the page: "Download key file" saves it to a text file.
import { burnerKey, type GameSigner } from "../chain/signer";
import type { DripStatus, RelayerStatus } from "../chain/status";
import { FAUCETS, GAME_ADDRESS, LOW_BUDGET, addressUrl } from "../config";
import { fmt } from "../game/logic";

interface Props {
  signer: GameSigner | null;
  hasWallet: boolean;
  wrongChain: boolean;
  connectError: string | null;
  budget: bigint | null;
  relayer: RelayerStatus | null;
  drip: DripStatus | null;
  onInstant: () => void;
  onConnect: () => void;
  onSwitchChain: () => void;
  onPlay: () => void;
}

function downloadKey(address: string) {
  const key = burnerKey();
  if (!key) return;
  const text = [
    "Sealed Case: throwaway key from instant mode (Sepolia test network only).",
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

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function Profile(p: Props) {
  const { signer, hasWallet, wrongChain, connectError, budget, relayer, drip } = p;
  const instant = signer?.kind === "burner";
  const wallet = signer?.kind === "injected";
  const storedKey = burnerKey();

  return (
    <section className="profile">
      <h2 className="stage-title">Profile</h2>
      <p className="muted-line">
        Choose how you play. Both are free: there is no stake, and prizes are paid in confidential cUSDT on Sepolia.
      </p>

      {signer && (
        <div className="profile-now">
          <span>
            Playing as{" "}
            <a href={addressUrl(signer.address)} target="_blank" rel="noreferrer">
              {short(signer.address)}
            </a>{" "}
            ({instant ? "instant mode" : "your wallet"})
          </span>
          <button className="btn btn-gold btn-lg" onClick={p.onPlay}>
            Play
          </button>
        </div>
      )}

      <div className="profile-cards">
        <div className={`profile-card ${instant ? "is-active" : ""}`}>
          <h3>Instant mode</h3>
          <p>
            No wallet, no popups. This browser makes a throwaway key and our gas drip sends it a few cents of free
            Sepolia ETH. Prizes go to this key.
          </p>
          {instant ? (
            <>
              <dl>
                <dt>Address</dt>
                <dd>
                  <a href={addressUrl(signer.address)} target="_blank" rel="noreferrer">
                    {short(signer.address)}
                  </a>
                </dd>
                <dt>Kept in</dt>
                <dd>this browser only</dd>
              </dl>
              <div className="profile-actions">
                <button className="btn" onClick={() => downloadKey(signer.address)}>
                  Download key file
                </button>
              </div>
              <p className="muted-line">
                The key file lets you import this address into MetaMask later. Anyone with it controls the address;
                Sepolia only.
              </p>
            </>
          ) : (
            <div className="profile-actions">
              <button className="btn btn-gold" onClick={p.onInstant}>
                {storedKey ? "Use instant mode" : "Create instant wallet"}
              </button>
            </div>
          )}
        </div>

        <div className={`profile-card ${wallet ? "is-active" : ""}`}>
          <h3>Your wallet</h3>
          <p>Connect MetaMask (or any browser wallet) on Sepolia. A full game costs well under 0.001 Sepolia ETH.</p>
          {wallet ? (
            <>
              <dl>
                <dt>Address</dt>
                <dd>
                  <a href={addressUrl(signer.address)} target="_blank" rel="noreferrer">
                    {short(signer.address)}
                  </a>
                </dd>
                <dt>Network</dt>
                <dd>{wrongChain ? <span className="warn">not Sepolia</span> : <span className="ok">Sepolia</span>}</dd>
              </dl>
              {wrongChain && (
                <div className="profile-actions">
                  <button className="btn" onClick={p.onSwitchChain}>
                    Switch to Sepolia
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="profile-actions">
              <button className="btn" onClick={p.onConnect} disabled={!hasWallet}>
                Connect wallet
              </button>
              {!hasWallet && <p className="muted-line">No browser wallet found here. Instant mode needs nothing.</p>}
            </div>
          )}
          <p className="muted-line">
            Test ETH:{" "}
            {FAUCETS.map((f, i) => (
              <span key={f.url}>
                {i > 0 && " or "}
                <a href={f.url} target="_blank" rel="noreferrer">
                  {f.name}
                </a>
              </span>
            ))}
          </p>
        </div>
      </div>
      {connectError && <p className="err">{connectError}</p>}

      <div className="profile-card profile-status">
        <h3>Table status</h3>
        <dl>
          <dt>Table budget</dt>
          <dd>
            {budget === null ? "..." : `${fmt(budget).replace(/\B(?=(\d{3})+(?!\d))/g, ",")} cUSDT`}
            {budget !== null && budget < LOW_BUDGET && <span className="warn"> low</span>}
          </dd>
          <dt>Contract</dt>
          <dd>
            <a href={addressUrl(GAME_ADDRESS)} target="_blank" rel="noreferrer">
              {GAME_ADDRESS.slice(0, 10)}...{GAME_ADDRESS.slice(-6)} on Etherscan
            </a>
          </dd>
          <dt>Free test gas</dt>
          <dd>
            {drip === null ? (
              "checking..."
            ) : drip.ok ? (
              <span className={drip.low ? "warn" : "ok"}>
                {drip.low ? "running low" : "online"}
                {drip.today !== undefined && drip.cap ? ` (${drip.cap - drip.today} of ${drip.cap} left today)` : ""}
              </span>
            ) : drip.reachable ? (
              <span className="warn">empty for now: use a wallet</span>
            ) : (
              <span className="warn">not answering: use a wallet</span>
            )}
          </dd>
          <dt>Zama&apos;s decryption network</dt>
          <dd>
            {relayer === null ? (
              "checking..."
            ) : relayer.ok ? (
              <span className="ok">online ({relayer.ms} ms)</span>
            ) : (
              <span className="warn">not answering</span>
            )}
          </dd>
        </dl>
      </div>
    </section>
  );
}
