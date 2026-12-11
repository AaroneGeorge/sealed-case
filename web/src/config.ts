// Deployment facts (from ../../addresses/sepolia.json) and the public game constants.
import type { Address } from "viem";

export const CHAIN_ID = 11155111;
export const CHAIN_ID_HEX = "0xaa36a7";
export const GAME_ADDRESS: Address = "0x7A771820C3916F0945Be26847f69ed48e7EdB56A";
export const CUSDT_ADDRESS: Address = "0x4E7B06D78965594eB5EF5414c357ca21E1554491";
export const DEPLOY_BLOCK = 12315475n;

export const READ_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
export const RELAYER_URL = "https://relayer.testnet.zama.org";
/** Free test gas for instant play (one small claim per throwaway key). */
export const DRIP_URL = "https://sealed-case-drip.tailcdec7a.ts.net";
export const EXPLORER = "https://sepolia.etherscan.io";
export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const addressUrl = (a: string) => `${EXPLORER}/address/${a}`;
export const blockUrl = (n: bigint | number) => `${EXPLORER}/block/${n}`;

export const FAUCETS = [
  { name: "Google Cloud Web3 faucet", url: "https://cloud.google.com/application/web3/faucet/ethereum/sepolia" },
  { name: "Alchemy Sepolia faucet", url: "https://www.alchemy.com/faucets/ethereum-sepolia" },
];

// Hand-set gas limits. start() draws encrypted randomness, which cannot be estimated with eth_call.
export const GAS = {
  start: 8_000_000n,
  play: 3_000_000n, // pickAndOpen, open, deal, keepCase, publishAudit
  lieDetector: 1_000_000n,
} as const;
/** Gas limits of the longest game (start, pick, open, open, Lie Detector, settle, audit): what a key must cover. */
export const GAS_ONE_GAME = GAS.start + 5n * GAS.play + GAS.lieDetector;

/** Prizes in cUSDT base units (6 decimals): 0.01, 1, 5, 10, 25, 50, 100, 250. */
export const PRIZES: readonly bigint[] = [
  10_000n,
  1_000_000n,
  5_000_000n,
  10_000_000n,
  25_000_000n,
  50_000_000n,
  100_000_000n,
  250_000_000n,
];
export const TOTAL = PRIZES.reduce((a, b) => a + b, 0n); // 441.01
export const CASES = 8;
/** Cases opened in rounds 1, 2, 3. */
export const OPENS = [3, 2, 1] as const;
export const LIE_FEE_PCT = 20;
/** Below this free table budget (in cUSDT) the lobby shows a banner. */
export const LOW_BUDGET = 5_000n * 1_000_000n;
