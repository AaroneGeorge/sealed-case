import { describe, expect, it } from "vitest";
import { addResult, browserStats, parseResults, type BrowserResult } from "./stats";

const r = (id: number, paid: number, forfeited = false): BrowserResult => ({
  id: String(id),
  paid: String(Math.round(paid * 1e6)),
  forfeited,
  at: id * 1000,
});

describe("this browser stats", () => {
  it("is empty with no games", () => {
    const s = browserStats([]);
    expect(s.games).toBe(0);
    expect(s.average).toBeNull();
    expect(s.refs.every((x) => !x.beaten)).toBe(true);
  });

  it("averages every game, abandoned ones as 0, and compares with the three lines", () => {
    const list = [r(1, 250), r(2, 0, true), r(3, 22)];
    const s = browserStats(list);
    expect(s.games).toBe(3);
    expect(s.average).toBeCloseTo(90.6667, 3);
    expect(s.refs.map((x) => [x.value, x.beaten])).toEqual([
      [51.66, true],
      [55.13, true],
      [66.07, true],
    ]);
    expect(browserStats([r(1, 52)]).refs.map((x) => x.beaten)).toEqual([true, false, false]);
  });

  it("keeps the last five, newest last", () => {
    let list: BrowserResult[] = [];
    for (let i = 1; i <= 7; i++) list = addResult(list, r(i, i));
    const s = browserStats(list);
    expect(s.last5.map((x) => x.id)).toEqual(["3", "4", "5", "6", "7"]);
    expect(s.last5.at(-1)!.paid).toBe(7);
  });

  it("records a game only once", () => {
    const list = addResult(addResult([], r(1, 5)), { ...r(1, 5), at: 99_000 });
    expect(list).toHaveLength(1);
  });

  it("survives bad storage", () => {
    expect(parseResults(null)).toEqual([]);
    expect(parseResults("not json")).toEqual([]);
    expect(parseResults('[{"id":"1","paid":"x","at":1},{"id":"2","paid":"5","at":2,"forfeited":false}]')).toHaveLength(
      1,
    );
  });
});
