// The Verify drawer: the seven checks (V1-V7) behind the four chips, with their evidence. Pure: it only
// compares numbers the chain or a decryption already gave, and builds links. No banker maths here.
import { CASES, txUrl, blockUrl } from "../config";
import { fmt, KEEP_CASE, type AuditData, type ChipState } from "./logic";

export interface VerifyItem {
  label: string;
  value: string;
  /** Set when the item is a comparison: true = matches. */
  ok?: boolean;
}

export interface VerifyRow {
  id: "V1" | "V2" | "V3" | "V4" | "V5" | "V6" | "V7";
  /** Chip (1-4) this check sits behind. */
  chip: 1 | 2 | 3 | 4;
  state: ChipState;
  title: string;
  detail: string;
  items?: VerifyItem[];
  links?: { label: string; href: string }[];
}

export interface VerifyInput {
  dealt?: { block: bigint; tx: string };
  /** The player's first pick (the round-1 Opened event). */
  pick?: { block: bigint; tx: string };
  /** The Dealt event announced exactly the sealed cases and bluff bits this game holds. */
  sealedMatch?: boolean;
  readings: readonly boolean[];
  audit?: AuditData | null;
  seen: ReadonlyMap<number, bigint>;
  offers: readonly (bigint | undefined)[];
  /** The payout transaction (Settled event). */
  settled?: { tx: string; endRound: number; forfeited: boolean };
  /** The sealed value the payout was based on is the offer taken, or the kept case. */
  basisOk?: boolean;
  /** The payout as the player decrypted it. */
  paid?: bigint;
  kept: number;
}

const short = (h: string) => `${h.slice(0, 10)}…`;

function v1(i: VerifyInput): VerifyRow {
  const base = { id: "V1", chip: 1, title: "The shuffle came before your pick" } as const;
  const links = [
    ...(i.dealt ? [{ label: `sealing tx ${short(i.dealt.tx)}`, href: txUrl(i.dealt.tx) }] : []),
    ...(i.pick ? [{ label: `pick tx ${short(i.pick.tx)}`, href: txUrl(i.pick.tx) }] : []),
  ];
  if (i.sealedMatch === false)
    return {
      ...base,
      state: "bad",
      links,
      detail: "The sealed cases announced at the shuffle are not the ones this game holds.",
    };
  if (!i.dealt) return { ...base, state: "pending", detail: "Waiting for the cases to be sealed on chain." };
  const items: VerifyItem[] = [{ label: "Sealed in block", value: i.dealt.block.toString() }];
  if (!i.pick) return { ...base, state: "pending", items, links, detail: "Checked once you pick your cases." };
  items.push({ label: "You picked in block", value: i.pick.block.toString() });
  const ok = i.dealt.block < i.pick.block;
  return {
    ...base,
    state: ok ? "ok" : "bad",
    items,
    links: [...links, { label: `block ${i.dealt.block}`, href: blockUrl(i.dealt.block) }],
    detail: ok
      ? `All 8 cases and 3 bluff bits were sealed and announced ${i.pick.block - i.dealt.block} block(s) before your first pick${
          i.sealedMatch ? ", and they are the ones this game uses." : "."
        }`
      : "Your pick is not after the shuffle.",
  };
}

function v2(i: VerifyInput): VerifyRow {
  const base = { id: "V2", chip: 2, title: "Nobody could read a closed case" } as const;
  const n = i.readings.length;
  if (n === 0)
    return {
      ...base,
      state: "pending",
      detail: i.audit
        ? "Read live only while a game is in play; this browser did not watch this game being played."
        : "Read live from the contract during play.",
    };
  const yes = i.readings.filter(Boolean).length;
  return {
    ...base,
    state: yes ? "bad" : "ok",
    items: [
      { label: "Live readings during play", value: String(n) },
      { label: "Said a closed case was readable", value: String(yes), ok: yes === 0 },
    ],
    detail: yes
      ? "The contract reported that a closed case could be read during play."
      : "Each time, the contract answered that no closed case could be read, not even yours.",
  };
}

function v3(i: VerifyInput): VerifyRow {
  const base = { id: "V3", chip: 3, title: "The proof was checked on chain" } as const;
  if (!i.audit)
    return { ...base, state: "pending", detail: "Waiting for the audit transaction once the game is over." };
  return {
    ...base,
    state: "ok",
    links: i.audit.txHash ? [{ label: `audit tx ${short(i.audit.txHash)}`, href: txUrl(i.audit.txHash) }] : [],
    detail: "The contract checked the proof from Zama's decryption network; a wrong proof would have been refused.",
  };
}

function v4(i: VerifyInput): VerifyRow {
  const base = { id: "V4", chip: 3, title: "Every prize exactly once" } as const;
  if (!i.audit) return { ...base, state: "pending", detail: "The eight cases are opened for everyone after the game." };
  return {
    ...base,
    state: i.audit.exact ? "ok" : "bad",
    items: i.audit.values.slice(0, CASES).map((v, c) => ({ label: `#${c + 1}`, value: fmt(v) })),
    detail: i.audit.exact
      ? "The contract found the eight prizes of the table, each exactly once."
      : "The contract found that the cases did not hold every prize exactly once.",
  };
}

function v5(i: VerifyInput): VerifyRow {
  const base = { id: "V5", chip: 4, title: "Each case you saw matches" } as const;
  if (!i.audit) return { ...base, state: "pending", detail: "Compared with the opened board once the game is over." };
  if (i.seen.size === 0)
    return {
      ...base,
      state: "pending",
      detail: "No case was decrypted in this browser, so there is nothing to compare.",
    };
  const items = [...i.seen.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([c, v]) => ({
      label: `#${c + 1}`,
      value: `${fmt(v)} = ${fmt(i.audit!.values[c])}`,
      ok: i.audit!.values[c] === v,
    }));
  const bad = items.filter((x) => !x.ok).length;
  return {
    ...base,
    state: bad ? "bad" : "ok",
    items,
    detail: bad
      ? `${bad} case(s) you saw differ from the opened board.`
      : `All ${items.length} cases you saw (left) equal the opened board (right).`,
  };
}

function v6(i: VerifyInput): VerifyRow {
  const base = { id: "V6", chip: 4, title: "Each offer you saw matches, and pays" } as const;
  if (!i.audit) return { ...base, state: "pending", detail: "Compared with the audited offers once the game is over." };
  const items: VerifyItem[] = [];
  i.offers.forEach((o, r) => {
    if (o === undefined) return;
    items.push({
      label: `Offer ${r + 1}`,
      value: `${fmt(o)} = ${fmt(i.audit!.offers[r])}`,
      ok: i.audit!.offers[r] === o,
    });
  });
  const links = i.settled ? [{ label: `payout tx ${short(i.settled.tx)}`, href: txUrl(i.settled.tx) }] : [];
  if (i.settled && !i.settled.forfeited && i.basisOk !== undefined) {
    const chose = i.settled.endRound === KEEP_CASE ? `your case #${i.kept + 1}` : `offer ${i.settled.endRound} (DEAL)`;
    items.push({ label: "Payout based on", value: chose, ok: i.basisOk });
  }
  if (!items.length)
    return {
      ...base,
      state: "pending",
      links,
      detail: "No offer was decrypted in this browser, so there is nothing to compare.",
    };
  const bad = items.filter((x) => x.ok === false).length;
  return {
    ...base,
    state: bad ? "bad" : "ok",
    items,
    links,
    detail: bad
      ? "Something you were shown differs from what the contract audited."
      : "The offers you saw equal the audited ones, and the payout transaction used the offer or case you chose.",
  };
}

function v7(i: VerifyInput): VerifyRow {
  const base = { id: "V7", chip: 3, title: "Paid = the contract's own recount" } as const;
  if (!i.audit) return { ...base, state: "pending", detail: "Checked by the audit once the game is over." };
  const items: VerifyItem[] = [
    { label: "Paid", value: fmt(i.audit.paid) },
    { label: "Recomputed by the contract", value: fmt(i.audit.expectedPaid), ok: i.audit.paidInFull },
  ];
  const sawPaid = i.paid !== undefined;
  if (sawPaid) items.push({ label: "Your decrypted payout", value: fmt(i.paid), ok: i.paid === i.audit.paid });
  const ok = i.audit.paidInFull && (!sawPaid || i.paid === i.audit.paid);
  return {
    ...base,
    state: ok ? "ok" : "bad",
    items,
    detail: ok
      ? "The amount paid equals the payout the contract recomputed from the opened board and your choices."
      : "The amount paid differs from the contract's recomputation or from what you decrypted.",
  };
}

/** All seven checks, in chip order: V1 | V2 | V3, V4, V7 | V5, V6. */
export function verifyRows(i: VerifyInput): VerifyRow[] {
  return [v1(i), v2(i), v3(i), v4(i), v7(i), v5(i), v6(i)];
}
