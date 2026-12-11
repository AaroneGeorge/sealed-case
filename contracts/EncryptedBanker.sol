// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {BankerMath} from "./BankerMath.sol";

/// @title EncryptedBanker
/// @notice BankerMath's offer and fee formulas, evaluated on encrypted values. Same constants, same floor
/// rounding; the differential tests check the two agree on every input they try.
library EncryptedBanker {
    /// offer = (high XOR bluff ? sum * HI[r] : sum * LO[r]) / (n * 100), with high = kept * n > sum.
    /// Divisors are plaintext (FHE division needs a clear divisor). Largest intermediate: 441.01e6 * 120 < 2^64.
    function offer(euint64 kept, euint64 sum, uint64 n, ebool bluff, uint256 r) internal returns (euint64) {
        ebool high = FHE.gt(FHE.mul(kept, n), sum);
        ebool signal = FHE.xor(high, bluff);
        return FHE.div(FHE.select(signal, FHE.mul(sum, BankerMath.hiPct(r)), FHE.mul(sum, BankerMath.loPct(r))), n * 100);
    }

    /// x * (100 - LIE_FEE_PCT) / 100, floor.
    function afterFee(euint64 x) internal returns (euint64) {
        return FHE.div(FHE.mul(x, 100 - BankerMath.LIE_FEE_PCT), 100);
    }
}
