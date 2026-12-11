# Smoke test (hour 1), Fri 11 Dec 2026

Real sealing code (`contracts/smoke/Smoke.sol`: 8 random keys, pack, 19 compare-and-swaps, mask, 3 bluff bits),
one banker round, settle, a 12-handle public decrypt checked on chain, and one cUSDT payout.

- Mock run: `npx hardhat test test/Smoke.ts`
- Sepolia run: `PRIVATE_KEY=... npx hardhat run --network sepolia scripts/smoke-sepolia.ts`
- Raw output: `docs/smoke-results-sepolia.json`. Smoke contract: [`0x09F7102D86a7968b9118CF3f592c9600f856a15A`](https://sepolia.etherscan.io/address/0x09F7102D86a7968b9118CF3f592c9600f856a15A)

## Step 0

Deployer balance 0.05 Sepolia ETH. Base fee about 9,400 wei (0.0000094 gwei). Block gas limit 200,000,000.

## Version sets (M4)

| Set | Packages | Result |
|---|---|---|
| A (as specified) | `@fhevm/solidity@0.13.4` + `@fhevm/hardhat-plugin@0.4.2` | **Fails in mock mode**: plugin 0.4.2 only accepts the 0.11 `ZamaConfig.sol` ("Unexpected ZamaConfig.sol file ... has changed and is not supported") |
| **B' (pinned)** | `@fhevm/solidity@0.13.4`, `@fhevm/hardhat-plugin@0.13.0-1`, `@fhevm/sdk@0.13.9`, `@zama-fhe/sdk@3.9.2`, `@openzeppelin/confidential-contracts@0.5.3`, `@openzeppelin/contracts@5.6.1`, `ethers@6.17.0`, Hardhat 2.28 | Mock tests green; every Sepolia step S4-S8 green |

The Sepolia addresses in `ZamaConfig.sol` 0.13.4 (ACL `0xf0Ff...433D`, KMS verifier `0xbE0E...311A`) match the
`sepolia` preset of `@zama-fhe/sdk` 3.9.2. Set B (0.14.9 + SDK alpha) was not needed.

## Mock facts (S3)

| Question | Answer |
|---|---|
| (a) Mock public decrypt gives a proof that `checkSignatures` accepts | **Yes**; a tampered value list is rejected |
| (b) `FHE.isPublicDecryptionResultValid` in the pinned library | **Yes** |
| (c) HCU readout | **Yes**: `fhevm.computeTransactionHCU(receipt)` |
| (d) Key draw | `shl(randEuint64(), 32)` = 2 ops per key; `asEuint64(randEuint32())` would need a third (the shift), so the 64-bit draw is kept. Key width is 32 bits either way |

Mock HCU: `seal()` 6,106,000 total (31 % of 20M), depth 1,332,000 (27 % of 5M). `open3()` 2,525,032, depth 1,621,032.
These match the spec's arithmetic.

## Sepolia measurements

| # | Step | Result |
|---|---|---|
| S4 | Deploy | OK, no allowlist revert (R9 not active) |
| S5 | `seal()` gas | 4,244,872 (first call, cold storage), then 3,167,756 and 3,167,752 |
| S5 | `seal()` mined | 10.4 s, 9.8 s, 18.3 s |
| S6 | `open3()` mined | 9.7 s, 9.6 s, 9.5 s (gas 967,300 / 869,380) |
| S6 | User decrypt of 4 handles | 6.4 s cold (includes the permit signature), 5.2 s and 5.0 s warm; every call succeeded first try |
| S7 | `settle()` (12 handles made public) | 1,501,261 gas |
| S7 | Public decrypt of 12 handles | 4.3 s, one request, one proof |
| S7 | `publish()` with `checkSignatures` over 12 handles | 883,684 gas, accepted |
| S8 | USDTMock mint, approve, `wrap` into the contract | OK (wrap 939,794 gas). cUSDTMock `decimals()` = 6, `rate()` = 1 |
| S8 | `confidentialTransfer` from the contract + user decrypt of the returned amount | OK (1,259,261 gas); decrypted 52,161,600 = the offer |
| - | ETH spent on the whole run (deploy + 3 games + audit + token path) | 0.00000038 ETH |

## Decisions (table 2.3)

| Measurement | Result | Decision |
|---|---|---|
| M1 `seal()` gas | 3.17M-4.24M | **Green**: one `start()` transaction; gas limit set by hand to 8M (2x headroom) |
| M2 round time (open mined + warm decrypt) | 9.6 s + 5.1 s = **about 15 s** | **Green**: three offers, `OPENS = [3,2,1]` |
| M3 decrypt failures | 0 of 3 | - |
| M4 version set | B' | Pinned exactly (no `^`), see above |
| M5 12-handle public decrypt | OK | One proof |
| M6 token path | OK | Prizes in confidential cUSDT (official cUSDTMock) |
| M7 mock proof for `checkSignatures` | Yes | Audit tamper tests run in mock mode |
| M8 fee per full game | about 1e-7 ETH | **Green**: a gas drip for instant play is viable (P1-1) |
