// "This browser" stats: the games finished here, kept in localStorage, against the published averages.
// Pure, so it can be tested; App.tsx does the storage.

export interface BrowserResult {
  /** Game id, as a decimal string (JSON has no bigint). */
  id: string;
  /** Payout in cUSDT base units, as a decimal string; 0 for an abandoned game. */
  paid: string;
  forfeited: boolean;
  /** Unix ms when this browser recorded it. */
  at: number;
}

/** The published averages (spec 4.1, exact enumeration), in cUSDT. */
export const REFERENCES = [
  { label: "Coin flip", value: 51.66 },
  { label: "Never deal", value: 55.13 },
  { label: "Best reader", value: 66.07 },
] as const;

const KEEP = 100;

/** Adds a finished game once (by id) and keeps the newest results. */
export function addResult(list: readonly BrowserResult[], r: BrowserResult): BrowserResult[] {
  if (list.some((x) => x.id === r.id)) return [...list];
  return [...list, r].sort((a, b) => a.at - b.at).slice(-KEEP);
}

export interface BrowserStats {
  games: number;
  /** Average payout in cUSDT (abandoned games count as 0), or null with no games. */
  average: number | null;
  /** Newest last, up to five. */
  last5: { id: string; paid: number; forfeited: boolean }[];
  /** Each reference line and whether this browser's average is at or above it. */
  refs: { label: string; value: number; beaten: boolean }[];
}

export function browserStats(list: readonly BrowserResult[]): BrowserStats {
  const paid = list.map((r) => Number(BigInt(r.paid)) / 1e6);
  const average = paid.length ? paid.reduce((a, b) => a + b, 0) / paid.length : null;
  return {
    games: list.length,
    average,
    last5: list
      .slice(-5)
      .map((r, i, a) => ({ id: r.id, paid: paid[list.length - a.length + i], forfeited: r.forfeited })),
    refs: REFERENCES.map((x) => ({ ...x, beaten: average !== null && average >= x.value })),
  };
}

/** Reads the stored list, dropping anything malformed. */
export function parseResults(raw: string | null): BrowserResult[] {
  try {
    const v = JSON.parse(raw ?? "[]") as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter(
      (x): x is BrowserResult => !!x && typeof x.id === "string" && /^\d+$/.test(x.paid) && typeof x.at === "number",
    );
  } catch {
    return [];
  }
}
