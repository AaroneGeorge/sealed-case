// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

/// @title BankerMath
/// @notice The single definition of the Sealed Case rules in clear numbers: prize table, offer percentages,
/// the banker's offer formula and the payout rule. `SealedCase` evaluates the same formula on encrypted values
/// during play and calls this library on the decrypted values in `publishAudit`, so the audit re-runs exactly
/// the maths the encrypted game ran.
library BankerMath {
    /// Prizes in cUSDT base units (6 decimals): 0.01, 1, 5, 10, 25, 50, 100, 250. Sum 441.01.
    uint64 internal constant TOTAL = 441_010_000;
    uint64 internal constant MAX_PRIZE = 250_000_000;
    uint8 internal constant CASES = 8;
    uint8 internal constant ROUNDS = 3;
    /// Share of the winnings the Lie Detector costs, in percent.
    uint64 internal constant LIE_FEE_PCT = 20;

    function prize(uint256 i) internal pure returns (uint64) {
        return [uint64(10_000), 1_000_000, 5_000_000, 10_000_000, 25_000_000, 50_000_000, 100_000_000, 250_000_000][i];
    }

    /// Number of cases opened in round r (0-based): 3, then 2, then 1. Unopened after each round: 5, 3, 2.
    function opens(uint256 r) internal pure returns (uint8) {
        return [uint8(3), 2, 1][r];
    }

    /// High offer, in percent of the average of the unopened cases.
    function hiPct(uint256 r) internal pure returns (uint64) {
        return [uint64(120), 110, 110][r];
    }

    /// Low offer, in percent of the average of the unopened cases.
    function loPct(uint256 r) internal pure returns (uint64) {
        return [uint64(80), 70, 70][r];
    }

    /// The banker's offer. `kept` is the value of the player's case, `sum` the total of all unopened cases
    /// (the kept one included), `n` their count. high = "your case beats the average of what is left";
    /// the call shown to the player is high XOR bluff; the offer is floor(sum * pct / (n * 100)).
    function offer(uint64 kept, uint64 sum, uint64 n, bool bluff, uint256 r) internal pure returns (uint64) {
        bool high = kept * n > sum;
        bool signal = high != bluff;
        return (sum * (signal ? hiPct(r) : loPct(r))) / (n * 100);
    }

    /// Payout after the Lie Detector fee (floor), or `x` unchanged when it was not used.
    function payout(uint64 x, bool usedLieDetector) internal pure returns (uint64) {
        return usedLieDetector ? (x * (100 - LIE_FEE_PCT)) / 100 : x;
    }

    /// True when `v` holds every prize of the table exactly once. The prizes are distinct, so
    /// "each prize appears exactly once" over 8 slots is the same as "v is a permutation of the table".
    function isPermutation(uint64[8] memory v) internal pure returns (bool) {
        for (uint256 i = 0; i < CASES; i++) {
            uint256 hits;
            for (uint256 j = 0; j < CASES; j++) if (v[j] == prize(i)) hits++;
            if (hits != 1) return false;
        }
        return true;
    }

    /// Commitment to the published odds; printed in the README.
    function tableHash() internal pure returns (bytes32) {
        uint64[8] memory t;
        uint64[3] memory hi;
        uint64[3] memory lo;
        for (uint256 i = 0; i < CASES; i++) t[i] = prize(i);
        for (uint256 r = 0; r < ROUNDS; r++) {
            hi[r] = hiPct(r);
            lo[r] = loPct(r);
        }
        return keccak256(abi.encode(t, hi, lo, LIE_FEE_PCT));
    }
}
