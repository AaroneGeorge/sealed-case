import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { FhevmType } from "@fhevm/hardhat-plugin";
import {
  TABLE, MAX_PRIZE, NETWORK, Phase, refOffer, refPayout, deployEnv, fundTable, start, board, userDecrypt64,
  play, audit, confidentialBalance, START_GAS, type Env,
} from "./helpers";

const sorted = (xs: bigint[]) => [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

describe("SealedCase", function () {
  this.timeout(600_000);
  let env: Env;

  before(function () {
    if (!fhevm.isMock) this.skip();
  });

  beforeEach(async function () {
    env = await deployEnv();
  });

  // 1 ---------------------------------------------------------------------------------------------
  describe("1. sorting network", function () {
    it("the 19 comparators sort all 256 binary inputs (0-1 principle)", function () {
      for (let x = 0; x < 256; x++) {
        const a = [...Array(8)].map((_, i) => (x >> i) & 1);
        for (const [i, j] of NETWORK) if (a[i] > a[j]) [a[i], a[j]] = [a[j], a[i]];
        for (let i = 1; i < 8; i++) expect(a[i - 1] <= a[i], `input ${x}`).to.eq(true);
      }
      expect(NETWORK.length).to.eq(19);
    });
  });

  // 2 ---------------------------------------------------------------------------------------------
  describe("2. permutation", function () {
    it("200 deals: the decrypted board is always exactly the prize table", async function () {
      const [, p] = env.signers;
      const firstSlot = new Map<bigint, number>();
      for (let k = 0; k < 200; k++) {
        const id = await start(env, p); // each start forfeits the previous game, so the budget never runs out
        const { values } = await board(env, id);
        expect(sorted(values)).to.deep.eq(TABLE);
        firstSlot.set(values[0], (firstSlot.get(values[0]) ?? 0) + 1);
      }
      // weak sanity check only (the chi-square test is tier 2): case 0 saw at least 5 different prizes
      expect(firstSlot.size).to.be.greaterThanOrEqual(5);
    });
  });

  // 3 ---------------------------------------------------------------------------------------------
  describe("3. banker differential", function () {
    it("constants: no intermediate can overflow uint64", async function () {
      const [total, maxPrize, maxHi] = await env.harness.constants();
      expect(total * maxHi < 2n ** 64n).to.eq(true);
      expect(maxPrize * 8n < 2n ** 64n).to.eq(true);
      expect(total).to.eq(TABLE.reduce((a, b) => a + b, 0n));
    });

    it("named edge cases: encrypted offer == BankerMath == reference", async function () {
      const [p] = env.signers;
      const h = env.harness.connect(p);
      const cases: [bigint, bigint, bigint, boolean, number][] = [
        [50_000_000n, 250_000_000n, 5n, false, 0], // kept * n == sum: "strictly greater" is false
        [50_000_000n, 250_000_000n, 5n, true, 0],
        [10_000n, 30_010_000n, 3n, false, 1], // 0.01 as the kept case
        [10_000n, 30_010_000n, 3n, true, 1],
        [250_000_000n, 251_000_000n, 2n, false, 2],
        [250_000_000n, 251_000_000n, 2n, true, 2],
        [1_000_000n, 1_010_000n, 2n, false, 2],
        [33_333_333n, 99_999_997n, 3n, false, 1], // floor rounding
        [441_010_000n - 10_000n, 441_010_000n, 8n, false, 0],
      ];
      for (const [kept, sum, n, bluff, r] of cases) {
        await (await h.encOffer(kept, sum, n, bluff, r)).wait();
        const enc = await fhevm.userDecryptEuint(FhevmType.euint64, await h.lastOffer(), await h.getAddress(), p);
        const clear = await h.offer(kept, sum, n, bluff, r);
        expect(clear, `clear ${kept}/${sum}/${n}/${bluff}/${r}`).to.eq(refOffer(kept, sum, n, bluff, r));
        expect(enc, `enc ${kept}/${sum}/${n}/${bluff}/${r}`).to.eq(clear);
      }
    });

    it("the fee: encrypted afterFee == BankerMath.payout, including on a 0.01 payout", async function () {
      const [p] = env.signers;
      const h = env.harness.connect(p);
      for (const x of [10_000n, 9_999n, 1n, 0n, 250_000_000n, 63_842_401n]) {
        await (await h.encAfterFee(x)).wait();
        const enc = await fhevm.userDecryptEuint(FhevmType.euint64, await h.lastFee(), await h.getAddress(), p);
        expect(enc).to.eq(await h.payout(x, true));
        expect(enc).to.eq(refPayout(x, true));
        expect(await h.payout(x, false)).to.eq(x);
      }
    });

    it("random games: every encrypted offer equals BankerMath on the decrypted inputs", async function () {
      const [, p] = env.signers;
      const g = env.game.connect(p);
      const GAMES = Number(process.env.DIFF_GAMES ?? 100);
      let checked = 0;
      for (let k = 0; k < GAMES; k++) {
        const id = await start(env, p);
        const { values, bluffs } = await board(env, id);
        const keep = k % 8;
        const others = [0, 1, 2, 3, 4, 5, 6, 7].filter((c) => c !== keep).sort(() => Math.random() - 0.5);
        const rounds = [others.slice(0, 3), others.slice(3, 5), others.slice(5, 6)];
        let sum = TABLE.reduce((a, b) => a + b, 0n);
        let n = 8n;
        for (let r = 0; r < 3; r++) {
          if (r === 0) await (await g.pickAndOpen(id, keep, rounds[0])).wait();
          else await (await g.open(id, rounds[r])).wait();
          for (const c of rounds[r]) sum -= values[c];
          n -= BigInt(rounds[r].length);
          const enc = await userDecrypt64(env, (await env.game.handlesOf(id)).offers[r], p);
          const clear = await env.harness.offer(values[keep], sum, n, bluffs[r], r);
          expect(enc).to.eq(clear);
          checked++;
        }
      }
      expect(checked).to.eq(GAMES * 3);
    });
  });

  // 4 ---------------------------------------------------------------------------------------------
  describe("4. ACL", function () {
    it("the kept case and the running sum stay sealed for everyone until settle", async function () {
      const [deployer, p, stranger] = env.signers;
      const id = await start(env, p);
      const g = env.game.connect(p);
      await (await g.pickAndOpen(id, 5, [0, 1, 2])).wait();
      await (await g.open(id, [3, 4])).wait();
      await (await g.open(id, [6])).wait();
      const h = await env.game.handlesOf(id);
      for (const who of [p.address, stranger.address, deployer.address, env.tokenAddr]) {
        expect(await env.acl.isAllowed(h.cases[5], who), `kept readable by ${who}`).to.eq(false);
        expect(await env.acl.isAllowed(h.cases[7], who), `unopened readable by ${who}`).to.eq(false);
      }
      expect(await env.acl.isAllowedForDecryption(h.cases[5])).to.eq(false);
      expect(await env.game.keptReadable(id)).to.eq(false);
      await expect(userDecrypt64(env, h.cases[5], p)).to.be.rejected;
      await expect(userDecrypt64(env, h.cases[7], p)).to.be.rejected;
      // opened cases and offers: readable by the player only
      for (const c of [0, 1, 2, 3, 4, 6]) {
        expect(await env.acl.isAllowed(h.cases[c], p.address)).to.eq(true);
        expect(await env.acl.isAllowed(h.cases[c], stranger.address)).to.eq(false);
      }
      for (const o of h.offers) expect(await env.acl.isAllowed(o, p.address)).to.eq(true);
      await expect(userDecrypt64(env, h.cases[0], stranger)).to.be.rejected;
    });

    it("the running sum is granted to no one, in every round", async function () {
      const [deployer, p, stranger] = env.signers;
      const usdt = await (await ethers.getContractFactory("MockUSDT")).deploy();
      const harness = await (await ethers.getContractFactory("SealedCaseHarness")).deploy(ethers.ZeroAddress, await usdt.getAddress());
      const hAddr = await harness.getAddress();
      const rc = await (await harness.connect(p).start({ gasLimit: 8_000_000 })).wait();
      const id = harness.interface.parseLog(rc!.logs.find((l) => l.address === hAddr)!)!.args.id as bigint;
      const sums: string[] = [];
      await (await harness.connect(p).pickAndOpen(id, 0, [1, 2, 3])).wait();
      sums.push(await harness.sumOf(id));
      await (await harness.connect(p).lieDetector(id)).wait();
      await (await harness.connect(p).open(id, [4, 5])).wait();
      sums.push(await harness.sumOf(id));
      await (await harness.connect(p).open(id, [6])).wait();
      sums.push(await harness.sumOf(id));
      await (await harness.connect(p).keepCase(id)).wait();
      expect(new Set(sums).size).to.eq(3);
      for (const s of sums) {
        for (const who of [p.address, stranger.address, deployer.address, env.tokenAddr]) {
          expect(await env.acl.isAllowed(s, who), `sum readable by ${who}`).to.eq(false);
        }
        expect(await env.acl.isAllowed(s, hAddr)).to.eq(true); // only the contract itself
        expect(await env.acl.isAllowedForDecryption(s)).to.eq(false); // never made public, even after settle
        await expect(fhevm.userDecryptEuint(FhevmType.euint64, s, hAddr, p)).to.be.rejected;
      }
    });

    it("Lie Detector: grants only this round's bluff bit, once", async function () {
      const [, p] = env.signers;
      const id = await start(env, p);
      const g = env.game.connect(p);
      await (await g.pickAndOpen(id, 0, [1, 2, 3])).wait();
      await (await g.open(id, [4, 5])).wait();
      let h = await env.game.handlesOf(id);
      for (const b of h.bluffs) expect(await env.acl.isAllowed(b, p.address)).to.eq(false);
      await (await g.lieDetector(id)).wait();
      h = await env.game.handlesOf(id);
      expect(await env.acl.isAllowed(h.bluffs[0], p.address)).to.eq(false);
      expect(await env.acl.isAllowed(h.bluffs[1], p.address)).to.eq(true);
      expect(await env.acl.isAllowed(h.bluffs[2], p.address)).to.eq(false);
      const { bluffs } = await board(env, id);
      expect(await fhevm.userDecryptEbool(h.bluffs[1], env.gameAddr, p)).to.eq(bluffs[1]);
      await expect(g.lieDetector(id)).to.be.revertedWithCustomError(env.game, "LieDetectorAlreadyUsed");
      await (await g.open(id, [6])).wait();
      await expect(g.lieDetector(id)).to.be.revertedWithCustomError(env.game, "LieDetectorAlreadyUsed");
    });

    it("after settle the whole board and the paid amount are publicly decryptable", async function () {
      const [, p] = env.signers;
      const { id } = await play(env, p, { endRound: 2 });
      const h = await env.game.handlesOf(id);
      for (const v of h.cases) expect(await env.acl.isAllowedForDecryption(v)).to.eq(true);
      for (const b of h.bluffs) expect(await env.acl.isAllowedForDecryption(b)).to.eq(true);
      expect(await env.acl.isAllowedForDecryption(h.paid)).to.eq(true);
    });
  });

  // 5 ---------------------------------------------------------------------------------------------
  describe("5. state machine: every illegal move reverts", function () {
    it("moves out of order, bad cases, other addresses", async function () {
      const [, p, q] = env.signers;
      const g = env.game.connect(p);
      await expect(g.open(1, [1, 2])).to.be.revertedWithCustomError(env.game, "NotYourGame"); // no game yet
      const id = await start(env, p);
      await expect(g.open(id, [1, 2])).to.be.revertedWithCustomError(env.game, "WrongPhase");
      await expect(g.deal(id)).to.be.revertedWithCustomError(env.game, "WrongPhase");
      await expect(g.lieDetector(id)).to.be.revertedWithCustomError(env.game, "WrongPhase");
      await expect(g.keepCase(id)).to.be.revertedWithCustomError(env.game, "WrongPhase");
      await expect(g.pickAndOpen(id, 8, [1, 2, 3])).to.be.revertedWithCustomError(env.game, "BadCase");
      await expect(g.pickAndOpen(id, 0, [0, 1, 2])).to.be.revertedWithCustomError(env.game, "BadCase"); // kept case
      await expect(g.pickAndOpen(id, 0, [1, 1, 2])).to.be.revertedWithCustomError(env.game, "BadCase"); // duplicate
      await expect(g.pickAndOpen(id, 0, [1, 2, 9])).to.be.revertedWithCustomError(env.game, "BadCase");
      await expect(g.pickAndOpen(id, 0, [1, 2])).to.be.revertedWithCustomError(env.game, "WrongCaseCount");
      await expect(g.pickAndOpen(id, 0, [1, 2, 3, 4])).to.be.revertedWithCustomError(env.game, "WrongCaseCount");
      await expect(env.game.connect(q).pickAndOpen(id, 0, [1, 2, 3])).to.be.revertedWithCustomError(env.game, "NotYourGame");

      await (await g.pickAndOpen(id, 0, [1, 2, 3])).wait();
      await expect(g.pickAndOpen(id, 0, [4, 5, 6])).to.be.revertedWithCustomError(env.game, "WrongPhase");
      await expect(g.open(id, [1, 4])).to.be.revertedWithCustomError(env.game, "BadCase"); // already opened
      await expect(g.open(id, [0, 4])).to.be.revertedWithCustomError(env.game, "BadCase"); // kept
      await expect(g.open(id, [4])).to.be.revertedWithCustomError(env.game, "WrongCaseCount");
      await expect(g.keepCase(id)).to.be.revertedWithCustomError(env.game, "WrongPhase"); // only after offer 3
      await expect(env.game.connect(q).deal(id)).to.be.revertedWithCustomError(env.game, "NotYourGame");
      await expect(env.game.connect(q).lieDetector(id)).to.be.revertedWithCustomError(env.game, "NotYourGame");

      await (await g.open(id, [4, 5])).wait();
      await (await g.open(id, [6])).wait();
      await expect(g.open(id, [7])).to.be.revertedWithCustomError(env.game, "WrongPhase");
      await (await g.deal(id)).wait();
      for (const call of [g.deal(id), g.keepCase(id), g.lieDetector(id), g.open(id, [7]), g.pickAndOpen(id, 0, [1, 2, 3])]) {
        await expect(call).to.be.revertedWithCustomError(env.game, "WrongPhase");
      }
      expect(await env.game.activeGame(p.address)).to.eq(0n);
    });
  });

  // 6 ---------------------------------------------------------------------------------------------
  describe("6. full games pay exactly BankerMath.payout in cUSDT", function () {
    const variants: { endRound: 1 | 2 | 3 | 4; lieAt?: 1 | 2 | 3 }[] = [];
    for (const endRound of [1, 2, 3, 4] as const) {
      variants.push({ endRound });
      variants.push({ endRound, lieAt: (endRound === 4 ? 3 : endRound) as 1 | 2 | 3 });
    }
    variants.push({ endRound: 4, lieAt: 1 });
    variants.push({ endRound: 3, lieAt: 2 });

    for (const v of variants) {
      it(`${v.endRound === 4 ? "open own case" : `deal at offer ${v.endRound}`}${v.lieAt ? `, Lie Detector in round ${v.lieAt}` : ""}`, async function () {
        const [, p] = env.signers;
        const before = await confidentialBalance(env, p);
        const r = await play(env, p, { ...v, keep: 3 });
        const { values } = await board(env, r.id);
        const x = v.endRound === 4 ? values[3] : r.offersSeen[v.endRound - 1];
        const expected = refPayout(x, !!v.lieAt);
        expect(await env.harness.payout(x, !!v.lieAt)).to.eq(expected);
        const after = await confidentialBalance(env, p);
        expect(after - before).to.eq(expected);
        const h = await env.game.handlesOf(r.id);
        expect(await userDecrypt64(env, h.paid, p)).to.eq(expected);
        const gm = await env.game.getGame(r.id);
        expect(gm.phase).to.eq(Phase.Settled);
        expect(gm.endRound).to.eq(v.endRound);
        expect(gm.lieRound).to.eq(v.lieAt ?? 0);
      });
    }

    it("points-only table: same game, no token, no budget", async function () {
      const pts = await deployEnv({ pointsOnly: true });
      const [, p] = pts.signers;
      expect(await pts.game.pointsOnly()).to.eq(true);
      await expect(pts.game.fund(1n)).to.be.revertedWithCustomError(pts.game, "PointsOnlyTable");
      const r = await play(pts, p, { endRound: 2, lieAt: 1 });
      const h = await pts.game.handlesOf(r.id);
      expect(await userDecrypt64(pts, h.paid, p)).to.eq(refPayout(r.offersSeen[1], true));
      const a = await audit(pts, r.id);
      expect(a.rc.status).to.eq(1);
      const au = await pts.game.getAudit(r.id);
      expect(au.exact).to.eq(true);
      expect(au.paidInFull).to.eq(true);
    });
  });

  // 7 ---------------------------------------------------------------------------------------------
  describe("7. audit", function () {
    it("a correct proof fills the audit, recomputes every offer and frees the budget", async function () {
      const [, p, anyone] = env.signers;
      const budget0 = await env.game.budget();
      const r = await play(env, p, { endRound: 3, lieAt: 2, keep: 6 });
      expect(await env.game.budget()).to.eq(budget0 - MAX_PRIZE);
      const { values, bluffs } = await board(env, r.id);
      await audit(env, r.id, anyone); // permissionless
      const a = await env.game.getAudit(r.id);
      expect([...a.value]).to.deep.eq(values);
      expect([...a.bluff]).to.deep.eq(bluffs);
      expect([...a.offer]).to.deep.eq(r.offersSeen); // V6: what the player saw == what the contract recomputes
      expect(a.exact).to.eq(true);
      expect(a.paid).to.eq(refPayout(r.offersSeen[2], true));
      expect(a.expectedPaid).to.eq(a.paid);
      expect(a.paidInFull).to.eq(true);
      expect((await env.game.getGame(r.id)).phase).to.eq(Phase.Audited);
      expect(await env.game.budget()).to.eq(budget0 - a.paid); // budget after audit = funded - paid
    });

    it("rejects wrong values, reordered handles, another game's proof and a second call", async function () {
      const [, p, q] = env.signers;
      const r1 = await play(env, p, { endRound: 1 });
      const r2 = await play(env, q, { endRound: 2 });
      const h1 = await env.game.auditHandles(r1.id);
      const pub1 = await fhevm.publicDecrypt([...h1]);
      const pub2 = await fhevm.publicDecrypt([...(await env.game.auditHandles(r2.id))]);
      const coder = ethers.AbiCoder.defaultAbiCoder();
      const [vals, bl, paid] = coder.decode(["uint64[8]", "bool[3]", "uint64"], pub1.abiEncodedClearValues);
      const v = [...vals] as bigint[];

      const swapped = [...v];
      [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
      const wrong = coder.encode(["uint64[8]", "bool[3]", "uint64"], [swapped, [...bl], paid]);
      await expect(env.game.publishAudit(r1.id, wrong, pub1.decryptionProof)).to.be.reverted;
      const morePaid = coder.encode(["uint64[8]", "bool[3]", "uint64"], [v, [...bl], (paid as bigint) + 1n]);
      await expect(env.game.publishAudit(r1.id, morePaid, pub1.decryptionProof)).to.be.reverted;

      // values decrypted in another handle order, with a valid proof for that order
      const reordered = [...h1];
      [reordered[0], reordered[1]] = [reordered[1], reordered[0]];
      const pubR = await fhevm.publicDecrypt(reordered);
      await expect(env.game.publishAudit(r1.id, pubR.abiEncodedClearValues, pubR.decryptionProof)).to.be.reverted;

      await expect(env.game.publishAudit(r1.id, pub2.abiEncodedClearValues, pub2.decryptionProof)).to.be.reverted;
      await expect(env.game.publishAudit(r1.id, pub1.abiEncodedClearValues, pub2.decryptionProof)).to.be.reverted;

      await (await env.game.publishAudit(r1.id, pub1.abiEncodedClearValues, pub1.decryptionProof)).wait();
      await expect(env.game.publishAudit(r1.id, pub1.abiEncodedClearValues, pub1.decryptionProof))
        .to.be.revertedWithCustomError(env.game, "WrongPhase");
    });

    it("cannot audit a game that is still in play", async function () {
      const [, p] = env.signers;
      const id = await start(env, p);
      await expect(env.game.publishAudit(id, "0x", "0x")).to.be.revertedWithCustomError(env.game, "WrongPhase");
      await expect(env.game.auditHandles(id)).to.not.be.reverted;
    });
  });

  // 8 ---------------------------------------------------------------------------------------------
  describe("8. no clear values in events", function () {
    it("no log of a full game carries a prize or an offer before publishAudit", async function () {
      const [, p] = env.signers;
      const fromBlock = await ethers.provider.getBlockNumber();
      const r = await play(env, p, { endRound: 4, lieAt: 2 });
      const { values } = await board(env, r.id);
      const paid = refPayout(values[r.keep], true);
      // Hidden per-game numbers must appear in no log at all (the coprocessor's included).
      const hidden = new Set<bigint>([...r.offersSeen, paid]);
      // Our own contracts must not even print the public prize amounts (no value-to-case hint).
      const ours = new Set<string>([env.gameAddr.toLowerCase(), env.tokenAddr.toLowerCase()]);
      const prizes = new Set<bigint>([...TABLE, ...values]);
      const logs = await ethers.provider.getLogs({ fromBlock, toBlock: "latest" });
      expect(logs.length).to.be.greaterThan(5);
      let ownWords = 0;
      for (const l of logs) {
        const parts = [...l.topics, ...(l.data.length > 2 ? l.data.slice(2).match(/.{64}/g)!.map((w) => "0x" + w) : [])];
        const own = ours.has(l.address.toLowerCase());
        for (const w of parts) {
          const n = BigInt(w);
          expect(hidden.has(n), `hidden value in log of ${l.address}`).to.eq(false);
          if (own) {
            ownWords++;
            expect(prizes.has(n), `prize amount in log of ${l.address}`).to.eq(false);
          }
        }
      }
      expect(ownWords).to.be.greaterThan(30);
    });
  });

  // funds logic --------------------------------------------------------------------------------
  describe("funds: budget, forfeit, expiry", function () {
    it("start reverts when the table cannot cover the largest prize; a stranger can top it up", async function () {
      const small = await deployEnv({ fund: 0n });
      const [, p, stranger] = small.signers;
      await expect(small.game.connect(p).start({ gasLimit: START_GAS })).to.be.revertedWithCustomError(small.game, "TableBudgetTooLow");
      await fundTable(small, stranger, MAX_PRIZE - 1n);
      await expect(small.game.connect(p).start({ gasLimit: START_GAS })).to.be.revertedWithCustomError(small.game, "TableBudgetTooLow");
      await fundTable(small, stranger, 1n);
      expect(await small.game.budget()).to.eq(MAX_PRIZE);
      await start(small, p);
      expect(await small.game.budget()).to.eq(0n);
      const q = small.signers[3];
      await expect(small.game.connect(q).start({ gasLimit: START_GAS })).to.be.revertedWithCustomError(small.game, "TableBudgetTooLow");
    });

    it("a new start forfeits the old game, releases its reserve at once and opens its board", async function () {
      const [, p] = env.signers;
      const b0 = await env.game.budget();
      const id1 = await start(env, p);
      await (await env.game.connect(p).pickAndOpen(id1, 0, [1, 2, 3])).wait();
      expect(await env.game.budget()).to.eq(b0 - MAX_PRIZE);
      const id2 = await start(env, p);
      expect(await env.game.budget()).to.eq(b0 - MAX_PRIZE); // old reserve released, new one taken
      const g1 = await env.game.getGame(id1);
      expect(g1.forfeited).to.eq(true);
      expect(g1.phase).to.eq(Phase.Settled);
      expect(await env.game.activeGame(p.address)).to.eq(id2);
      const h1 = await env.game.handlesOf(id1);
      const h2 = await env.game.handlesOf(id2);
      for (const v of h1.cases) expect(await env.acl.isAllowedForDecryption(v)).to.eq(true);
      for (const v of h2.cases) expect([...h1.cases]).to.not.include(v);
      // 11-handle audit of the forfeit
      expect((await env.game.auditHandles(id1)).length).to.eq(11);
      await audit(env, id1);
      const a = await env.game.getAudit(id1);
      expect(a.exact).to.eq(true);
      expect(a.paid).to.eq(0n);
      expect(a.paidInFull).to.eq(true);
      expect(await env.game.budget()).to.eq(b0 - MAX_PRIZE); // a forfeit's audit releases nothing twice
    });

    it("expire works only after the timeout, for anyone, and pays nothing", async function () {
      const [, p, keeper] = env.signers;
      const b0 = await env.game.budget();
      const id = await start(env, p);
      await (await env.game.connect(p).pickAndOpen(id, 2, [0, 1, 3])).wait();
      await expect(env.game.connect(keeper).expire(id)).to.be.revertedWithCustomError(env.game, "NotExpired");
      await time.increase(24 * 3600 - 10);
      await expect(env.game.connect(keeper).expire(id)).to.be.revertedWithCustomError(env.game, "NotExpired");
      await time.increase(20);
      await (await env.game.connect(keeper).expire(id)).wait();
      expect(await env.game.budget()).to.eq(b0);
      expect(await confidentialBalance(env, p)).to.eq(0n);
      await expect(env.game.connect(p).deal(id)).to.be.revertedWithCustomError(env.game, "WrongPhase");
      await expect(env.game.connect(keeper).expire(id)).to.be.revertedWithCustomError(env.game, "WrongPhase");
      expect(await env.game.activeGame(p.address)).to.eq(0n);
    });

    it("the table hash commits to the published odds", async function () {
      const coder = ethers.AbiCoder.defaultAbiCoder();
      const want = ethers.keccak256(coder.encode(["uint64[8]", "uint64[3]", "uint64[3]", "uint64"], [TABLE, [120, 110, 110], [80, 70, 70], 20]));
      expect(await env.game.tableHash()).to.eq(want);
    });
  });
});
