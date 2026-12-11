// Decryption through Zama's SDK: private reads (for the player's eyes only, one permit signature, cached)
// and public reads of the finished board (no signature) for the on-chain audit.
import { ZamaSDK } from "@zama-fhe/sdk";
import { sepolia as sepoliaFhe } from "@zama-fhe/sdk/chains";
import { createConfig } from "@zama-fhe/sdk/viem";
import { web } from "@zama-fhe/sdk/web";
import type { Address, Hex } from "viem";
import { CUSDT_ADDRESS, GAME_ADDRESS, RELAYER_URL } from "../config";
import { publicClient } from "./contract";
import type { GameSigner } from "./signer";

let current: { sdk: ZamaSDK; address: Address } | null = null;

/** One SDK per connected address. */
export function sdkFor(signer: GameSigner): ZamaSDK {
  if (current && current.address === signer.address) return current.sdk;
  current = {
    address: signer.address,
    sdk: new ZamaSDK(
      createConfig({
        chains: [sepoliaFhe],
        publicClient: publicClient as never,
        walletClient: signer.walletClient,
        ethereum: signer.ethereum,
        relayers: { [sepoliaFhe.id]: web({ timeout: 3 * 60_000 }) },
        // Keep the permit and the decrypt cache when the player switches accounts and comes back.
        clearCredentialsOnWalletChange: false,
      }),
    ),
  };
  return current.sdk;
}

/** Contracts the one permit covers: the game (cases, offers, bluff, payout) and cUSDT (balance). */
const PERMIT_SCOPE: Address[] = [GAME_ADDRESS, CUSDT_ADDRESS];

export async function hasPermit(signer: GameSigner): Promise<boolean> {
  try {
    return await sdkFor(signer).permits.hasPermit(PERMIT_SCOPE);
  } catch {
    return false;
  }
}

/** The one signature (EIP-712 permit) that lets this browser read the player's own values. */
export async function grantPermit(signer: GameSigner): Promise<void> {
  await sdkFor(signer).permits.grantPermit(PERMIT_SCOPE);
}

/** Decrypts values the contract granted to the player. Cached by the SDK, so a repeat is instant. */
export async function decryptPrivate(
  signer: GameSigner,
  handles: Hex[],
  contract: Address = GAME_ADDRESS,
): Promise<Record<Hex, bigint | boolean>> {
  if (!handles.length) return {};
  const r = await sdkFor(signer).decryption.decryptValues(
    handles.map((h) => ({ encryptedValue: h, contractAddress: contract })),
  );
  const out: Record<Hex, bigint | boolean> = {};
  for (const h of handles) {
    const v = r[h];
    out[h] = typeof v === "boolean" ? v : typeof v === "bigint" ? v : BigInt(v as string | number);
  }
  return out;
}

/** Public decryption of the finished board, with the proof the contract checks in publishAudit. */
export async function decryptPublic(signer: GameSigner, handles: Hex[]) {
  return sdkFor(signer).decryption.decryptPublicValues(handles);
}

export interface RelayerStatus {
  ok: boolean;
  ms: number;
  checkedAt: number;
}

/** Pings Zama's relayer (the gateway to the decryption network). */
export async function pingRelayer(): Promise<RelayerStatus> {
  const t0 = performance.now();
  try {
    const res = await fetch(`${RELAYER_URL}/v2/keyurl`, { signal: AbortSignal.timeout(10_000) });
    const body = (await res.json()) as { status?: string };
    return { ok: res.ok && body.status === "succeeded", ms: Math.round(performance.now() - t0), checkedAt: Date.now() };
  } catch {
    return { ok: false, ms: Math.round(performance.now() - t0), checkedAt: Date.now() };
  }
}
