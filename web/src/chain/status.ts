// Light network checks for the lobby and instant play: Zama's relayer ping, the free gas tap, and whether a
// throwaway key holds enough test ETH for one game. No SDK here, so the first paint stays small.
import { formatEther, type Address, type Hex } from "viem";
import { DRIP_URL, GAS_ONE_GAME, RELAYER_URL } from "../config";
import { dripRefusal } from "../game/plain";
import { publicClient, suggestFees } from "./contract";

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

export interface DripStatus {
  /** The tap answered at all. */
  reachable: boolean;
  /** It can pay at least one claim right now. */
  ok: boolean;
  /** Its own balance is running low. */
  low?: boolean;
  /** Claims served today and the daily cap. */
  today?: number;
  cap?: number;
  perClaim?: string;
}

export async function dripHealth(): Promise<DripStatus> {
  try {
    const res = await fetch(`${DRIP_URL}/health`, { signal: AbortSignal.timeout(10_000) });
    const b = (await res.json()) as { ok?: boolean; low?: boolean; today?: number; cap?: number; perClaim?: string };
    return { reachable: true, ok: res.ok && !!b.ok, low: b.low, today: b.today, cap: b.cap, perClaim: b.perClaim };
  } catch {
    return { reachable: false, ok: false };
  }
}

export class DripRefused extends Error {}

/** Asks the gas tap for test ETH. Returns the transaction hash, or throws DripRefused with a plain reason. */
export async function claimDrip(address: Address): Promise<{ tx?: Hex; amount?: string }> {
  let res: Response;
  try {
    res = await fetch(`${DRIP_URL}/drip`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new DripRefused(dripRefusal(0));
  }
  const b = (await res.json().catch(() => ({}))) as { ok?: boolean; tx?: Hex; amount?: string; error?: string };
  if (!res.ok || !b.ok) throw new DripRefused(dripRefusal(res.status, b.error));
  return { tx: b.tx, amount: b.amount };
}

/** Test ETH (wei) a key needs to cover the gas limits of one full game at today's fees. */
export async function weiForOneGame(): Promise<bigint> {
  const fees = await suggestFees();
  const maxFee = "maxFeePerGas" in fees ? fees.maxFeePerGas : await publicClient.getGasPrice();
  return GAS_ONE_GAME * maxFee;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Makes sure the throwaway key can pay for one game: if its balance is short, asks the gas tap and waits
 * (up to about two minutes) for the ETH to arrive. Throws DripRefused with a plain reason when it cannot.
 */
export async function ensureGas(address: Address, onStatus: (line: string) => void): Promise<void> {
  const need = await weiForOneGame();
  const start = await publicClient.getBalance({ address });
  if (start >= need) return;
  onStatus("Getting free test gas…");
  const r = await claimDrip(address);
  onStatus(`Getting free test gas… ${r.amount ? `${r.amount} ETH on its way` : "sent"}`);
  for (let i = 0; i < 60; i++) {
    await sleep(2000);
    const bal = await publicClient.getBalance({ address }).catch(() => start);
    if (bal >= need) return;
  }
  throw new DripRefused(
    `The free gas has not arrived yet (balance ${formatEther(start)} ETH). Try again in a minute, or play with your own wallet.`,
  );
}
