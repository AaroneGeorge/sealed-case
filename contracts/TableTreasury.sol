// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {BankerMath} from "./BankerMath.sol";

interface IConfidentialWrapper {
    function wrap(address to, uint256 amount) external returns (euint64);
}

/// @title TableTreasury
/// @notice The money side of Sealed Case, kept apart from the game rules. It holds the table's confidential
/// cUSDT, keeps `budget` (a plaintext lower bound of that balance), reserves the largest prize for every live
/// game and moves one encrypted amount per finished game. The game trusts the token for one thing only:
/// moving the encrypted amount it is handed. With `cUSDT == address(0)` the table runs in points-only mode:
/// the same game and audit, no token transfer.
abstract contract TableTreasury {
    using SafeERC20 for IERC20;

    IERC20 public immutable usdt;
    address public immutable cUSDT;
    /// Free (unreserved) table money in base units. Every live game holds MAX_PRIZE of it.
    uint256 public budget;

    event Funded(address indexed from, uint256 amount, uint256 budget);

    error PointsOnlyTable();
    error TableBudgetTooLow(uint256 budget);

    constructor(address cUSDT_, address usdt_) {
        cUSDT = cUSDT_;
        usdt = IERC20(usdt_);
    }

    function pointsOnly() public view returns (bool) {
        return cUSDT == address(0);
    }

    /// @notice Anyone can top up the table: pulls `amount` of the underlying ERC-20 and wraps it into
    /// confidential cUSDT held by this contract, in the same call, so `budget` is exact.
    function fund(uint256 amount) external {
        if (pointsOnly()) revert PointsOnlyTable();
        usdt.safeTransferFrom(msg.sender, address(this), amount);
        usdt.forceApprove(cUSDT, amount);
        IConfidentialWrapper(cUSDT).wrap(address(this), amount);
        budget += amount;
        emit Funded(msg.sender, amount, budget);
    }

    function _reserve() internal {
        if (pointsOnly()) return;
        if (budget < BankerMath.MAX_PRIZE) revert TableBudgetTooLow(budget);
        budget -= BankerMath.MAX_PRIZE;
    }

    function _release(uint256 amount) internal {
        if (pointsOnly()) return;
        budget += amount;
    }

    /// @dev Returns what was actually moved (ERC-7984 moves 0 instead of reverting on a short balance),
    /// so the audit can compare it with the recomputed payout.
    function _pay(address to, euint64 amount) internal returns (euint64 sent) {
        if (pointsOnly()) return amount;
        FHE.allowTransient(amount, cUSDT);
        sent = IERC7984(cUSDT).confidentialTransfer(to, amount);
    }
}
