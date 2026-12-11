# Progress log (times IST)

- **Fri 11 Dec 17:10** Repo started from `zama-ai/fhevm-hardhat-template` (commit ec84e1a). Deployer has 0.05 Sepolia ETH; base fee ~9,400 wei.
- **Fri 11 Dec 17:12** Version set A fails in mock mode (plugin 0.4.2 rejects `ZamaConfig.sol` 0.13.4). Set B' green in mock: `@fhevm/solidity@0.13.4` + `@fhevm/hardhat-plugin@0.13.0-1` + `@fhevm/sdk@0.13.9` + `@zama-fhe/sdk@3.9.2`. All versions pinned exactly.
- **Fri 11 Dec 17:15** Smoke test on Sepolia all green (`docs/SMOKE.md`): `seal()` 3.17M-4.24M gas (one tx), open tx ~9.6 s + warm user decrypt ~5.1 s = ~15 s per round (three offers), 12-handle public decrypt 4.3 s + `checkSignatures` accepted, cUSDT wrap + confidential transfer OK, whole run cost 0.00000038 ETH. Mock proof accepted by `checkSignatures` (audit tests in mock mode).
- **Fri 11 Dec 17:18** Decisions: one-tx `start()`, OPENS [3,2,1], one audit proof, prizes in cUSDTMock, mock audit tests, gas drip viable for P1-1.
- **Fri 11 Dec 17:33** Tier-1 + funds tests: 30 passing in mock mode (~2 min; 200 deals, 40 differential games, 9 edge cases, ACL, state machine, 10 payout paths, audit tamper, event scan, budget/forfeit/expiry).
- **Fri 11 Dec 17:33** Deployed SealedCase `0x7A771820C3916F0945Be26847f69ed48e7EdB56A` (Sepolia, cUSDTMock prizes), table funded with 1,000,000 cUSDT. Source verified on Sourcify (full match); Etherscan forwarding hit Etherscan's daily limit, retry later.
- **Fri 11 Dec 17:33** `play-sepolia.ts` green twice: game #1 (keep case, Lie Detector r2, paid 80.00, 165 s) and game #2 (deal at offer 2, Lie Detector r1, paid 28.93, 117 s). start() 4.6-4.7M gas; rounds ~10-30 s mined + 3-12 s decrypt; audit exact and paid in full both times. Cost ~2e-7 ETH per game.
