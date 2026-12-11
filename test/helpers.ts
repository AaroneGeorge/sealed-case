import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import type { SealedCase, MockCUSDT, MockUSDT, BankerHarness } from "../types";

export const TABLE = [10_000n, 1_000_000n, 5_000_000n, 10_000_000n, 25_000_000n, 50_000_000n, 100_000_000n, 250_000_000n];
export const MAX_PRIZE = 250_000_000n;
export const HI = [120n, 110n, 110n];
export const LO = [80n, 70n, 70n];
export const START_GAS = 8_000_000;

/** The 19-comparator Batcher network used by SealedCase._seal, in order. */
export const NETWORK: [number, number][] = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [1, 2], [5, 6],
  [0, 4], [1, 5], [2, 6], [3, 7],
  [2, 4], [3, 5],
  [1, 2], [3, 4], [5, 6],
];

export enum Phase { None, Sealed, Offer1, Offer2, Offer3, Settled, Audited }

/** Clear-number reference of the banker formula (README section "How the banker decides"). */
export function refOffer(kept: bigint, sum: bigint, n: bigint, bluff: boolean, r: number): bigint {
  const high = kept * n > sum;
  const signal = high !== bluff;
  return (sum * (signal ? HI[r] : LO[r])) / (n * 100n);
}
export const refPayout = (x: bigint, lie: boolean) => (lie ? (x * 80n) / 100n : x);

export type Env = {
  game: SealedCase;
  gameAddr: string;
  token: MockCUSDT;
  tokenAddr: string;
  usdt: MockUSDT;
  harness: BankerHarness;
  acl: import("ethers").Contract;
  signers: HardhatEthersSigner[];
};

export async function deployEnv(opts: { pointsOnly?: boolean; fund?: bigint } = {}): Promise<Env> {
  const signers = await ethers.getSigners();
  const usdt = (await (await ethers.getContractFactory("MockUSDT")).deploy()) as unknown as MockUSDT;
  const token = (await (await ethers.getContractFactory("MockCUSDT")).deploy(await usdt.getAddress())) as unknown as MockCUSDT;
  const tokenAddr = await token.getAddress();
  const game = (await (await ethers.getContractFactory("SealedCase")).deploy(
    opts.pointsOnly ? ethers.ZeroAddress : tokenAddr,
    await usdt.getAddress(),
  )) as unknown as SealedCase;
  const gameAddr = await game.getAddress();
  const harness = (await (await ethers.getContractFactory("BankerHarness")).deploy()) as unknown as BankerHarness;
  const cfg = await fhevm.getCoprocessorConfig(gameAddr);
  const acl = new ethers.Contract(
    cfg.ACLAddress,
    ["function isAllowed(bytes32,address) view returns (bool)", "function isAllowedForDecryption(bytes32) view returns (bool)"],
    ethers.provider,
  );
  if (!opts.pointsOnly && (opts.fund ?? 10_000_000_000n) > 0n) {
    const amount = opts.fund ?? 10_000_000_000n; // 10,000 cUSDT
    await fundTable({ game, usdt } as Env, signers[0], amount);
  }
  return { game, gameAddr, token, tokenAddr, usdt, harness, acl, signers };
}

export async function fundTable(env: Pick<Env, "game" | "usdt">, from: HardhatEthersSigner, amount: bigint) {
  await (await env.usdt.mint(from.address, amount)).wait();
  await (await env.usdt.connect(from).approve(await env.game.getAddress(), amount)).wait();
  await (await env.game.connect(from).fund(amount)).wait();
}

export async function start(env: Env, player: HardhatEthersSigner): Promise<bigint> {
  const rc = await (await env.game.connect(player).start({ gasLimit: START_GAS })).wait();
  const ev = rc!.logs.map((l) => { try { return env.game.interface.parseLog(l); } catch { return null; } }).find((e) => e?.name === "Dealt");
  return ev!.args.id as bigint;
}

/** Ground truth for tests only: the mock debugger reads any handle. */
export async function board(env: Env, id: bigint) {
  const h = await env.game.handlesOf(id);
  const values: bigint[] = [];
  for (const v of h.cases) values.push(await fhevm.debugger.decryptEuint(FhevmType.euint64, v));
  const bluffs: boolean[] = [];
  for (const b of h.bluffs) bluffs.push(await fhevm.debugger.decryptEbool(b));
  return { values, bluffs, handles: h };
}

export const userDecrypt64 = (env: Env, handle: string, who: HardhatEthersSigner) =>
  fhevm.userDecryptEuint(FhevmType.euint64, handle, env.gameAddr, who);

export type PlayOpts = { keep?: number; endRound: 1 | 2 | 3 | 4; lieAt?: 1 | 2 | 3 };

/** Plays one full game with fixed case choices. Returns everything a test may assert on. */
export async function play(env: Env, player: HardhatEthersSigner, o: PlayOpts) {
  const id = await start(env, player);
  const keep = o.keep ?? 0;
  const order = [0, 1, 2, 3, 4, 5, 6, 7].filter((c) => c !== keep);
  const rounds = [order.slice(0, 3), order.slice(3, 5), order.slice(5, 6)];
  const g = env.game.connect(player);
  const offersSeen: bigint[] = [];
  const lastRound = o.endRound === 4 ? 3 : o.endRound;
  for (let r = 0; r < lastRound; r++) {
    if (r === 0) await (await g.pickAndOpen(id, keep, rounds[0])).wait();
    else await (await g.open(id, rounds[r])).wait();
    const h = await env.game.handlesOf(id);
    offersSeen.push(await userDecrypt64(env, h.offers[r], player));
    if (o.lieAt === r + 1) await (await g.lieDetector(id)).wait();
  }
  const rc = o.endRound === 4 ? await (await g.keepCase(id)).wait() : await (await g.deal(id)).wait();
  return { id, keep, rounds, offersSeen, settleReceipt: rc! };
}

/** Publicly decrypts the audit handles and sends publishAudit. */
export async function audit(env: Env, id: bigint, sender?: HardhatEthersSigner) {
  const handles = await env.game.auditHandles(id);
  const pub = await fhevm.publicDecrypt([...handles]);
  const g = sender ? env.game.connect(sender) : env.game;
  const rc = await (await g.publishAudit(id, pub.abiEncodedClearValues, pub.decryptionProof)).wait();
  return { pub, rc: rc!, handles };
}

export async function confidentialBalance(env: Env, who: HardhatEthersSigner): Promise<bigint> {
  const h = await env.token.confidentialBalanceOf(who.address);
  if (h === ethers.ZeroHash) return 0n;
  return fhevm.userDecryptEuint(FhevmType.euint64, h, env.tokenAddr, who);
}
