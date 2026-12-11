import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";

// Hour-1 smoke test, mock mode (S3). Prints gas and HCU so docs/SMOKE.md can quote them.
describe("Smoke (mock)", function () {
  before(function () {
    if (!fhevm.isMock) this.skip();
  });

  it("seals, opens, settles and publishes a checked audit", async function () {
    const [player] = await ethers.getSigners();
    const smoke = await (await ethers.getContractFactory("Smoke")).deploy();
    const addr = await smoke.getAddress();

    const r1 = await (await smoke.seal({ gasLimit: 16_000_000 })).wait();
    const h1 = fhevm.computeTransactionHCU(r1!);
    console.log(`      seal(): gas ${r1!.gasUsed}, HCU ${h1.globalHCU}, depth ${h1.maxHCUDepth}`);

    const values: bigint[] = [];
    for (let i = 0; i < 8; i++) values.push(await fhevm.debugger.decryptEuint(FhevmType.euint64, await smoke.value(i)));
    expect([...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))).to.deep.eq(
      [10_000n, 1_000_000n, 5_000_000n, 10_000_000n, 25_000_000n, 50_000_000n, 100_000_000n, 250_000_000n],
    );

    const r2 = await (await smoke.open3()).wait();
    const h2 = fhevm.computeTransactionHCU(r2!);
    console.log(`      open3(): gas ${r2!.gasUsed}, HCU ${h2.globalHCU}, depth ${h2.maxHCUDepth}`);
    const v1 = await fhevm.userDecryptEuint(FhevmType.euint64, await smoke.value(1), addr, player);
    expect(v1).to.eq(values[1]);
    const offer = await fhevm.userDecryptEuint(FhevmType.euint64, await smoke.offer(), addr, player);
    console.log(`      offer ${offer}`);

    const r3 = await (await smoke.settle()).wait();
    console.log(`      settle(): gas ${r3!.gasUsed}`);
    const handles = await smoke.auditHandles();
    const pub = await fhevm.publicDecrypt([...handles]);
    const r4 = await (await smoke.publish(pub.abiEncodedClearValues, pub.decryptionProof)).wait();
    console.log(`      publish(12 handles): gas ${r4!.gasUsed}`);
    expect(await smoke.published()).to.eq(true);
    expect(await smoke.clearOffer()).to.eq(offer);

    // tampered values must be rejected
    const bad = ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint64[8]", "bool[3]", "uint64"],
      [[...values].reverse(), [false, false, false], offer],
    );
    await expect(smoke.publish(bad, pub.decryptionProof)).to.be.reverted;
  });
});
