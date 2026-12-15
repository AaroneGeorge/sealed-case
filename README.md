# Sealed Case

**Eight sealed cases and a banker who has already looked inside yours. His offer is a tell, one time in four he
bluffs, and nobody, not us and not the chain, can see what he saw.**

Deal or No Deal on Sepolia, built on Zama's FHEVM: the banker computes his offer from your still-encrypted case.
Free to play; prizes are paid in confidential cUSDT (Zama's official Sepolia cUSDTMock).

- Play: **https://sealed-case.pages.dev** (no wallet needed: **Instant mode** in the top bar; or connect MetaMask on Sepolia from **Profile**)
- Contract: [`0x7A771820C3916F0945Be26847f69ed48e7EdB56A`](https://sepolia.etherscan.io/address/0x7A771820C3916F0945Be26847f69ed48e7EdB56A) on Sepolia, source verified on [Sourcify](https://repo.sourcify.dev/11155111/0x7A771820C3916F0945Be26847f69ed48e7EdB56A) (full match)
- Zama Developer Program, Season 5: Confidential Gaming

> This project is not audited, endorsed or operated by Zama. Use at your own risk.

![Result screen: every case open, the banker's hand per round, your calls](web/screenshots/result.png)

## Rules in one minute

Prize table (public, fixed): **0.01, 1, 5, 10, 25, 50, 100, 250** cUSDT. Sum 441.01, average 55.13.

1. Press **Play**. Eight cases are sealed on chain in one transaction. Nobody knows which prize is in which case.
2. **Keep one case** (it stays shut) and **open 3 others**. Their values flip open for your eyes only.
3. **The banker calls.** He has looked inside your case, under encryption. You see his offer and one line:
   *"Banker's read: your case is ABOVE (or BELOW) the average of what is left."* A high offer means he thinks your
   case is above average. **One call in four is a bluff.**
4. **Lie Detector, once per game:** learn, for your eyes only, whether this call is a bluff. It costs **20 % of
   whatever you win in this game**.
5. **Deal** (take the offer, game over) or **No deal** (open 2 more, new offer; then 1 more, last offer).
6. At the last call: **Deal**, or **open my case** and take what is in it.
7. The payout arrives in confidential cUSDT in the same transaction. Then every case opens for everyone, the banker's
   calls are shown round by round, and the contract's audit (checked on chain) is written in the same screen.

### Why your choices matter (exact enumeration, `scripts/ev.py`)

| Player | Average payout | vs the table average |
|---|---|---|
| Coin-flip at every offer | **51.66** | 93.7 % |
| Always takes the first offer | 53.25 | 96.6 % |
| Never deals | 55.13 | 100 % |
| Best play, no Lie Detector | 64.03 | 116.2 % |
| **Best play with the Lie Detector** | **66.07** | **119.9 %** |

**Decisions are worth 14.4 cUSDT a game** (+27.9 % over a coin-flipper). Under best play the player deals after
offer 1 / 2 / 3 in 21.4 % / 12.4 % / 19.8 % of games and opens their own case in 46.4 %; the Lie Detector is used in
47.9 % of games (26.4 % at offer 1, 9.7 % at offer 2, 11.8 % at offer 3), so *whether* and *when* to use it are real
choices. The averages are for games played to the end. Run `python3 scripts/ev.py` to reproduce every number.

## For judges: 3 steps

1. Open https://sealed-case.pages.dev and press **Instant mode** in the top bar: the Profile page makes a throwaway
   key in your browser (with a "Download key file" button) and our gas drip sends it a few cents' worth of free
   Sepolia ETH, so there are no popups. Or, on the same Profile page, connect MetaMask on **Sepolia** (a full game
   costs about 0.0000002 Sepolia ETH; faucet links are there too). Profile also shows the table's live status.
2. Press **Play**, keep a case, open three, and answer the banker (try the Lie Detector once).
3. At the end every case opens for everyone, with the banker's hand round by round and your calls. The audit
   transaction (`publishAudit`, linked on the result screen) is the on-chain check described under "The checks".

No token setup: there is no stake. Prizes come from the table's own confidential cUSDT budget.

## Architecture

```
contracts/
  SealedCase.sol       game state machine; all encrypted state and access rules; audit
  EncryptedBanker.sol  the offer and fee formulas on encrypted values (FHE.gt, xor, select, mul, div)
  BankerMath.sol       the same formulas and constants in clear numbers; the single definition of the rules
  TableTreasury.sol    the money: holds confidential cUSDT, keeps the budget, reserves 250 per live game, pays
scripts/
  deploy.ts            deploy + fund (mint USDTMock, wrap into cUSDTMock inside fund())
  play-sepolia.ts      a full game on Sepolia with real decryptions and the audit; asserts the start() gas bound
  smoke-sepolia.ts     the hour-1 measurements (docs/SMOKE.md)
  sweep-sepolia.ts     audit every settled game nobody audited yet (SWEEP_FORFEIT=1 first makes one abandoned game)
  verify-sourcify.mjs  source verification through Sourcify's v2 API
  ev.py                exact enumeration of the strategy values above
web/                   Vite + React frontend (static build): src/game (flow, resume, chip logic), src/chain (wallet, contract, Zama SDK)
drip/                  gas drip for instant play (Node, no dependencies beyond ethers; rate limited; key from the environment)
test/                  Hardhat tests in FHEVM mock mode
```

**Module boundaries.** `BankerMath` is pure and is the single definition of the formula: `EncryptedBanker` evaluates
the same constants and the same floor rounding on encrypted values during play, and `publishAudit` re-runs
`BankerMath` on the decrypted board. `TableTreasury` is the only code that touches money; `SealedCase` trusts the
token for one thing only, moving the encrypted amount it is handed. With `cUSDT = address(0)` the same contract runs a
points-only table (same game, same audit, no transfer).

### The banker, exactly

```
n      = cases still unopened, the kept one included (5, 3, 2)        public
high   = kept * n > sum                 "your case beats the average of what is left"
signal = high XOR bluff[round]          bluff[round] is true with probability exactly 1/4
offer  = (signal ? sum * HI[round] : sum * LO[round]) / (n * 100)      floor;  HI = 120/110/110 %, LO = 80/70/70 %
payout = Lie Detector used ? x * 80 / 100 : x                          x = the offer taken, or the kept case
```

Both divisors are plaintext (FHE division needs a clear divisor). The largest intermediate, 441.01e6 x 120, is far
below 2^64. `tableHash()` = `keccak256(abi.encode(TABLE, HI_PCT, LO_PCT, LIE_FEE_PCT))` =
`0x8eeadc41c83bd4bbe5094cc801e7641552b29c11023997aaec99cdeec3d4606c`. No setter, no owner, no proxy.

## Confidentiality

### What is encrypted

| # | Encrypted state | Type | Created | Hidden from | Revealed |
|---|---|---|---|---|---|
| E1 | Prize in each of the 8 cases (a random permutation of the table) | 8 x `euint64` | `start()` | everyone, including the player, the deployer and the block producer | opened cases: to the player only, when opened. All 8: publicly, at settle |
| E2 | Three bluff bits, one per offer, each true with probability 1/4 | 3 x `ebool` | `start()` | everyone | one of them to the player only, if they pay for the Lie Detector. All 3: publicly, at settle |
| E3 | Running sum of the unopened cases | `euint64` | each open tx | granted to no one | never |
| E4 | The banker's offer, computed from E1 (the kept case), E2 and E3 | `euint64` | each open tx | everyone but the player | to the player at once; recomputed in clear by the audit |
| E5 | Amount actually paid (the token's returned `transferred` value) | `euint64` | settle tx | everyone but the player | publicly, at settle |

### Who can decrypt what, and when

| Handle | `allowThis` | `allow(player)` | `makePubliclyDecryptable` | `allowTransient(token)` |
|---|---|---|---|---|
| Case values, unopened (incl. the kept case) | at `start()` | **never before settle** | at settle | only the kept case, only inside `keepCase()` |
| Case value, opened in round r | already | in that open tx | at settle | never |
| Bluff bit of round r | at `start()` | **only inside `lieDetector()`, once per game, current round only** | at settle | never |
| Running sum | each open tx | never | never | never |
| Offer r | open tx | open tx | not needed (recomputed by the audit) | only inside `deal()` |
| Paid amount | settle tx | settle tx | settle tx | n/a |

Events carry only the game id, the player, public case indices, round numbers, the public "Lie Detector used in round
r" flag and `bytes32` handles. A test scans every log of a full game and finds no prize, offer or payout in clear.

### Why the game breaks if this state were public

1. **Case contents public:** keep the 250 case, open it. No game.
2. **Kept case readable by the player** (one access-rule mistake is enough): the same collapse. Hence the rule "never
   `allow(player)` on an unopened case", a test, and a live chip in the app.
3. **Bluff bits public:** every call would state with certainty whether your case is above the average. The banker
   becomes an answer sheet and nobody would pay 20 % for the Lie Detector. The price of the detector is the market
   value of one encrypted bit.
4. **Why FHE and not commit-reveal or a VRF:** the offer is a computation on the hidden case (`kept x n > sum`, XOR a
   hidden bit, select a percentage, multiply, divide). A commit-reveal dealer would have to know the contents to
   compute it; a VRF fixes randomness but cannot compute on values nobody may see. Here the contract computes the
   offer while no party, the operator included, knows any input.

### How much each call leaks, by design (exact enumeration)

Each call leaks one noisy bit about your case (right with probability 3/4). A player who never deals and guesses the
value in their case is right:

| After | Blind guess | Best guess from the banker's calls |
|---|---|---|
| Offer 1 (5 cases left) | 20.0 % | 30.0 % |
| Offer 2 (3 left) | 33.3 % | 52.3 % |
| Offer 3 (2 left) | 50.0 % | 79.3 % |

The Lie Detector turns one of those noisy bits into an exact one, once, for 20 % of the winnings. A new game is a new
permutation and new bluff bits with new handles, so nothing carries over.

## Randomness and fairness

All chance is drawn in `start()`, in one transaction, before the player picks a case: 8 shuffle keys and 3 bluff bits
(`FHE.randEuint8(4) == 0`; 4 is a power of two, so there is no modulo bias).

**The shuffle is uniform and always exact.** Each prize gets a random 32-bit key in its high half
(`(randEuint64 << 32) | prize`); a fixed 19-comparator Batcher odd-even merge network (depth 6) sorts the 8 packed
values; each case keeps the low 32 bits. (1) Compare-and-swap only moves values, so the result is always a permutation
of the table. (2) The keys are independent and uniform, and sorting by independent uniform keys makes each of the 8!
orders equally likely. (3) The only bias is a key tie (about 6.5e-9 per game), broken by prize order. The network is
checked by the 0-1 principle on all 256 binary inputs, and 200 mock deals all decrypt to exactly the table.

**Seed.** How Zama seeds its on-chain PRNG is not described on its random-number page, so we say "encrypted on-chain
randomness from Zama's FHEVM, drawn in a transaction before your pick", never "provably random". What a player can
check is the timing (chip 1), the exactness of each game (chip 3), and, across games, every audited board.

**Abandoning a game** is free in tokens (there is no stake), so it is made visible instead: a forfeited game (a new
`start()`, or `expire()` by anyone after 24 h without a move) has its whole board opened to the public at once, pays
nothing and releases its reserved budget at once.

### The checks

The contract does the maths: `publishAudit` checks Zama's decryption proof on chain, recomputes the offers and the
expected payout with `BankerMath` and emits everything in `Audited`. The browser only compares numbers. (The app
used to show these four checks as a row of chips; the row was removed to keep the screen clear, and the checks
remain in `src/game/logic.ts` and `src/game/verify.ts` with their tests.)

| # | Check | What is checked | Source |
|---|---|---|---|
| 1 | Sealed before you chose | the `Dealt` block is earlier than your pick transaction, and the 8 case handles and 3 bluff handles it announced are exactly the ones the game holds (`handlesOf`) | events + view |
| 2 | Your case stayed sealed | `keptReadable(id)` is false for you, read live during play (it uses `FHE.isAllowed` on every unopened case) | view |
| 3 | Checked on chain | `publishAudit` succeeded: `FHE.checkSignatures` verified the decryption proof of Zama's key network (it reverts on a bad proof); `Audited.exact` (every prize used once) and `Audited.paidInFull` (paid = recomputed payout) | `Audited` event |
| 4 | What you saw is what was sealed | values you decrypted during play equal the audited values; the offers you were shown equal `Audited.offers`; the value the payout was based on (`Settled.basis`) is the handle of the offer you took, or of your own case | your browser vs `Audited` and `Settled` |

`publishAudit` is permissionless and reverts only on a bad proof or a second call. A logic mismatch does not revert:
it is recorded as `exact = false` or `paidInFull = false`, so a broken game cannot hide by failing its own audit.
Audit handle order is fixed: `value0..value7, bluff0..bluff2, paid` (11 handles for a forfeit, no paid).

## Money: the table budget

- `fund(amount)` (anyone) pulls USDTMock and wraps it into cUSDTMock inside the call, so `budget` is exact. The table
  was funded with 1,000,000 cUSDT.
- `start()` reserves 250 (the largest prize). A forfeit or expiry releases it at once; a paid game releases
  `250 - paid` when its audit lands. The app sends the audit itself after every game, and anyone else may.
- ERC-7984 moves 0 instead of reverting on a short balance, so the contract stores the amount the token says it moved
  and the audit compares it with the recomputed payout (`paidInFull`).
- **Gas drip** (`drip/server.mjs`, https://sealed-case-drip.tailcdec7a.ts.net): a separate wallet with a small
  balance (0.015 Sepolia ETH) sends each throwaway key enough gas for five games, priced with the same fee formula
  as the app and capped at 0.002 ETH (above that it sends nothing and says gas prices are too high). One claim per
  address per day, and a later one only when the address can no longer pay for a game; three per network address
  (IPv6: per /64) per day; 200 per day in total. Every limit is reserved before any network call, so a burst cannot
  overrun it. It logs a warning and its health check says `low` below 0.003 ETH. Its key is not the deployer's and
  has no role in the contract.
- A free table can be farmed by bots; on a test token that is a refill, not a loss. An entry fee would plug in at
  `start()` as a `confidentialTransferFrom` from the player.

## Threat model and honest limits

- **You trust Zama's coprocessor and its threshold key network, not the game operator.** The operator has no key, no
  owner role, no upgrade path and no way to read a sealed case.
- **The result is private only until settle.** The paid amount is unreadable on the explorer at payout time; then the
  whole board, the bluffs and the paid amount become public so anyone can audit the game. Hiding `paid` alone would
  add nothing, because it can be derived from the audited board and the deal round.
- **The banker's call is a designed leak** of one noisy bit per round (table above). Everything else stays sealed
  until settle.
- **Who asked to decrypt what is visible:** the relayer sees which address asked for which handle, not the value.
  The Lie Detector flag is public (it is a transaction), its answer is not.
- **Reorgs:** the game grants decryption rights in the same transaction that computes a value. Zama's reorg guidance
  (https://docs.zama.org/protocol/solidity-guides/smart-contract/acl/reorgs_handling.md) suggests delaying grants of
  high-value secrets until finality on chains that reorganise; for a free test-token game we chose instant play.
- **Instant play keys live in your browser** (`localStorage`). Anyone with access to that browser profile can spend
  that key's test prizes; "Download key file" lets you move them to a real wallet. It is a convenience for a test network,
  not a custody model.
- The contract has no owner and no proxy. The cUSDTMock token itself is Zama's upgradeable wrapper.
- Encrypted randomness cannot be simulated with `eth_call`, so `start()` is sent with a hand-set gas limit (8M; it
  uses about 4.7M on Sepolia).

## Measured on Sepolia

Hour-1 smoke test (`docs/SMOKE.md`): `start()`-equivalent sealing 3.2M-4.2M gas in one transaction; a round is about
10 s to mine plus 3-12 s to decrypt for the player; a 12-value public decryption takes about 4.5 s and its proof is
accepted by `FHE.checkSignatures`; a full game costs about 0.0000002 ETH in gas at current Sepolia fees.

Latest `scripts/play-sepolia.ts` runs (game ids on the deployed contract):

| Game | Path | start() gas | Paid | Audit | Wall time |
|---|---|---|---|---|---|
| #1 | kept case 4 (100.00), Lie Detector in round 2 (truth) | 4,695,639 | 80.00 cUSDT | exact, paid in full, offers match | 165 s |
| #2 | deal at offer 2 (36.17), Lie Detector in round 1 (truth) | 4,597,715 | 28.93 cUSDT | exact, paid in full, offers match | 117 s |

Abandoned game, audited by `scripts/sweep-sepolia.ts` (`SWEEP_FORFEIT=1`): game #4 was started
([tx](https://sepolia.etherscan.io/tx/0x839e51b8da27c87f281aef68b5c6e278ca10ad2ce3d51fc751f61762f47e4e31)), its case
picked, then abandoned by a new `start()`
([tx](https://sepolia.etherscan.io/tx/0x8e44fc5962092c4aed1d6f117862690160f295ad61efc4c4b22643f06492c6ec)). Its
11-value audit (8 prizes, 3 bluffs, nothing paid) landed in 57.6 s for 932,552 gas
([tx](https://sepolia.etherscan.io/tx/0xa6cdb7a52d37b4d47f978d20c37ab9f9275d9d76a808e814c806dde6a340ce82)): exact
board, nothing owed. Its 250 reserve had already been released by the forfeit itself, so the audit leaves the budget
unchanged (999,641.06 cUSDT).

Gas per step: `pickAndOpen` 1.33M, `open` 0.98M / 0.84M, `lieDetector` 0.18M, `deal`/`keepCase` 2.66M (includes
the confidential transfer), `publishAudit` 1.07M. Raw logs with tx hashes: `docs/runs/`.

## Tests

Hardhat in FHEVM mock mode: `npm test` (about 2 minutes).

| Group | What |
|---|---|
| Sorting network | the 19 comparators sort all 256 binary inputs |
| Permutation | 200 deals; every decrypted board is exactly the prize table |
| Banker differential | 100 random games (300 offers): every encrypted offer equals `BankerMath` on the decrypted inputs; 9 named edge cases (`kept * n == sum`, floor rounding, bluff on/off in each round, 0.01 kept); the fee on 0.01; overflow constants |
| Access rules | the running sum is readable by no one but the contract, in every round and after settle; the kept case and every unopened case are unreadable by the player, a stranger, the deployer and the token until settle; opened cases and offers readable by the player only; a bluff bit only after `lieDetector()`, only that round, only once; board and paid amount public after settle |
| State machine | every illegal move reverts (order, counts, duplicates, kept/opened cases, other addresses, anything after settle) |
| Full games | deal at offer 1, 2, 3 and open-own-case, with and without the Lie Detector: the player's cUSDT balance rises by exactly `BankerMath.payout`; points-only table |
| Audit | a correct proof fills the audit and recomputes every offer; wrong values, reordered handles, another game's proof and a second call all revert |
| Events | no log of a full game carries a prize, an offer or a payout in clear |
| Funds | `start` reverts below 250 of budget; a stranger can fund; budget after audit = funded - paid; a forfeit releases at once and its 11-value audit works; `expire` only after 24 h |
| Tier 2: uniformity | 500 deals: position of the 250 prize chi-square 4.32, of the 0.01 prize 10.05 (7 degrees of freedom; the p = 0.001 cut-off 24.32) |
| Tier 2: HCU guard | measured per transaction: `start` 6.11M HCU (30.5 % of 20M), depth 1.33M (26.6 % of 5M); `pickAndOpen` 2.53M / depth 1.62M (32.4 %); `open` 2.36M and 2.20M; `keepCase` with fee and transfer 1.67M. The test fails above 50 % of either limit |

32 contract tests (`test/SealedCase.ts`, `test/Tier2.ts`) plus the smoke test, and 26 frontend unit tests (`cd web && npm test`):
the four chips' states, the banker's read, verdict lines and amounts (12); the Verify drawer's seven check rows, green,
pending and red (6); plain error wording for the decryption network, the wallet and the gas tap (3); the "this browser"
stats (5).

### Security tools

Slither 0.11.6 (`slither . --exclude-dependencies`): no high or medium findings. Its reentrancy notes all point at
calls into Zama's fixed system contracts (access-control list, executor, decryption verifier) or the immutable
token/wrapper, none of which calls back; the rest are zero-initialised locals, the ignored handle returned by
`FHE.allow*`, and the 24 h `expire` timestamp check. Semgrep 1.185 with 43 Solidity rules: 0 findings. No fuzzing
properties yet.

## Versions (pinned exactly)

`@fhevm/solidity` 0.13.4, `@fhevm/hardhat-plugin` 0.13.0-1, `@fhevm/sdk` 0.13.9, `@zama-fhe/sdk` 3.9.2,
`@openzeppelin/confidential-contracts` 0.5.3, `@openzeppelin/contracts` 5.6.1, `ethers` 6.17.0, Hardhat 2.28.6,
solc 0.8.27. The template's original pair (`@fhevm/hardhat-plugin` 0.4.2) does not accept the 0.13.4 config in mock
mode; the 0.13.0-1 plugin does, and the 0.13.4 Sepolia addresses match the SDK's `sepolia` preset. Details in
`docs/SMOKE.md`.

## Run it

```bash
npm ci
npm test                                   # mock mode
PRIVATE_KEY=... npx hardhat run --network sepolia scripts/play-sepolia.ts   # a real game on Sepolia
PRIVATE_KEY=... npx hardhat run --network sepolia scripts/deploy.ts         # your own table
python3 scripts/ev.py                      # strategy values
cd web && npm ci && npm run build && npx vite preview   # the frontend (static build in web/dist)
DRIP_KEY=... ALLOW_ORIGIN=http://localhost:4173 node drip/server.mjs     # the gas drip for instant play (127.0.0.1:8787)
```

The hosted copy is the same `web/dist` on Cloudflare Pages; the drip runs as a restart-safe service behind a public
HTTPS address.

Started from Zama's `fhevm-hardhat-template`. License: BSD-3-Clause-Clear.
