import { fhevm } from "hardhat";
import type { ContractTransactionReceipt } from "ethers";
import { expect } from "chai";
import { deployEnv, start, board, START_GAS, type Env } from "./helpers";

// Tier 2: uniformity evidence and an HCU guard on the real transactions (mock mode).
describe("SealedCase tier 2", function () {
  this.timeout(1_200_000);
  let env: Env;

  before(async function () {
    if (!fhevm.isMock) this.skip();
    env = await deployEnv();
  });

  it("chi-square: the 250 and the 0.01 prizes land in each case equally often (500 deals)", async function () {
    const [, p] = env.signers;
    const DEALS = Number(process.env.CHI_DEALS ?? 500);
    const pos250 = Array(8).fill(0);
    const pos001 = Array(8).fill(0);
    for (let k = 0; k < DEALS; k++) {
      const id = await start(env, p);
      const { values } = await board(env, id);
      pos250[values.indexOf(250_000_000n)]++;
      pos001[values.indexOf(10_000n)]++;
    }
    const chi = (obs: number[]) => obs.reduce((s, o) => s + (o - DEALS / 8) ** 2 / (DEALS / 8), 0);
    // 7 degrees of freedom; 24.32 is the p = 0.001 critical value, so a fair shuffle fails this 1 time in 1,000.
    console.log(`      250 by case ${pos250.join(" ")}  chi2 ${chi(pos250).toFixed(2)}`);
    console.log(`      0.01 by case ${pos001.join(" ")}  chi2 ${chi(pos001).toFixed(2)}`);
    expect(chi(pos250)).to.be.lessThan(24.32);
    expect(chi(pos001)).to.be.lessThan(24.32);
  });

  it("HCU guard: start and every open stay under half of the per-transaction limits", async function () {
    const [, p] = env.signers;
    const LIMIT = 20_000_000;
    const DEPTH = 5_000_000;
    const id = await start(env, p);
    const g = env.game.connect(p);
    const rcs: [string, ContractTransactionReceipt | null][] = [
      ["start", await (await g.start({ gasLimit: START_GAS })).wait()],
    ];
    const id2 = await env.game.activeGame(p.address);
    expect(id2).to.not.eq(id);
    rcs.push(["pickAndOpen", await (await g.pickAndOpen(id2, 0, [1, 2, 3])).wait()]);
    rcs.push(["open(2)", await (await g.open(id2, [4, 5])).wait()]);
    rcs.push(["open(1)", await (await g.open(id2, [6])).wait()]);
    await (await g.lieDetector(id2)).wait();
    rcs.push(["keepCase+fee+transfer", await (await g.keepCase(id2)).wait()]);
    for (const [name, rc] of rcs) {
      const h = fhevm.computeTransactionHCU(rc!);
      console.log(`      ${name.padEnd(22)} HCU ${h.globalHCU} (${((100 * h.globalHCU) / LIMIT).toFixed(1)} %), depth ${h.maxHCUDepth} (${((100 * h.maxHCUDepth) / DEPTH).toFixed(1)} %)`);
      expect(h.globalHCU).to.be.lessThan(LIMIT / 2);
      expect(h.maxHCUDepth).to.be.lessThan(DEPTH / 2);
    }
  });
});
