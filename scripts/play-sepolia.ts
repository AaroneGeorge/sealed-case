// Plays one full Sealed Case game on Sepolia with real decryptions and the on-chain audit, and prints
// tx links, timings and gas. Asserts the start() gas bound from the smoke test (M1).
//   PRIVATE_KEY=... npx hardhat run --network sepolia scripts/play-sepolia.ts
// Env: PLAY_END=1|2|3|4 (deal at offer N, or 4 = open own case; default 4)
//      PLAY_LIE=0|1|2|3 (round to use the Lie Detector in; default 2)
//      PLAY_KEEP=0..7 (case to keep; default random)
import { ethers } from "hardhat";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { node, sepolia as sepoliaFhe } from "@zama-fhe/sdk/node";

const START_GAS_BOUND = 10_000_000n; // M1 green threshold
const RPC = process.env.SEPOLIA_RPC_URL ?? "https://ethereum-sepolia-rpc.publicnode.com";
const TX = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;
const fmt = (x: bigint) => (Number(x) / 1e6).toFixed(2);

async function main() {
  const addrs = JSON.parse(readFileSync("addresses/sepolia.json", "utf8"));
  const provider = new ethers.JsonRpcProvider(RPC);
  const wallet = new ethers.Wallet(process.env.PRIVATE_KEY!, provider);
  const game = await ethers.getContractAt("SealedCase", addrs.SealedCase, wallet);
  const gameAddr = addrs.SealedCase as `0x${string}`;
  const sdk = new ZamaSDK(
    createConfig({ chains: [sepoliaFhe], signer: wallet, relayers: { [sepoliaFhe.id]: node({ timeout: 5 * 60_000 }) } }),
  );

  const end = Number(process.env.PLAY_END ?? 4);
  const lieAt = Number(process.env.PLAY_LIE ?? 2);
  const keep = process.env.PLAY_KEEP !== undefined ? Number(process.env.PLAY_KEEP) : Math.floor(Math.random() * 8);
  const others = [0, 1, 2, 3, 4, 5, 6, 7].filter((c) => c !== keep).sort(() => Math.random() - 0.5);
  const rounds = [others.slice(0, 3), others.slice(3, 5), others.slice(5, 6)];
  const bal0 = await provider.getBalance(wallet.address);
  const log: Record<string, unknown>[] = [];
  const t00 = performance.now();

  const send = async (label: string, p: Promise<ethers.ContractTransactionResponse>) => {
    const t0 = performance.now();
    const rc = (await (await p).wait())!;
    const ms = Math.round(performance.now() - t0);
    console.log(`${label.padEnd(22)} gas ${String(rc.gasUsed).padStart(9)}  mined ${(ms / 1000).toFixed(1)} s  ${TX(rc.hash)}`);
    log.push({ step: label, gas: rc.gasUsed.toString(), ms, tx: rc.hash, block: rc.blockNumber });
    return rc;
  };
  const decrypt = async (label: string, handles: string[]) => {
    const t0 = performance.now();
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await sdk.decryption.decryptValues(handles.map((h) => ({ encryptedValue: h as `0x${string}`, contractAddress: gameAddr })));
        const ms = Math.round(performance.now() - t0);
        console.log(`${label.padEnd(22)} decrypt ${(ms / 1000).toFixed(1)} s (attempt ${attempt})`);
        log.push({ step: label, decryptMs: ms, attempts: attempt });
        return handles.map((h) => r[h as `0x${string}`]);
      } catch (e) {
        if (attempt >= 6) throw e;
        console.log(`  ${label}: retry after ${(e as Error).message?.slice(0, 120)}`);
        await new Promise((res) => setTimeout(res, 4000));
      }
    }
  };

  const startRc = await send("start()", game.start({ gasLimit: 8_000_000 }));
  if (startRc.gasUsed >= START_GAS_BOUND) throw new Error(`start() used ${startRc.gasUsed} gas, above the ${START_GAS_BOUND} bound`);
  const id = (game.interface.parseLog(startRc.logs.find((l) => l.address.toLowerCase() === gameAddr.toLowerCase())!)!).args.id as bigint;
  console.log(`game #${id}, keeping case ${keep}`);

  const seen: bigint[] = [];
  const lastOfferRound = end === 4 ? 3 : end;
  for (let r = 0; r < lastOfferRound; r++) {
    if (r === 0) await send(`pickAndOpen(${rounds[0]})`, game.pickAndOpen(id, keep, rounds[0], { gasLimit: 3_000_000 }));
    else await send(`open(${rounds[r]})`, game.open(id, rounds[r], { gasLimit: 3_000_000 }));
    const h = await game.handlesOf(id);
    const vals = (await decrypt(`round ${r + 1} values+offer`, [...rounds[r].map((c) => h.cases[c]), h.offers[r]])) as bigint[];
    const offer = vals[vals.length - 1];
    seen.push(offer);
    console.log(`  opened ${rounds[r].map((c, i) => `#${c}=${fmt(vals[i])}`).join(" ")}  offer ${r + 1}: ${fmt(offer)} cUSDT`);
    if (lieAt === r + 1) {
      await send("lieDetector()", game.lieDetector(id, { gasLimit: 1_000_000 }));
      const [b] = await decrypt("bluff bit", [(await game.handlesOf(id)).bluffs[r]]);
      console.log(`  Lie Detector: round ${r + 1} call is ${b ? "a BLUFF" : "the TRUTH"}`);
    }
  }
  if (end === 4) await send("keepCase()", game.keepCase(id, { gasLimit: 3_000_000 }));
  else await send("deal()", game.deal(id, { gasLimit: 3_000_000 }));
  const [paid] = (await decrypt("paid amount", [(await game.handlesOf(id)).paid])) as bigint[];
  console.log(`  paid ${fmt(paid)} cUSDT (confidential transfer)`);

  const handles = (await game.auditHandles(id)) as string[];
  const t0 = performance.now();
  const pub = await sdk.decryption.decryptPublicValues(handles as `0x${string}`[]);
  const pubMs = Math.round(performance.now() - t0);
  console.log(`public decrypt (${handles.length})  ${(pubMs / 1000).toFixed(1)} s`);
  log.push({ step: "public decrypt", decryptMs: pubMs });
  await send("publishAudit()", game.publishAudit(id, pub.abiEncodedClearValues, pub.decryptionProof, { gasLimit: 3_000_000 }));

  const a = await game.getAudit(id);
  const ok = {
    exact: a.exact,
    paidInFull: a.paidInFull,
    offersMatch: seen.every((o, i) => o === a.offer[i]),
    paidMatches: a.paid === paid,
  };
  console.log(`audit: board ${a.value.map(fmt).join(" ")} | bluffs ${a.bluff.join(",")} | offers ${a.offer.map(fmt).join(" ")}`);
  console.log(`audit: ${JSON.stringify(ok)}`);
  const spent = bal0 - (await provider.getBalance(wallet.address));
  const totalS = ((performance.now() - t00) / 1000).toFixed(1);
  console.log(`total ${totalS} s, ETH spent ${ethers.formatEther(spent)}`);
  if (!Object.values(ok).every(Boolean)) throw new Error("audit check failed");

  mkdirSync("docs/runs", { recursive: true });
  const file = `docs/runs/play-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(file, JSON.stringify({ game: gameAddr, id: id.toString(), keep, rounds, end, lieAt, seen: seen.map(String), paid: String(paid), ok, totalS, ethSpent: ethers.formatEther(spent), log }, null, 2));
  console.log(`saved ${file}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
