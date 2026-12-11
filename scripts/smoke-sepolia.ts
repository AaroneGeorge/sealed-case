// Hour-1 smoke test on Sepolia (S4-S8). Usage:
//   PRIVATE_KEY=... npx hardhat run --network sepolia scripts/smoke-sepolia.ts
// Optional: SMOKE_ADDR=0x... to reuse a deployed Smoke contract; SKIP_TOKEN=1 to skip S8.
import { ethers } from "hardhat";
import { writeFileSync, mkdirSync } from "fs";
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { node, sepolia as sepoliaFhe } from "@zama-fhe/sdk/node";

const CUSDT = "0x4E7B06D78965594eB5EF5414c357ca21E1554491";
const USDT = "0xa7dA08FafDC9097Cc0E7D4f113A61e31d7e8e9b0";
const RPC = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";

const now = () => performance.now();
const secs = (ms: number) => Math.round(ms / 100) / 10;
const out: Record<string, unknown> = { startedAt: new Date().toISOString() };

async function retry<T>(label: string, fn: () => Promise<T>, tries = 8): Promise<{ v: T; ms: number; attempts: number }> {
  const t0 = now();
  let last: unknown;
  for (let i = 1; i <= tries; i++) {
    try {
      const v = await fn();
      return { v, ms: now() - t0, attempts: i };
    } catch (e) {
      last = e;
      console.log(`  ${label}: attempt ${i} failed: ${(e as Error).message?.slice(0, 160)}`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  throw last;
}

async function main() {
  const provider = new ethers.JsonRpcProvider(RPC);
  const wallet = new ethers.Wallet(process.env.PRIVATE_KEY!, provider);
  const me = wallet.address;
  const bal0 = await provider.getBalance(me);
  console.log(`deployer ${me} balance ${ethers.formatEther(bal0)} ETH`);

  const sdk = new ZamaSDK(
    createConfig({ chains: [sepoliaFhe], signer: wallet, relayers: { [sepoliaFhe.id]: node({ timeout: 5 * 60_000 }) } }),
  );

  let smoke;
  if (process.env.SMOKE_ADDR) {
    smoke = await ethers.getContractAt("Smoke", process.env.SMOKE_ADDR, wallet);
  } else {
    const f = await ethers.getContractFactory("Smoke", wallet);
    const c = await f.deploy();
    const r = await c.deploymentTransaction()!.wait();
    console.log(`S4 deployed Smoke at ${await c.getAddress()} gas ${r!.gasUsed}`);
    out.deployGas = r!.gasUsed.toString();
    smoke = c;
  }
  const addr = await smoke.getAddress();
  out.smoke = addr;

  const sends = async (label: string, p: Promise<ethers.ContractTransactionResponse>) => {
    const t0 = now();
    const tx = await p;
    const r = await tx.wait();
    const ms = now() - t0;
    const fee = r!.gasUsed * r!.gasPrice;
    console.log(`${label}: gas ${r!.gasUsed}, mined in ${secs(ms)} s, fee ${ethers.formatEther(fee)} ETH, tx ${r!.hash}`);
    return { r: r!, ms, fee };
  };

  const rounds: Record<string, unknown>[] = [];
  for (let k = 0; k < 3; k++) {
    const s = await sends(`S5 seal() #${k + 1}`, smoke.seal({ gasLimit: 16_000_000 }));
    const o = await sends(`   open3() #${k + 1}`, smoke.open3({ gasLimit: 5_000_000 }));
    const hs = [await smoke.value(1), await smoke.value(2), await smoke.value(3), await smoke.offer()];
    const d = await retry("decryptValues", () =>
      sdk.decryption.decryptValues(hs.map((h) => ({ encryptedValue: h as `0x${string}`, contractAddress: addr as `0x${string}` }))),
    );
    const vals = hs.map((h) => String(d.v[h as `0x${string}`]));
    console.log(`S6 user decrypt #${k + 1} (${k === 0 ? "cold, with permit" : "warm"}): ${secs(d.ms)} s, attempts ${d.attempts}, values ${vals.join(",")}`);
    rounds.push({
      sealGas: s.r.gasUsed.toString(), sealMs: Math.round(s.ms), sealFeeEth: ethers.formatEther(s.fee),
      openGas: o.r.gasUsed.toString(), openMs: Math.round(o.ms), openFeeEth: ethers.formatEther(o.fee),
      decryptMs: Math.round(d.ms), decryptAttempts: d.attempts, roundMs: Math.round(o.ms + d.ms),
    });
  }
  out.rounds = rounds;

  const st = await sends("S7 settle()", smoke.settle({ gasLimit: 3_000_000 }));
  const handles = (await smoke.auditHandles()) as string[];
  const pd = await retry("decryptPublicValues", () => sdk.decryption.decryptPublicValues(handles as `0x${string}`[]));
  console.log(`S7 public decrypt of 12 handles: ${secs(pd.ms)} s, attempts ${pd.attempts}`);
  const pub = await sends("S7 publish()", smoke.publish(pd.v.abiEncodedClearValues, pd.v.decryptionProof, { gasLimit: 3_000_000 }));
  out.settle = { gas: st.r.gasUsed.toString(), publicDecryptMs: Math.round(pd.ms), publishGas: pub.r.gasUsed.toString(), ok: await smoke.published() };

  if (!process.env.SKIP_TOKEN) {
    try {
      const usdt = new ethers.Contract(USDT, ["function mint(address,uint256)", "function approve(address,uint256) returns (bool)"], wallet);
      const amount = 1_000n * 1_000_000n;
      await sends("S8 USDTMock.mint", usdt.mint(me, amount));
      await sends("S8 approve", usdt.approve(addr, amount));
      const f = await sends("S8 fund (wrap)", smoke.fund(USDT, CUSDT, amount, { gasLimit: 1_500_000 }));
      const p = await sends("S8 payOffer", smoke.payOffer(CUSDT, { gasLimit: 3_000_000 }));
      const paid = (await smoke.paid()) as `0x${string}`;
      const pdv = await retry("decrypt paid", () => sdk.decryption.decryptValues([{ encryptedValue: paid, contractAddress: addr as `0x${string}` }]));
      console.log(`S8 paid decrypts to ${pdv.v[paid]} in ${secs(pdv.ms)} s`);
      out.token = { ok: true, fundGas: f.r.gasUsed.toString(), payGas: p.r.gasUsed.toString(), paid: String(pdv.v[paid]) };
    } catch (e) {
      console.log(`S8 token path FAILED: ${(e as Error).message?.slice(0, 300)}`);
      out.token = { ok: false, error: (e as Error).message?.slice(0, 300) };
    }
  }

  const bal1 = await provider.getBalance(me);
  out.ethSpent = ethers.formatEther(bal0 - bal1);
  console.log(`ETH spent: ${out.ethSpent}`);
  mkdirSync("docs", { recursive: true });
  writeFileSync(`docs/smoke-results-${Date.now()}.json`, JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
