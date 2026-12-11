# Demo run: recording checklist, rehearsal, X post, form draft

## Before recording (10 minutes)

0. Use the hosted app: https://sealed-case.pages.dev and record in **instant mode** (no wallet popups; MetaMask
   currently labels the new pages.dev domain as unsafe on its connect screen, which must not be on camera). Instant play needs no wallet; check the judges' box shows the
   gas drip as up (or `curl https://sealed-case-drip.tailcdec7a.ts.net/health`).
1. Relayer and chain up: open the app; the judges' box status line must say the relayer is reachable. Check
   https://sepolia.etherscan.io loads.
2. Wallet: MetaMask on Sepolia with at least 0.001 Sepolia ETH (a game costs about 0.0000002 ETH; the gas limits are
   set by the app). Close every other MetaMask site connection to avoid stray pop-ups.
3. **Pre-warm the permit**: play one throwaway round (Play, keep, open 3) so the one-time decryption permit is already
   signed. Then press Play again for the real take (a new Play closes the old game).
4. Screen: 1280x720 browser window, zoom 100 %, notifications off, bookmarks bar hidden. Second tab on the contract
   page: https://sepolia.etherscan.io/address/0x7A771820C3916F0945Be26847f69ed48e7EdB56A#events
5. Camera picture-in-picture bottom right; the chips row and the prize board must stay visible (they are on the right
   and top of the game screen).
6. Script open on a second screen: `video/script.md`.

## During the take

- Sealing takes about 10-35 s (one block, sometimes two): cut it with the badge.
- Each round: one wallet confirmation, ~10 s to mine, 3-12 s to decrypt. Cut with the badge.
- Round 2: press LIE DETECTOR before answering (one more confirmation, ~10 s, then the stamp).
- After the payout the app decrypts the public board and asks for one more confirmation (the audit transaction).
  Confirm it; the four chips go green when it is mined.
- Explorer shots: the `Dealt` event of your game (only `bytes32` values) and the `open` transaction of round 1.

## Rehearsal run (do once before the first real take)

1. `PRIVATE_KEY=... npx hardhat run --network sepolia scripts/play-sepolia.ts` (script path green: prints every tx
   link, timings, the audit result). Two runs on Fri 11 Dec were green: `docs/runs/`.
2. One full game in the browser with the recording window size, no camera. Time it. Expected 2-3 minutes of real time.

## If something breaks

| Problem | What to do |
|---|---|
| Decrypt spins for more than 30 s | press "Decrypt again"; the game state is on chain and does not wait |
| Relayer status red | wait 10 minutes; if it persists, record from the `play-sepolia.ts` backup (see `video/script.md`) |
| A transaction fails | read the reason in the toast; most likely wrong network or out of Sepolia ETH |
| Table budget banner | `fund()` more test tokens: `FUND=100000 ... scripts/deploy.ts` deploys a new table; or mint USDTMock, approve, `fund(amount)` on the existing one |

## X post (draft, about 270 characters)

> Sealed Case: Deal or No Deal on Zama's FHEVM where the banker computes his offer from your still-encrypted case.
> One call in four he bluffs. Pay 20 % for the Lie Detector, or trust your read.
> Every game is audited on chain after payout. Live on Sepolia: <URL>
> #ZamaDeveloperProgram

Tag Zama's official X account (check the handle on their site before posting). Thread follow-ups (optional): (2) the two numbers, coin-flip 51.66 vs best play 66.07; (3) the Verify row screenshot;
(4) repo link.

## Submission form (draft answers)

- Contract repo and frontend repo: https://github.com/AaroneGeorge/sealed-case (one repo: `contracts/` and `web/`).
  **The repo must be public before submitting.**
- Demo website: https://sealed-case.pages.dev
- Video: the 3-minute take (unlisted YouTube or similar).
- Feedback on building (encrypted state and on-chain randomness), suggested text:
  "Sorting 8 values by encrypted random keys with a 19-comparator network fit in one transaction (about 4.7M gas,
  6.1M HCU). The hard parts were version alignment (the template's hardhat-plugin 0.4.2 rejects the 0.13.4 config;
  plugin 0.13.0-1 works) and not being able to estimate gas for functions that draw randomness. A documented
  statement of how the on-chain PRNG is seeded would let games claim more than 'encrypted randomness'. Public
  decryption of 12 values with one proof and `checkSignatures` worked first time and made the audit simple."
