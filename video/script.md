# Sealed Case: 3-minute video script

Owner on camera, real voice. Face in picture-in-picture for the whole game section. Jump cuts over chain waits carry
a small "12 s cut" badge; keep every cut under 8 s of real time where possible. Pace: at most 2.3 words per second.
One idea per beat. Plan 2-3 takes and keep the one with a real bluff if you get one (57.8 % chance per game);
every line below works either way.

| Time | Picture | Line (spoken) | Words |
|---|---|---|---|
| 0:00-0:12 | Owner, full frame | "Eight sealed cases, one banker. He has already looked inside my case, and nobody can see what he saw. Not me, not the chain, not us." | 26 |
| 0:12-0:32 | Press Play; cases lock one by one; keep one (gold); tap three; they flip one at a time. Chip: "Sealed in block N" | "One click. The cases are shuffled with encrypted on-chain randomness, before I pick. I keep this one. These three open for my eyes only." | 24 |
| 0:32-0:45 | Explorer tab, 3 s: the `Dealt` event with only `bytes32` values. Back to the board | "On the explorer there is nothing to read. If there were, I'd keep the 250 case, and there'd be no game." | 21 |
| 0:45-1:00 | Banker screen: the offer counts up, "Banker's read: ABOVE the average of what is left", the rule sentence visible. Split for 2 s with the `open` transaction on the explorer showing the offer as an unreadable value | "Now the banker. He worked out this offer from my case while it is still sealed. On chain it's unreadable. His read: above average." | 24 |
| 1:00-1:15 | Hold on the offer; hover DEAL, press NO DEAL | "But one call in four, he bluffs. No deal." | 9 |
| 1:15-1:45 | Round 2: offer, then LIE DETECTOR, stamp BLUFF or TRUTH, decision | "Round two. Is he lying? The lie detector costs me a fifth of whatever I win. [stamp] ... [one honest reaction, then the choice]" | about 25 |
| 1:45-1:55 | Title card: "Round 3: offer N. I said ..." | (no speech) | 0 |
| 1:55-2:08 | Payout line; the paid amount decrypts | "Paid in confidential cUSDT, straight from the sealed result." | 9 |
| 2:08-2:20 | Verify beat 1: all cases flip | "Now everything opens, for everyone. Every prize, exactly once." | 9 |
| 2:20-2:30 | Verify beat 2: the banker's calls round by round | "Here are the banker's calls, round by round. The contract re-ran his formula." | 13 |
| 2:30-2:42 | Verify beat 3: four chips go green as one row; the audit tx on the explorer | "Zama's network of key holders opened these values with a proof, and the contract checked that proof on chain. You trust the math and Zama's network, not me." | 29 |
| 2:42-2:52 | Lobby line with the two numbers | "A coin-flip player averages 52. The best reader averages 66. Decisions matter." | 13 |
| 2:52-3:00 | Owner, full frame; URL and repo on screen | "It's live on Sepolia. Come and out-read the banker." | 9 |

Total about 211 words in 180 s.

## Notes for the take

- Do not say "KMS", "handle", "ACL", "ciphertext" or "signed values". The plain words are: sealed, for my eyes only,
  Zama's network of key holders, proof, checked on chain.
- The 1:45-1:55 title card covers round 3 so the video never waits on a third decrypt.
- If the game ends early (deal at offer 1), keep recording: the verify beats work after any ending. Restart for the
  take only if the round-2 Lie Detector beat was missed.
- Backup if Sepolia or the relayer is down on recording day: record the same beats over the terminal output of
  `scripts/play-sepolia.ts` plus the screenshots in `web/screenshots/`, and say once "recorded from our test run".
