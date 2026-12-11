// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {SealedCase} from "../SealedCase.sol";

/// Test-only: exposes the running-sum handle (E3) so the tests can assert it is granted to no one.
contract SealedCaseHarness is SealedCase {
    constructor(address cUSDT_, address usdt_) SealedCase(cUSDT_, usdt_) {}

    function sumOf(uint256 id) external view returns (bytes32) {
        return FHE.toBytes32(games[id].sum);
    }
}
