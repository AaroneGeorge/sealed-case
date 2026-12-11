import { describe, expect, it } from "vitest";
import {
  type AuditData,
  bankerHand,
  bankerRead,
  chipCheckedOnChain,
  chipSealedBefore,
  chipStayedSealed,
  chipWhatYouSaw,
  basisMatches,
  dealtMatches,
  fmt,
  roundsPlayed,
  verdictLines,
  whatIsLeft,
} from "./logic";

const U = 1_000_000n;
// Board: case i holds this prize.
const values = [50n * U, 10_000n, 250n * U, 5n * U, 100n * U, 1n * U, 25n * U, 10n * U];
const audit = (over: Partial<AuditData> = {}): AuditData => ({
  values,
  bluffs: [false, true, false],
  offers: [22n * U, 30n * U, 40n * U],
  paid: 50n * U,
  expectedPaid: 50n * U,
  exact: true,
  paidInFull: true,
  ...over,
});
// Kept case 0 (50). Round 1 opened 1,2,3; round 2 opened 4,5; round 3 opened 6.
const roundMask = [0b1110, 0b110000, 0b1000000];

describe("fmt", () => {
  it("formats base units to cents", () => {
    expect(fmt(10_000n)).toBe("0.01");
    expect(fmt(22n * U)).toBe("22.00");
    expect(fmt(28_934_999n)).toBe("28.93");
    expect(fmt(-3_500_000n)).toBe("-3.50");
    expect(fmt(8_000n)).toBe("0.008"); // 0.01 after the 20 % Lie Detector fee
    expect(fmt(2_573_333n)).toBe("2.57");
  });
});

describe("banker read", () => {
  it("is ABOVE for an offer over the average of what is left and BELOW under it", () => {
    const { sum, n } = whatIsLeft([10_000n, 250n * U, 5n * U]);
    // avg = (441.01 - 255.01) / 5 = 37.2
    expect(bankerRead(44_640_000n, sum, n)).toBe("ABOVE"); // 120 %
    expect(bankerRead(29_760_000n, sum, n)).toBe("BELOW"); // 80 %
  });
});

describe("chips", () => {
  it("chip 1 needs both blocks and the shuffle first", () => {
    expect(chipSealedBefore().state).toBe("pending");
    expect(chipSealedBefore(100n).state).toBe("pending");
    expect(chipSealedBefore(100n).detail).toContain("block 100");
    expect(chipSealedBefore(100n, 101n).state).toBe("ok");
    expect(chipSealedBefore(100n, 100n).state).toBe("bad");
  });

  it("chip 2 is red on any true reading", () => {
    expect(chipStayedSealed([]).state).toBe("pending");
    expect(chipStayedSealed([false, false]).state).toBe("ok");
    expect(chipStayedSealed([false, true]).state).toBe("bad");
  });

  it("chip 3 needs the audit with exact and paid in full", () => {
    expect(chipCheckedOnChain(null).state).toBe("pending");
    expect(chipCheckedOnChain(audit()).state).toBe("ok");
    expect(chipCheckedOnChain(audit({ exact: false })).state).toBe("bad");
    expect(chipCheckedOnChain(audit({ paidInFull: false })).state).toBe("bad");
  });

  it("chip 4 compares what the player saw with the audit", () => {
    const seen = new Map<number, bigint>([
      [1, 10_000n],
      [2, 250n * U],
    ]);
    expect(chipWhatYouSaw(seen, [22n * U], null).state).toBe("pending");
    expect(chipWhatYouSaw(new Map(), [], audit()).state).toBe("pending");
    expect(chipWhatYouSaw(seen, [22n * U, undefined], audit()).state).toBe("ok");
    const bad = chipWhatYouSaw(seen, [21n * U], audit());
    expect(bad.state).toBe("bad");
    expect(bad.detail).toContain("offer 1");
    expect(chipWhatYouSaw(new Map([[3, 6n * U]]), [], audit()).detail).toContain("case 4");
  });
});

describe("verdict lines", () => {
  it("compares every refused offer with the end result when the player opens their case", () => {
    expect(roundsPlayed(roundMask)).toBe(3);
    expect(verdictLines(audit(), 0, 4, roundMask)).toEqual([
      "Offer 1 was 22.00. You said no and ended with 50.00: +28.00",
      "Offer 2 was 30.00. You said no and ended with 50.00: +20.00",
      "Offer 3 was 40.00. You said no and ended with 50.00: +10.00",
    ]);
  });

  it("stops at the taken offer and compares it with the player's own case", () => {
    const lines = verdictLines(audit({ offers: [22n * U, 60n * U, 0n] }), 0, 2, [0b1110, 0b110000, 0]);
    expect(lines).toEqual([
      "Offer 1 was 22.00. You said no and ended with 60.00: +38.00",
      "Offer 2 was 60.00. You took it; your case held 50.00: +10.00",
    ]);
  });

  it("shows a loss with a minus sign", () => {
    const lines = verdictLines(audit({ offers: [80n * U, 0n, 0n] }), 0, 4, [0b1110, 0, 0]);
    expect(lines[0]).toBe("Offer 1 was 80.00. You said no and ended with 50.00: -30.00");
  });
});

describe("banker hand", () => {
  it("lists the call, bluff and percentage per round", () => {
    const rows = bankerHand(audit({ offers: [44_640_000n, 30n * U, 40n * U] }), roundMask);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ round: 1, call: "ABOVE", bluff: false, pct: 120 });
    expect(rows[1].bluff).toBe(true);
  });
});

describe("on-chain cross-checks", () => {
  const h = { cases: ["0xA1", "0xa2"], bluffs: ["0xb1"], offers: ["0xc1", "0xc2", "0xc3"] };
  it("chip 1 goes red when the announced sealed values differ", () => {
    expect(dealtMatches({ cases: ["0xa1", "0xA2"], bluffs: ["0xB1"] }, h)).toBe(true);
    expect(dealtMatches({ cases: ["0xa1", "0xff"], bluffs: ["0xb1"] }, h)).toBe(false);
    expect(dealtMatches(undefined, h)).toBeUndefined();
    expect(chipSealedBefore(100n, 101n, false).state).toBe("bad");
    expect(chipSealedBefore(100n, 101n, true).state).toBe("ok");
  });
  it("chip 4 checks the payout was based on the offer taken or the kept case", () => {
    expect(basisMatches("0xC2", 2, 0, h)).toBe(true);
    expect(basisMatches("0xc1", 2, 0, h)).toBe(false);
    expect(basisMatches("0xa2", 4, 1, h)).toBe(true);
    expect(basisMatches("0xa2", 0, 1, h)).toBeUndefined();
    const seen = new Map<number, bigint>([[1, 10_000n]]);
    expect(chipWhatYouSaw(seen, [], audit(), false).state).toBe("bad");
    expect(chipWhatYouSaw(seen, [], audit(), true).state).toBe("ok");
  });
});
