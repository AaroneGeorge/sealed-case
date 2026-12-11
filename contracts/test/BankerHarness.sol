// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {BankerMath} from "../BankerMath.sol";
import {EncryptedBanker} from "../EncryptedBanker.sol";

/// Test harness: runs the encrypted banker formula on chosen inputs, next to the clear one.
contract BankerHarness is ZamaEthereumConfig {
    euint64 public lastOffer;
    euint64 public lastFee;

    function encOffer(uint64 kept, uint64 sum, uint64 n, bool bluff, uint8 r) external {
        lastOffer = EncryptedBanker.offer(FHE.asEuint64(kept), FHE.asEuint64(sum), n, FHE.asEbool(bluff), r);
        FHE.allowThis(lastOffer);
        FHE.allow(lastOffer, msg.sender);
    }

    function encAfterFee(uint64 x) external {
        lastFee = EncryptedBanker.afterFee(FHE.asEuint64(x));
        FHE.allowThis(lastFee);
        FHE.allow(lastFee, msg.sender);
    }

    function offer(uint64 kept, uint64 sum, uint64 n, bool bluff, uint8 r) external pure returns (uint64) {
        return BankerMath.offer(kept, sum, n, bluff, r);
    }

    function payout(uint64 x, bool lie) external pure returns (uint64) {
        return BankerMath.payout(x, lie);
    }

    function isPermutation(uint64[8] memory v) external pure returns (bool) {
        return BankerMath.isPermutation(v);
    }

    function constants() external pure returns (uint64 total, uint64 maxPrize, uint64 maxHi, uint64 fee) {
        return (BankerMath.TOTAL, BankerMath.MAX_PRIZE, BankerMath.hiPct(0), BankerMath.LIE_FEE_PCT);
    }
}
