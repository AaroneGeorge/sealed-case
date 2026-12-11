import { describe, expect, it } from "vitest";
import type { AuditData } from "./logic";
import { verifyRows, type VerifyInput, type VerifyRow } from "./verify";

const U = 1_000_000n;
const values = [50n * U, 10_000n, 250n * U, 5n * U, 100n * U, 1n * U, 25n * U, 10n * U];
const audit = (over: Partial<AuditData> = {}): AuditData => ({
  values,
  bluffs: [false, true, false],
  offers: [22n * U, 30n * U, 40n * U],
  paid: 50n * U,
  expectedPaid: 50n * U,
  exact: true,
  paidInFull: true,
  txHash: "0xaudit000000000000",
  ...over,
});
const full = (over: Partial<VerifyInput> = {}): VerifyInput => ({
  dealt: { block: 100n, tx: "0xdealt0000000000" },
  pick: { block: 101n, tx: "0xpick00000000000" },
  sealedMatch: true,
  readings: [false, false, false],
  audit: audit(),
  seen: new Map([
    [1, 10_000n],
    [2, 250n * U],
    [3, 5n * U],
  ]),
  offers: [22n * U, 30n * U, 40n * U],
  settled: { tx: "0xsettle000000000", endRound: 4, forfeited: false },
  basisOk: true,
  paid: 50n * U,
  kept: 0,
  ...over,
});
const row = (rows: VerifyRow[], id: VerifyRow["id"]) => rows.find((r) => r.id === id)!;
const states = (rows: VerifyRow[]) => Object.fromEntries(rows.map((r) => [r.id, r.state]));

describe("verify drawer", () => {
  it("lists V1-V7 grouped by chip", () => {
    const rows = verifyRows(full());
    expect(rows.map((r) => r.id)).toEqual(["V1", "V2", "V3", "V4", "V7", "V5", "V6"]);
    expect(rows.map((r) => r.chip)).toEqual([1, 2, 3, 3, 3, 4, 4]);
  });

  it("is all green for an honest finished game, with its evidence", () => {
    const rows = verifyRows(full());
    expect(Object.values(states(rows)).every((s) => s === "ok")).toBe(true);
    expect(row(rows, "V1").links!.map((l) => l.href)).toContain("https://sepolia.etherscan.io/tx/0xdealt0000000000");
    expect(row(rows, "V3").links![0].href).toContain("0xaudit");
    expect(row(rows, "V3").detail).toContain("a wrong proof would have been refused");
    expect(row(rows, "V4").items!.map((x) => x.value)).toEqual(
      values.map((v) => (v === 10_000n ? "0.01" : `${v / U}.00`)),
    );
    expect(row(rows, "V5").items).toHaveLength(3);
    expect(row(rows, "V6").items!.at(-1)).toMatchObject({ label: "Payout based on", value: "your case #1", ok: true });
  });

  it("is pending before the game ends and before anything happens", () => {
    const empty = verifyRows({ readings: [], seen: new Map(), offers: [], kept: 0 });
    expect(Object.values(states(empty)).every((s) => s === "pending")).toBe(true);
    const mid = verifyRows(full({ audit: null, settled: undefined, paid: undefined }));
    expect(states(mid)).toMatchObject({
      V1: "ok",
      V2: "ok",
      V3: "pending",
      V4: "pending",
      V5: "pending",
      V6: "pending",
    });
  });

  it("goes red on each kind of mismatch", () => {
    expect(row(verifyRows(full({ pick: { block: 100n, tx: "0x1" } })), "V1").state).toBe("bad");
    expect(row(verifyRows(full({ sealedMatch: false })), "V1").state).toBe("bad");
    expect(row(verifyRows(full({ readings: [false, true] })), "V2").state).toBe("bad");
    expect(row(verifyRows(full({ audit: audit({ exact: false }) })), "V4").state).toBe("bad");
    expect(row(verifyRows(full({ audit: audit({ paidInFull: false }) })), "V7").state).toBe("bad");
    expect(row(verifyRows(full({ paid: 49n * U })), "V7").state).toBe("bad");
    expect(row(verifyRows(full({ seen: new Map([[2, 100n * U]]) })), "V5").state).toBe("bad");
    expect(row(verifyRows(full({ offers: [21n * U] })), "V6").state).toBe("bad");
    expect(row(verifyRows(full({ basisOk: false })), "V6").state).toBe("bad");
  });

  it("names a taken offer as the payout basis", () => {
    const r = row(verifyRows(full({ settled: { tx: "0x2", endRound: 2, forfeited: false } })), "V6");
    expect(r.items!.at(-1)!.value).toBe("offer 2 (DEAL)");
  });

  it("never uses the words players should not see", () => {
    const text = JSON.stringify(
      [verifyRows(full()), verifyRows({ readings: [], seen: new Map(), offers: [], kept: 0 })],
      (_k, v) => (typeof v === "bigint" ? v.toString() : v),
    );
    expect(text).not.toMatch(/\bKMS\b|handle|\bACL\b|ciphertext|signed values/i);
  });
});
