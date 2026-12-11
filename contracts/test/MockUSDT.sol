// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// Test stand-in for Sepolia's USDTMock (6 decimals, public mint).
contract MockUSDT is ERC20 {
    constructor() ERC20("USDTMock", "USDTMock") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
