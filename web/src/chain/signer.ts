// The one place that knows where signatures come from. Screens and game code only see a GameSigner.
// Two kinds: the injected wallet (MetaMask), and "instant play": a throwaway key kept in this browser's
// localStorage that signs transactions and the decryption permit locally, with no popups.
import {
  createWalletClient,
  custom,
  http,
  type Address,
  type EIP1193Provider,
  type Hex,
  type WalletClient,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { CHAIN_ID, CHAIN_ID_HEX, READ_RPC } from "../config";

export interface GameSigner {
  kind: "injected" | "burner";
  address: Address;
  /** Wallet client with the account and Sepolia set: used for transactions and the decryption permit. */
  walletClient: WalletClient;
  /** Raw provider, for wallet events (account or network changes). Absent for a local key. */
  ethereum?: EIP1193Provider;
  /** Makes sure the signer is on Sepolia, asking the wallet to switch if needed. */
  ensureChain(): Promise<void>;
}

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

// EIP-6963: wallets announce themselves, so a page can talk to MetaMask directly even when another
// extension (Phantom, Rabby...) also claims window.ethereum.
interface Announced {
  info: { rdns: string; name: string };
  provider: EIP1193Provider;
}
const announced: Announced[] = [];
if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", (e) => {
    const d = (e as CustomEvent<Announced>).detail;
    if (d?.provider && !announced.some((a) => a.info.rdns === d.info.rdns)) announced.push(d);
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

/** The injected wallet to use: MetaMask if announced, else the first announced wallet, else window.ethereum. */
export function injectedProvider(): EIP1193Provider | undefined {
  if (typeof window === "undefined") return undefined;
  return (announced.find((a) => a.info.rdns === "io.metamask") ?? announced[0])?.provider ?? window.ethereum;
}

export const hasInjectedWallet = () => !!injectedProvider();

async function switchToSepolia(eth: EIP1193Provider) {
  const current = (await eth.request({ method: "eth_chainId" })) as string;
  if (parseInt(current, 16) === CHAIN_ID) return;
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_ID_HEX }] });
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw e;
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: CHAIN_ID_HEX,
          chainName: "Sepolia",
          nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
          rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
          blockExplorerUrls: ["https://sepolia.etherscan.io"],
        },
      ],
    });
  }
}

function injectedSigner(eth: EIP1193Provider, address: Address): GameSigner {
  return {
    kind: "injected",
    address,
    ethereum: eth,
    walletClient: createWalletClient({ account: address, chain: sepolia, transport: custom(eth) }),
    ensureChain: () => switchToSepolia(eth),
  };
}

/** Asks the wallet to connect (popup), then to switch to Sepolia. */
export async function connectInjected(): Promise<GameSigner> {
  const eth = injectedProvider();
  if (!eth) throw new Error("No browser wallet found. Install MetaMask, then reload this page.");
  const accounts = (await eth.request({ method: "eth_requestAccounts" })) as Address[];
  if (!accounts.length) throw new Error("The wallet returned no account.");
  await switchToSepolia(eth);
  return injectedSigner(eth, accounts[0]);
}

/** Reconnects silently if the wallet already trusts this site (no popup). */
export async function reconnectInjected(): Promise<GameSigner | null> {
  const eth = injectedProvider();
  if (!eth) return null;
  const accounts = (await eth.request({ method: "eth_accounts" })) as Address[];
  return accounts.length ? injectedSigner(eth, accounts[0]) : null;
}

/** Current chain id of the injected wallet, or null without one. */
export async function injectedChainId(): Promise<number | null> {
  const eth = injectedProvider();
  if (!eth) return null;
  return parseInt((await eth.request({ method: "eth_chainId" })) as string, 16);
}

// ------------------------------------------------------------------ instant play (throwaway key)

const BURNER_KEY = "sealedcase:burner";
const MODE_KEY = "sealedcase:mode";
export type SignerMode = "burner" | "wallet";

function burnerSigner(key: Hex): GameSigner {
  const account = privateKeyToAccount(key);
  return {
    kind: "burner",
    address: account.address,
    walletClient: createWalletClient({ account, chain: sepolia, transport: http(READ_RPC) }),
    ensureChain: async () => {},
  };
}

/** The throwaway key of this browser, or null if instant play was never used here. */
export function burnerKey(): Hex | null {
  const k = localStorage.getItem(BURNER_KEY);
  return k && /^0x[0-9a-fA-F]{64}$/.test(k) ? (k as Hex) : null;
}

/** The instant-play signer: the stored throwaway key, or a new one. Remembers instant mode for reloads. */
export function instantSigner(): GameSigner {
  let key = burnerKey();
  if (!key) {
    key = generatePrivateKey();
    localStorage.setItem(BURNER_KEY, key);
  }
  localStorage.setItem(MODE_KEY, "burner");
  return burnerSigner(key);
}

/** The mode chosen last time in this browser (wallet by default). */
export function savedMode(): SignerMode {
  return localStorage.getItem(MODE_KEY) === "burner" && burnerKey() ? "burner" : "wallet";
}

/** Back to the wallet path. The throwaway key stays stored, so its prizes are not lost. */
export function chooseWallet() {
  localStorage.setItem(MODE_KEY, "wallet");
}
