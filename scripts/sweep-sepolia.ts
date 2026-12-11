// Audits every settled, unaudited game on the deployed table (frees its reserved budget), and optionally makes a
// forfeit on purpose to exercise the 11-value audit on Sepolia.
//   PRIVATE_KEY=... npx hardhat run --network sepolia scripts/sweep-sepolia.ts
// Env: SWEEP_FORFEIT=1 first starts a game, abandons it with a second start(), then sweeps (which audits the forfeit).
import { ethers } from "hardhat";
import { readFileSync } from "fs";
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { node, sepolia as sepoliaFhe } from "@zama-fhe/sdk/node";

const RPC = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const SETTLED = 5n;

async function main() {
  const addrs = JSON.parse(readFileSync("addresses/sepolia.json", "utf8"));
  const provider = new ethers.JsonRpcProvider(RPC);
  const wallet = new ethers.Wallet(process.env.PRIVATE_KEY!, provider);
  const game = await ethers.getContractAt("SealedCase", addrs.SealedCase, wallet);
  const sdk = new ZamaSDK(
    createConfig({ chains: [sepoliaFhe], signer: wallet, relayers: { [sepoliaFhe.id]: node({ timeout: 5 * 60_000 }) } }),
  );

  if (process.env.SWEEP_FORFEIT) {
    const a = await (await game.start({ gasLimit: 8_000_000 })).wait();
    await (await game.pickAndOpen(await game.activeGame(wallet.address), 0, [1, 2, 3], { gasLimit: 3_000_000 })).wait();
    const b = await (await game.start({ gasLimit: 8_000_000 })).wait();
    console.log(`forfeit made: start ${a!.hash}, abandoned by start ${b!.hash}`);
  }

  console.log(`budget before: ${ethers.formatUnits(await game.budget(), 6)} cUSDT`);
  const count = await game.gameCount();
  let swept = 0;
  for (let id = 1n; id <= count; id++) {
    const g = await game.getGame(id);
    if (g.phase !== SETTLED) continue;
    const handles = (await game.auditHandles(id)) as `0x${string}`[];
    try {
      const t0 = performance.now();
      const pub = await sdk.decryption.decryptPublicValues(handles);
      const rc = await (await game.publishAudit(id, pub.abiEncodedClearValues, pub.decryptionProof, { gasLimit: 3_000_000 })).wait();
      const a = await game.getAudit(id);
      console.log(
        `game #${id}${g.forfeited ? " (forfeit, 11 values)" : ""}: audited in ${((performance.now() - t0) / 1000).toFixed(1)} s, ` +
          `exact ${a.exact}, paid in full ${a.paidInFull}, gas ${rc!.gasUsed}, https://sepolia.etherscan.io/tx/${rc!.hash}`,
      );
      swept++;
    } catch (e) {
      console.log(`game #${id}: audit failed: ${(e as Error).message?.slice(0, 200)}`);
    }
  }
  console.log(`swept ${swept} game(s); budget after: ${ethers.formatUnits(await game.budget(), 6)} cUSDT`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
