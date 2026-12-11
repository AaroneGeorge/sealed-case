# Progress log (times IST)

- **Fri 11 Dec 17:10** Repo started from `zama-ai/fhevm-hardhat-template` (commit ec84e1a). Deployer has 0.05 Sepolia ETH; base fee ~9,400 wei.
- **Fri 11 Dec 17:12** Version set A fails in mock mode (plugin 0.4.2 rejects `ZamaConfig.sol` 0.13.4). Set B' green in mock: `@fhevm/solidity@0.13.4` + `@fhevm/hardhat-plugin@0.13.0-1` + `@fhevm/sdk@0.13.9` + `@zama-fhe/sdk@3.9.2`. All versions pinned exactly.
- **Fri 11 Dec 17:15** Smoke test on Sepolia all green (`docs/SMOKE.md`): `seal()` 3.17M-4.24M gas (one tx), open tx ~9.6 s + warm user decrypt ~5.1 s = ~15 s per round (three offers), 12-handle public decrypt 4.3 s + `checkSignatures` accepted, cUSDT wrap + confidential transfer OK, whole run cost 0.00000038 ETH. Mock proof accepted by `checkSignatures` (audit tests in mock mode).
- **Fri 11 Dec 17:18** Decisions: one-tx `start()`, OPENS [3,2,1], one audit proof, prizes in cUSDTMock, mock audit tests, gas drip viable for P1-1.
