// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {BankerMath} from "./BankerMath.sol";
import {EncryptedBanker} from "./EncryptedBanker.sol";
import {TableTreasury} from "./TableTreasury.sol";

/// @title Sealed Case
/// @notice Eight sealed cases and a banker who computes his offer from your still-encrypted case.
/// Free to play; prizes paid in confidential cUSDT from a table budget anyone can top up.
///
/// One game, as the contract sees it:
///   start()                    8 prizes shuffled under encryption + 3 bluff bits (P = 1/4), all before any pick
///   pickAndOpen(keep, 3 cases) the 3 opened values are granted to the player; banker offer 1
///   open(2 cases), open(1 case) banker offers 2 and 3
///   lieDetector()              once per game: the player may read this round's bluff bit (fee: 20 % of winnings)
///   deal() / keepCase()        encrypted payout in cUSDT, then the whole board becomes publicly decryptable
///   publishAudit(clear, proof) anyone: checks Zama's decryption proof on chain, re-runs BankerMath, emits it all
///
/// No owner, no proxy, no pause. The only plaintext branch on decrypted data is inside `publishAudit`.
contract SealedCase is ZamaEthereumConfig, TableTreasury {
    enum Phase {
        None,
        Sealed,
        Offer1,
        Offer2,
        Offer3,
        Settled,
        Audited
    }

    /// `endRound` value for "the player opened their own case at the last call".
    uint8 public constant KEEP_CASE = 4;
    /// After this long without a move, anyone may expire a game (forfeit: nothing paid, board opened).
    uint256 public constant TIMEOUT = 24 hours;

    struct Game {
        address player;
        Phase phase;
        uint8 kept; // index of the player's case (valid from Offer1)
        uint8 openedMask; // bit i set = case i opened
        uint8 lieRound; // 0 = Lie Detector not used, else the round (1..3) it was used in
        uint8 endRound; // 1..3 = took offer r, KEEP_CASE = opened own case, 0 = forfeited
        bool forfeited;
        uint40 lastActionAt;
        uint64 dealtBlock;
        uint8[3] roundMask; // cases opened in each round, for the audit
        euint64[8] value; // E1: prize in each case
        ebool[3] bluff; // E2: one bluff bit per offer
        euint64 sum; // E3: total of the unopened cases (granted to no one)
        euint64[3] offer; // E4: the banker's offers
        euint64 paid; // E5: what the token actually moved
    }

    /// Filled once by `publishAudit` from values Zama's KMS signed and the contract verified.
    struct Audit {
        uint64[8] value;
        bool[3] bluff;
        uint64[3] offer; // recomputed by BankerMath, 0 for rounds not played
        uint64 paid;
        uint64 expectedPaid; // recomputed by BankerMath
        bool exact; // every prize used exactly once
        bool paidInFull; // paid == expectedPaid
    }

    uint256 public gameCount;
    mapping(uint256 => Game) internal games;
    mapping(uint256 => Audit) internal audits;
    /// Live game of a player (0 = none). Cleared at settle.
    mapping(address => uint256) public activeGame;

    // Events carry only ids, public indices, flags and handles. No clear value appears before `Audited`.
    event Dealt(uint256 indexed id, address indexed player, bytes32[8] values, bytes32[3] bluffs);
    event Opened(uint256 indexed id, uint8 round, uint8[] cases, bytes32[] values, bytes32 offer);
    event LieDetectorUsed(uint256 indexed id, uint8 round, bytes32 bluff);
    event Settled(uint256 indexed id, uint8 endRound, bytes32 basis, bytes32 paid, bool forfeited);
    event Audited(
        uint256 indexed id,
        uint64[8] values,
        bool[3] bluffs,
        uint64[3] offers,
        uint64 paid,
        uint64 expectedPaid,
        bool exact,
        bool paidInFull
    );

    error NotYourGame();
    error WrongPhase(Phase phase);
    error WrongCaseCount(uint256 expected, uint256 got);
    error BadCase(uint8 index);
    error LieDetectorAlreadyUsed();
    error NotExpired(uint256 at);

    constructor(address cUSDT_, address usdt_) TableTreasury(cUSDT_, usdt_) {}

    // ------------------------------------------------------------------ play

    /// @notice Starts a game: shuffles the 8 prizes and draws the 3 bluff bits under encryption.
    /// An unfinished game of the caller is forfeited first. Send with a hand-set gas limit:
    /// encrypted randomness cannot be simulated with eth_call.
    function start() external returns (uint256 id) {
        uint256 prev = activeGame[msg.sender];
        if (prev != 0) _forfeit(prev);
        _reserve();

        id = ++gameCount;
        Game storage g = games[id];
        g.player = msg.sender;
        g.phase = Phase.Sealed;
        g.lastActionAt = uint40(block.timestamp);
        g.dealtBlock = uint64(block.number);
        activeGame[msg.sender] = id;
        _seal(id, g);
    }

    /// @notice Keep one case and open the first three.
    function pickAndOpen(uint256 id, uint8 keep, uint8[] calldata cases) external {
        Game storage g = _own(id);
        if (g.phase != Phase.Sealed) revert WrongPhase(g.phase);
        if (keep >= BankerMath.CASES) revert BadCase(keep);
        g.kept = keep;
        _openRound(id, g, cases, 0);
    }

    /// @notice No deal: open the next cases (2 after offer 1, 1 after offer 2) and get a new offer.
    function open(uint256 id, uint8[] calldata cases) external {
        Game storage g = _own(id);
        if (g.phase != Phase.Offer1 && g.phase != Phase.Offer2) revert WrongPhase(g.phase);
        _openRound(id, g, cases, uint8(g.phase) - uint8(Phase.Offer1) + 1);
    }

    /// @notice Once per game: learn, for your eyes only, whether this round's call is a bluff.
    /// Costs LIE_FEE_PCT % of whatever this game pays out.
    function lieDetector(uint256 id) external {
        Game storage g = _own(id);
        uint8 r = _offerRound(g);
        if (g.lieRound != 0) revert LieDetectorAlreadyUsed();
        g.lieRound = r + 1;
        g.lastActionAt = uint40(block.timestamp);
        FHE.allow(g.bluff[r], g.player);
        emit LieDetectorUsed(id, r + 1, FHE.toBytes32(g.bluff[r]));
    }

    /// @notice Deal: take the current offer.
    function deal(uint256 id) external {
        Game storage g = _own(id);
        uint8 r = _offerRound(g);
        _settle(id, g, g.offer[r], r + 1);
    }

    /// @notice After the last offer: open your own case and take what is in it.
    function keepCase(uint256 id) external {
        Game storage g = _own(id);
        if (g.phase != Phase.Offer3) revert WrongPhase(g.phase);
        _settle(id, g, g.value[g.kept], KEEP_CASE);
    }

    /// @notice Anyone may close a game whose player stopped moving for TIMEOUT. Nothing is paid; the board
    /// is opened to the public and the reserved budget is released at once.
    function expire(uint256 id) external {
        Game storage g = games[id];
        _offerOrSealed(g);
        uint256 at = uint256(g.lastActionAt) + TIMEOUT;
        if (block.timestamp < at) revert NotExpired(at);
        _forfeit(id);
    }

    /// @notice Permissionless audit of a settled game. Verifies Zama's KMS decryption proof for the board,
    /// the bluff bits and the paid amount (handle order: value0..7, bluff0..2, paid; no paid for a forfeit),
    /// then recomputes every offer and the payout with BankerMath and emits the result.
    /// Reverts only on a bad proof or a second call; a logic mismatch is recorded, not hidden.
    function publishAudit(uint256 id, bytes calldata abiClear, bytes calldata proof) external {
        Game storage g = games[id];
        if (g.phase != Phase.Settled) revert WrongPhase(g.phase);
        FHE.checkSignatures(_auditHandles(g), abiClear, proof);

        Audit storage a = audits[id];
        uint64 paidClear;
        if (g.forfeited) {
            (a.value, a.bluff) = abi.decode(abiClear, (uint64[8], bool[3]));
        } else {
            (a.value, a.bluff, paidClear) = abi.decode(abiClear, (uint64[8], bool[3], uint64));
        }
        a.paid = paidClear;
        a.exact = BankerMath.isPermutation(a.value);

        if (a.exact && !g.forfeited) {
            uint64 expected = _recompute(g, a);
            a.expectedPaid = expected;
            a.paidInFull = paidClear == expected;
        } else {
            a.paidInFull = g.forfeited && a.exact; // a forfeit owes nothing and pays nothing
        }
        if (!g.forfeited) _release(paidClear < BankerMath.MAX_PRIZE ? BankerMath.MAX_PRIZE - paidClear : 0);

        g.phase = Phase.Audited;
        emit Audited(id, a.value, a.bluff, a.offer, a.paid, a.expectedPaid, a.exact, a.paidInFull);
    }

    // ------------------------------------------------------------------ views

    function getGame(
        uint256 id
    )
        external
        view
        returns (
            address player,
            Phase phase,
            uint8 kept,
            uint8 openedMask,
            uint8 lieRound,
            uint8 endRound,
            bool forfeited,
            uint40 lastActionAt,
            uint64 dealtBlock,
            uint8[3] memory roundMask
        )
    {
        Game storage g = games[id];
        return (
            g.player,
            g.phase,
            g.kept,
            g.openedMask,
            g.lieRound,
            g.endRound,
            g.forfeited,
            g.lastActionAt,
            g.dealtBlock,
            g.roundMask
        );
    }

    function handlesOf(
        uint256 id
    ) external view returns (bytes32[8] memory values, bytes32[3] memory bluffs, bytes32[3] memory offers, bytes32 paid) {
        Game storage g = games[id];
        for (uint256 i = 0; i < BankerMath.CASES; i++) values[i] = FHE.toBytes32(g.value[i]);
        for (uint256 r = 0; r < BankerMath.ROUNDS; r++) {
            bluffs[r] = FHE.toBytes32(g.bluff[r]);
            offers[r] = FHE.toBytes32(g.offer[r]);
        }
        paid = FHE.toBytes32(g.paid);
    }

    /// Handles `publishAudit` expects, in its fixed order (12 for a paid game, 11 for a forfeit).
    function auditHandles(uint256 id) external view returns (bytes32[] memory) {
        return _auditHandles(games[id]);
    }

    /// Live check for the "your case stayed sealed" chip: true if the player could decrypt any case that
    /// is still closed (their own case included). Must stay false until the game is settled.
    function keptReadable(uint256 id) external view returns (bool) {
        Game storage g = games[id];
        if (g.phase == Phase.None) return false;
        for (uint256 i = 0; i < BankerMath.CASES; i++) {
            if (g.openedMask & (1 << i) == 0 && FHE.isAllowed(g.value[i], g.player)) return true;
        }
        return false;
    }

    function getAudit(uint256 id) external view returns (Audit memory) {
        return audits[id];
    }

    /// keccak256(abi.encode(TABLE, HI_PCT, LO_PCT, LIE_FEE_PCT)); also printed in the README.
    function tableHash() external pure returns (bytes32) {
        return BankerMath.tableHash();
    }

    // ------------------------------------------------------------------ internals

    function _own(uint256 id) internal view returns (Game storage g) {
        g = games[id];
        if (g.player != msg.sender) revert NotYourGame();
    }

    function _offerRound(Game storage g) internal view returns (uint8) {
        if (g.phase < Phase.Offer1 || g.phase > Phase.Offer3) revert WrongPhase(g.phase);
        return uint8(g.phase) - uint8(Phase.Offer1);
    }

    function _offerOrSealed(Game storage g) internal view {
        if (g.phase < Phase.Sealed || g.phase > Phase.Offer3) revert WrongPhase(g.phase);
    }

    /// Compare-and-swap on encrypted values.
    function _cswap(euint64 a, euint64 b) internal returns (euint64 lo, euint64 hi) {
        ebool s = FHE.lt(a, b);
        lo = FHE.select(s, a, b);
        hi = FHE.select(s, b, a);
    }

    /// Uniform shuffle: each prize gets a random 32-bit key in its high half ((rand64 << 32) keeps the low
    /// 32 bits of the draw, which are uniform), then a fixed 19-comparator Batcher network (depth 6) sorts by
    /// key. Compare-and-swap only moves values, so the result is always a permutation of the table; the low
    /// halves are distinct prizes, so there are no ties. Then 3 bluff bits, each true with P = 1/4
    /// (randEuint8(4) is uniform on 0..3; 4 is a power of two, so there is no modulo bias).
    function _seal(uint256 id, Game storage g) internal {
        euint64[8] memory p;
        for (uint256 i = 0; i < BankerMath.CASES; i++) {
            p[i] = FHE.or(FHE.shl(FHE.randEuint64(), uint8(32)), BankerMath.prize(i));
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
        for (uint256 i = 0; i < BankerMath.CASES; i++) {
            g.value[i] = FHE.and(p[i], uint64(0xFFFFFFFF));
            FHE.allowThis(g.value[i]);
            vh[i] = FHE.toBytes32(g.value[i]);
        }
        bytes32[3] memory bh;
        for (uint256 r = 0; r < BankerMath.ROUNDS; r++) {
            g.bluff[r] = FHE.eq(FHE.randEuint8(4), uint8(0));
            FHE.allowThis(g.bluff[r]);
            bh[r] = FHE.toBytes32(g.bluff[r]);
        }
        emit Dealt(id, g.player, vh, bh);
    }

    /// Opens `cases` for the player and computes the banker's offer for round r (0-based) under encryption
    /// (EncryptedBanker.offer: high = kept * n > sum; signal = high XOR bluff[r]; pct = signal ? HI : LO).
    function _openRound(uint256 id, Game storage g, uint8[] calldata cases, uint8 r) internal {
        uint256 want = BankerMath.opens(r);
        if (cases.length != want) revert WrongCaseCount(want, cases.length);

        euint64 s = r == 0 ? FHE.asEuint64(BankerMath.TOTAL) : g.sum;
        bytes32[] memory vh = new bytes32[](cases.length);
        uint8 mask = g.openedMask;
        for (uint256 i = 0; i < cases.length; i++) {
            uint8 c = cases[i];
            if (c >= BankerMath.CASES || c == g.kept || mask & (uint8(1) << c) != 0) revert BadCase(c);
            mask |= uint8(1) << c;
            s = FHE.sub(s, g.value[c]);
            FHE.allow(g.value[c], g.player);
            vh[i] = FHE.toBytes32(g.value[c]);
        }
        g.roundMask[r] = mask ^ g.openedMask;
        g.openedMask = mask;

        euint64 o = EncryptedBanker.offer(g.value[g.kept], s, BankerMath.CASES - _popcount(mask), g.bluff[r], r);

        FHE.allowThis(s);
        FHE.allowThis(o);
        FHE.allow(o, g.player);
        g.sum = s;
        g.offer[r] = o;
        g.phase = Phase(uint8(Phase.Offer1) + r);
        g.lastActionAt = uint40(block.timestamp);
        emit Opened(id, r + 1, cases, vh, FHE.toBytes32(o));
    }

    /// Pays `x` (minus the Lie Detector fee if used) in confidential cUSDT, then opens the board to everyone.
    function _settle(uint256 id, Game storage g, euint64 x, uint8 endRound) internal {
        euint64 owed = g.lieRound != 0 ? EncryptedBanker.afterFee(x) : x;
        euint64 sent = _pay(g.player, owed);
        FHE.allowThis(sent);
        FHE.allow(sent, g.player);
        FHE.makePubliclyDecryptable(sent);
        g.paid = sent;
        g.endRound = endRound;
        _close(g);
        emit Settled(id, endRound, FHE.toBytes32(x), FHE.toBytes32(sent), false);
    }

    function _forfeit(uint256 id) internal {
        Game storage g = games[id];
        g.forfeited = true;
        _close(g);
        _release(BankerMath.MAX_PRIZE);
        emit Settled(id, 0, bytes32(0), bytes32(0), true);
    }

    /// Board, bluffs become publicly decryptable; the game leaves play.
    function _close(Game storage g) internal {
        for (uint256 i = 0; i < BankerMath.CASES; i++) FHE.makePubliclyDecryptable(g.value[i]);
        for (uint256 r = 0; r < BankerMath.ROUNDS; r++) FHE.makePubliclyDecryptable(g.bluff[r]);
        g.phase = Phase.Settled;
        g.lastActionAt = uint40(block.timestamp);
        delete activeGame[g.player];
    }

    function _auditHandles(Game storage g) internal view returns (bytes32[] memory h) {
        h = new bytes32[](g.forfeited ? 11 : 12);
        for (uint256 i = 0; i < BankerMath.CASES; i++) h[i] = FHE.toBytes32(g.value[i]);
        for (uint256 r = 0; r < BankerMath.ROUNDS; r++) h[8 + r] = FHE.toBytes32(g.bluff[r]);
        if (!g.forfeited) h[11] = FHE.toBytes32(g.paid);
    }

    /// Re-runs the offers of every round played and the payout, on the audited clear values.
    function _recompute(Game storage g, Audit storage a) internal returns (uint64 expected) {
        uint64 sum = BankerMath.TOTAL;
        uint64 kept = a.value[g.kept];
        uint8 opened;
        for (uint256 r = 0; r < BankerMath.ROUNDS; r++) {
            uint8 m = g.roundMask[r];
            if (m == 0) break;
            for (uint256 i = 0; i < BankerMath.CASES; i++) {
                if (m & (1 << i) != 0) {
                    sum -= a.value[i];
                    opened++;
                }
            }
            a.offer[r] = BankerMath.offer(kept, sum, BankerMath.CASES - opened, a.bluff[r], r);
        }
        uint64 x = g.endRound == KEEP_CASE ? kept : a.offer[g.endRound - 1];
        expected = BankerMath.payout(x, g.lieRound != 0);
    }

    function _popcount(uint8 m) internal pure returns (uint8 c) {
        for (; m != 0; m &= m - 1) c++;
    }
}
