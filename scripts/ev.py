# Exact enumeration behind every number in the README (average payouts, decision frequencies).
# Model: kept case uniform over 8; opened cases uniform among the others; bluff 1/4 per round,
# independent; a risk-neutral player who knows the rules. Python 3, no dependencies.
from itertools import combinations
from math import comb
T = [10_000, 1_000_000, 5_000_000, 10_000_000, 25_000_000, 50_000_000, 100_000_000, 250_000_000]
SIZES = [5, 3, 2]
HI, LO = [120, 110, 110], [80, 70, 70]

def high(v, S): return v * len(S) > sum(S)
def offer(S, r, gen): return (sum(S) * (HI[r] if gen else LO[r])) // (len(S) * 100)

def run(policy="best", detector=False, fee=1.0, swap=False):
    # returns (average payout, [deal1, deal2, deal3, keep, swap, det1, det2, det3] in %)
    K = 8
    add = lambda a, b: [x + y for x, y in zip(a, b)]
    z = lambda: [0.0] * K
    def cont(S, w, r, pk, f):
        n2 = SIZES[r + 1]; c = comb(len(S) - 1, n2 - 1); tot, st = 0.0, z()
        for S2 in combinations(S, n2):
            w2 = {v: w[v] / c for v in S2 if w.get(v, 0) > 0}
            if w2:
                a, b = node(S2, w2, r + 1, pk, f); tot += a; st = add(st, b)
        return tot, st
    def options(S, w, r, gen, pk, f):
        W = sum(w.values()); s = z(); s[r] = W
        opts = [("deal", offer(S, r, gen) * W * f, s)]
        if r < 2:
            a, b = cont(S, w, r, pk, f); opts.append(("no", a, b))
        else:
            s = z(); s[3] = W; opts.append(("keep", sum(w[v] * v for v in w) * f, s))
            if swap:
                s = z(); s[4] = W; opts.append(("swap", sum(w[v] * (sum(S) - v) for v in w) * f, s))
        return opts
    def pick(opts):
        if policy == "best":
            b = max(opts, key=lambda t: t[1]); return b[1], b[2]
        if policy == "coin":
            m = len(opts); s = z()
            for o in opts: s = add(s, [x / m for x in o[2]])
            return sum(o[1] for o in opts) / m, s
        o = opts[0] if policy == "first" else [o for o in opts if o[0] in ("no", "keep")][0]
        return o[1], o[2]
    def node(S, w, r, pk, f):
        tot, st = 0.0, z()
        for gen in (True, False):                       # the call the player sees
            ws = {v: w[v] * (0.75 if high(v, S) == gen else 0.25) for v in w}
            best = pick(options(S, ws, r, gen, pk, f))
            if detector and pk and policy == "best":    # pay the fee, learn `high` exactly
                pv, ps = 0.0, z(); ps[5 + r] = sum(ws.values())
                for h in (True, False):
                    wh = {v: w[v] * (0.75 if h == gen else 0.25) for v in w if high(v, S) == h}
                    if wh:
                        a, b = pick(options(S, wh, r, gen, False, fee)); pv += a; ps = add(ps, b)
                if pv > best[0]: best = (pv, ps)
            tot += best[0]; st = add(st, best[1])
        return tot, st
    tot, st = 0.0, z()
    for S1 in combinations(T, 5):
        a, b = node(S1, {v: 1 / 8 / 35 for v in S1}, 0, True, 1.0); tot += a; st = add(st, b)
    return round(tot / 1e6, 2), [round(100 * x, 1) for x in st]

print(run("never"))                        # 55.13
print(run("coin"))                         # 51.66
print(run("first"))                        # 53.25
print(run("best"))                         # 64.03  [21.7, 13.4, 24.3, 40.6, ...]
print(run("best", detector=True, fee=0.80))  # 66.07  [21.4, 12.4, 19.8, 46.4, 0, 26.4, 9.7, 11.8]
print(run("best", swap=True))              # 83.11  [0, 0, 5.0, 50.0, 45.0, ...]
