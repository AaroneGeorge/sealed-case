// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";

interface IWrapper {
    function wrap(address to, uint256 amount) external returns (euint64);
}

/// @notice Hour-1 smoke test: the real sealing code plus one banker round, settle, audit and one token payout.
/// Kept in the repo so the measurements in docs/SMOKE.md can be reproduced.
contract Smoke is ZamaEthereumConfig {
    uint64[8] internal TABLE = [10_000, 1e6, 5e6, 10e6, 25e6, 50e6, 100e6, 250e6];

    euint64[8] public value;
    ebool[3] public bluff;
    euint64 public offer;
    euint64 public paid;
    uint64[8] public clearValue;
    bool[3] public clearBluff;
    uint64 public clearOffer;
    bool public published;

    event Sealed(bytes32[8] values, bytes32[3] bluffs);
    event Opened(bytes32 v1, bytes32 v2, bytes32 v3, bytes32 offer);
    event Paid(bytes32 transferred);

    function _cswap(euint64 a, euint64 b) internal returns (euint64 lo, euint64 hi) {
        ebool s = FHE.lt(a, b);
        lo = FHE.select(s, a, b);
        hi = FHE.select(s, b, a);
    }

    function seal() external {
        euint64[8] memory p;
        for (uint256 i = 0; i < 8; i++) {
            p[i] = FHE.or(FHE.shl(FHE.randEuint64(), uint8(32)), TABLE[i]);
        }
        uint8[2][19] memory net = [
            [0, 1], [2, 3], [4, 5], [6, 7],
            [0, 2], [1, 3], [4, 6], [5, 7],
            [1, 2], [5, 6],
            [0, 4], [1, 5], [2, 6], [3, 7],
            [2, 4], [3, 5],
            [1, 2], [3, 4], [5, 6]
        ];
        for (uint256 k = 0; k < 19; k++) {
            (p[net[k][0]], p[net[k][1]]) = _cswap(p[net[k][0]], p[net[k][1]]);
        }
        bytes32[8] memory vh;
        for (uint256 i = 0; i < 8; i++) {
            value[i] = FHE.and(p[i], uint64(0xFFFFFFFF));
            FHE.allowThis(value[i]);
            vh[i] = FHE.toBytes32(value[i]);
        }
        bytes32[3] memory bh;
        for (uint256 r = 0; r < 3; r++) {
            bluff[r] = FHE.eq(FHE.randEuint8(4), uint8(0));
            FHE.allowThis(bluff[r]);
            bh[r] = FHE.toBytes32(bluff[r]);
        }
        emit Sealed(vh, bh);
    }

    /// Keep case 0, open 1..3, compute the round-1 offer (5 unopened).
    function open3() external {
        euint64 sum = FHE.sub(uint64(441_010_000), value[1]);
        sum = FHE.sub(sum, value[2]);
        sum = FHE.sub(sum, value[3]);
        for (uint256 i = 1; i <= 3; i++) FHE.allow(value[i], msg.sender);
        uint64 n = 5;
        ebool high = FHE.gt(FHE.mul(value[0], n), sum);
        ebool signal = FHE.xor(high, bluff[0]);
        offer = FHE.div(FHE.select(signal, FHE.mul(sum, uint64(120)), FHE.mul(sum, uint64(80))), n * 100);
        FHE.allowThis(offer);
        FHE.allow(offer, msg.sender);
        emit Opened(FHE.toBytes32(value[1]), FHE.toBytes32(value[2]), FHE.toBytes32(value[3]), FHE.toBytes32(offer));
    }

    function _auditHandles() internal view returns (bytes32[] memory h) {
        h = new bytes32[](12);
        for (uint256 i = 0; i < 8; i++) h[i] = FHE.toBytes32(value[i]);
        for (uint256 r = 0; r < 3; r++) h[8 + r] = FHE.toBytes32(bluff[r]);
        h[11] = FHE.toBytes32(offer);
    }

    function settle() external {
        for (uint256 i = 0; i < 8; i++) FHE.makePubliclyDecryptable(value[i]);
        for (uint256 r = 0; r < 3; r++) FHE.makePubliclyDecryptable(bluff[r]);
        FHE.makePubliclyDecryptable(offer);
    }

    function auditHandles() external view returns (bytes32[] memory) {
        return _auditHandles();
    }

    function publish(bytes calldata abiClear, bytes calldata proof) external {
        FHE.checkSignatures(_auditHandles(), abiClear, proof);
        (uint64[8] memory v, bool[3] memory b, uint64 o) = abi.decode(abiClear, (uint64[8], bool[3], uint64));
        clearValue = v;
        clearBluff = b;
        clearOffer = o;
        published = true;
    }

    // ---- token path (S8) ----
    function fund(address usdt, address cusdt, uint256 amount) external {
        IERC20(usdt).transferFrom(msg.sender, address(this), amount);
        IERC20(usdt).approve(cusdt, amount);
        IWrapper(cusdt).wrap(address(this), amount);
    }

    function payOffer(address cusdt) external {
        FHE.allowTransient(offer, cusdt);
        euint64 t = IERC7984(cusdt).confidentialTransfer(msg.sender, offer);
        FHE.allowThis(t);
        FHE.allow(t, msg.sender);
        paid = t;
        emit Paid(FHE.toBytes32(t));
    }
}
