// Pure game-side helpers. The browser never recomputes the banker's offer: the contract does that in
// publishAudit. These functions only compare numbers the chain (or a decryption) already gave us.
import { CASES, PRIZES, TOTAL } from "../config";

export type ChipState = "pending" | "ok" | "bad";
export interface Chip {
  state: ChipState;
  title: string;
  /** One plain sentence: what was checked and what it showed. */
  detail: string;
}

/** What the Audited event says, as numbers. */
export interface AuditData {
  values: readonly bigint[]; // 8
  bluffs: readonly boolean[]; // 3
  offers: readonly bigint[]; // 3, 0 for rounds not played
  paid: bigint;
  expectedPaid: bigint;
  exact: boolean;
  paidInFull: boolean;
  txHash?: string;
  block?: bigint;
}

export const KEEP_CASE = 4;

/**
 * cUSDT base units (6 decimals) to "22.00" (rounded to cents). Amounts under 1 that are not whole cents keep
 * their exact digits ("0.008"), so a small payout after the Lie Detector fee is not shown rounded up.
 */
export function fmt(x: bigint | undefined | null): string {
  if (x === undefined || x === null) return "?";
  const neg = x < 0n;
  const a = neg ? -x : x;
  let s: string;
  if (a < 1_000_000n && a % 10_000n !== 0n) {
    s = `0.${String(a).padStart(6, "0").replace(/0+$/, "")}`;
  } else {
    const cents = (a + 5_000n) / 10_000n; // round half up to cents
    s = `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
  }
  return neg ? `-${s}` : s;
}

/** "+28.00" / "-3.50" / "+0.00". */
export function signed(x: bigint): string {
  return x < 0n ? `-${fmt(-x)}` : `+${fmt(x)}`;
}

/** Sum and count of the cases still closed (the player's own case included), given the values opened so far. */
export function whatIsLeft(openedValues: readonly bigint[]): { sum: bigint; n: number } {
  const opened = openedValues.reduce((a, b) => a + b, 0n);
  return { sum: TOTAL - opened, n: CASES - openedValues.length };
}

/** Average of what is left, in base units, as a float for display. */
export function averageLeft(openedValues: readonly bigint[]): number {
  const { sum, n } = whatIsLeft(openedValues);
  return n > 0 ? Number(sum) / n : 0;
}

export type Read = "ABOVE" | "BELOW";

/**
 * The banker's read, from the offer alone: high offers are at least 110 % of the average of what is left and
 * low ones at most 80 %, so "offer above the average" is the same as "he called your case above average".
 */
export function bankerRead(offer: bigint, sumLeft: bigint, nLeft: number): Read {
  return offer * BigInt(nLeft) > sumLeft ? "ABOVE" : "BELOW";
}

/** Indices of the cases set in an 8-bit mask. */
export function maskToCases(mask: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < CASES; i++) if (mask & (1 << i)) out.push(i);
  return out;
}

/** Number of offers the banker made in this game (rounds with cases opened). */
export function roundsPlayed(roundMask: readonly number[]): number {
  let r = 0;
  while (r < roundMask.length && roundMask[r] !== 0) r++;
  return r;
}

// ------------------------------------------------------------------ the four chips

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x.toLowerCase() === b[i].toLowerCase());

/** True when the sealed values announced in the Dealt event are the ones the game still holds. */
export function dealtMatches(
  dealt: { cases: readonly string[]; bluffs: readonly string[] } | undefined,
  handles: { cases: readonly string[]; bluffs: readonly string[] } | undefined,
): boolean | undefined {
  if (!dealt || !handles) return undefined;
  return same(dealt.cases, handles.cases) && same(dealt.bluffs, handles.bluffs);
}

/** The sealed value the payout was based on (from the Settled event) is the offer taken, or the kept case. */
export function basisMatches(
  basis: string | undefined,
  endRound: number,
  kept: number,
  handles: { cases: readonly string[]; offers: readonly string[] } | undefined,
): boolean | undefined {
  if (!basis || !handles || endRound === 0) return undefined;
  const want = endRound === KEEP_CASE ? handles.cases[kept] : handles.offers[endRound - 1];
  return want !== undefined && basis.toLowerCase() === want.toLowerCase();
}

/** Chip 1: the Dealt event (the shuffle) is in an earlier block than the player's first pick, and it announced
 * exactly the sealed cases and bluff bits this game uses. */
export function chipSealedBefore(dealtBlock?: bigint, pickBlock?: bigint, sealedMatch?: boolean): Chip {
  const title = "Sealed before you chose";
  if (sealedMatch === false)
    return {
      state: "bad",
      title,
      detail: "The sealed cases announced at the shuffle differ from the ones in this game.",
    };
  if (dealtBlock === undefined)
    return { state: "pending", title, detail: "Waiting for the cases to be sealed on chain." };
  if (pickBlock === undefined)
    return { state: "pending", title, detail: `Sealed in block ${dealtBlock}. Checked once you pick your cases.` };
  return dealtBlock < pickBlock
    ? {
        state: "ok",
        title,
        detail: `Sealed in block ${dealtBlock}, you picked in block ${pickBlock}: the shuffle came first.`,
      }
    : { state: "bad", title, detail: `Sealed in block ${dealtBlock}, but your pick is in block ${pickBlock}.` };
}

/** Chip 2: every live reading of keptReadable() during play said "no one can open a closed case, not even you". */
export function chipStayedSealed(readings: readonly boolean[]): Chip {
  const title = "Your case stayed sealed";
  if (readings.length === 0) return { state: "pending", title, detail: "Read live from the contract during play." };
  if (readings.some(Boolean))
    return { state: "bad", title, detail: "The contract reported that a closed case could be read during play." };
  const n = readings.length;
  return {
    state: "ok",
    title,
    detail: `Asked the contract ${n} time${n === 1 ? "" : "s"} during play: no closed case could be read, not even yours.`,
  };
}

/** Chip 3: the Audited event exists, the board is every prize exactly once, and the payout was in full. */
export function chipCheckedOnChain(audit: AuditData | null | undefined): Chip {
  const title = "Checked on chain";
  if (!audit)
    return {
      state: "pending",
      title,
      detail: "Waiting for the proof from Zama's decryption network to be checked on chain.",
    };
  if (!audit.exact)
    return {
      state: "bad",
      title,
      detail: "The audit found that the eight cases did not hold every prize exactly once.",
    };
  if (!audit.paidInFull)
    return {
      state: "bad",
      title,
      detail: "The audit found that the payout differs from the contract's own recomputation.",
    };
  return {
    state: "ok",
    title,
    detail: "The contract checked Zama's proof, found every prize exactly once and the payout paid in full.",
  };
}

/** Chip 4: what the player decrypted during play equals what the audit opened. */
export function chipWhatYouSaw(
  seenValues: ReadonlyMap<number, bigint>,
  seenOffers: readonly (bigint | undefined)[],
  audit: AuditData | null | undefined,
  basisOk?: boolean,
): Chip {
  const title = "What you saw is what was sealed";
  if (!audit) return { state: "pending", title, detail: "Compared with the audited board once the game is over." };
  let compared = 0;
  const wrong: string[] = [];
  if (basisOk === false) wrong.push("the payout's source (not the offer or case you chose)");
  for (const [i, v] of seenValues) {
    compared++;
    if (audit.values[i] !== v) wrong.push(`case ${i + 1}`);
  }
  seenOffers.forEach((o, r) => {
    if (o === undefined) return;
    compared++;
    if (audit.offers[r] !== o) wrong.push(`offer ${r + 1}`);
  });
  if (wrong.length) return { state: "bad", title, detail: `Mismatch on ${wrong.join(", ")}.` };
  if (compared === 0)
    return {
      state: "pending",
      title,
      detail: "Nothing was decrypted in this browser, so there is nothing to compare.",
    };
  return {
    state: "ok",
    title,
    detail: `All ${compared} numbers you saw during play (cases and offers) match the audited ones.`,
  };
}

// ------------------------------------------------------------------ result screen

export interface HandRow {
  round: number;
  offer: bigint;
  /** Average of the cases still closed when the offer was made, in base units. */
  average: number;
  /** Offer as a whole percentage of that average. */
  pct: number;
  call: Read;
  bluff: boolean;
}

/** The banker's hand per round, from the audited numbers and the public round masks. */
export function bankerHand(audit: AuditData, roundMask: readonly number[]): HandRow[] {
  const rows: HandRow[] = [];
  const opened: bigint[] = [];
  const n = roundsPlayed(roundMask);
  for (let r = 0; r < n; r++) {
    for (const c of maskToCases(roundMask[r])) opened.push(audit.values[c]);
    const left = whatIsLeft(opened);
    const avg = Number(left.sum) / left.n;
    const offer = audit.offers[r];
    rows.push({
      round: r + 1,
      offer,
      average: avg,
      pct: Math.round((Number(offer) / avg) * 100),
      call: bankerRead(offer, left.sum, left.n),
      bluff: audit.bluffs[r],
    });
  }
  return rows;
}

/** What the player ended with before any Lie Detector fee: the offer taken, or their own case. */
export function basisOf(audit: AuditData, kept: number, endRound: number): bigint {
  return endRound === KEEP_CASE ? audit.values[kept] : audit.offers[endRound - 1];
}

/**
 * One line per offer. A refused offer is compared with what the player ended with; the taken offer with what their
 * own case held. Both sides are before the Lie Detector fee, which applies to any outcome alike.
 */
export function verdictLines(audit: AuditData, kept: number, endRound: number, roundMask: readonly number[]): string[] {
  const n = roundsPlayed(roundMask);
  const basis = basisOf(audit, kept, endRound);
  const own = audit.values[kept];
  const lines: string[] = [];
  for (let r = 0; r < n; r++) {
    const offer = audit.offers[r];
    if (endRound === r + 1) {
      lines.push(`Offer ${r + 1} was ${fmt(offer)}. You took it; your case held ${fmt(own)}: ${signed(offer - own)}`);
      break;
    }
    lines.push(`Offer ${r + 1} was ${fmt(offer)}. You said no and ended with ${fmt(basis)}: ${signed(basis - offer)}`);
  }
  return lines;
}

/** Prize indices (into PRIZES) already seen, for striking them on the board. */
export function struckPrizes(values: Iterable<bigint>): Set<number> {
  const s = new Set<number>();
  for (const v of values) {
    const i = PRIZES.indexOf(v);
    if (i >= 0) s.add(i);
  }
  return s;
}
