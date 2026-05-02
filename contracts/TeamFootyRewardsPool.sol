// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title TeamFootyRewardsPool — single-pool, multi-cycle, multi-comp rewards escrow
/// @notice Receives the 5% rewards-fee slice from every marketplace trade and
///         pays out per-comp at the end of each cycle.
///
///         Per-trade flow (off-chain marketplace RPC):
///           buyer → seller (94%)
///           buyer → platform wallet (1%)
///           buyer → this contract (5%)        ← raw token transfer, no call
///
///         Per-cycle flow (multi-sig owner):
///           settleCycle(cycleId, compIds[], sharesBps[], roots[],
///                       platformShareBps, platformWallet)
///             → snapshots token.balanceOf(this) at call time
///             → allocates snapshot * sharesBps[i] / 10_000  to each comp
///             → transfers snapshot * platformShareBps / 10_000  to platformWallet
///             → publishes a merkle root per (cycleId, compId) for claims
///
///           sum(sharesBps) + platformShareBps must equal 10_000 (100%).
///
///         Per-user flow (permissionless in claimant):
///           claim(claimant, cycleId, compId, cumulative, proof)
///             → verifies the proof against the (cycleId, compId) root
///             → diff-claims against `claimed[claimant][cycleId][compId]`
///             → transfers the outstanding amount to `claimant`
///             Anyone (worker, friend, the user themselves) can call;
///             tokens always go to the entitled `claimant`. This is what
///             enables the auto-drop UX without abandoning real merkle
///             enforcement.
///
/// @dev WC2026 example call:
///         settleCycle(
///           "wc2026",
///           [vicentes, cristianos, lionels, lukas, ngolos, thibauts],
///           [3000,    1000,        1000,    1000, 1000,   1000],
///           [r1, r2, r3, r4, r5, r6],
///           2000,                       // Juninho's + Sergio's combined absorbed
///           platformWallet
///         )
///
/// @dev Trust model:
///         - `owner` MUST be a Gnosis Safe / multi-sig, NEVER an EOA.
///         - Anyone can fund the pool via raw token transfer (or `notifyDeposit`
///           for an event log). Only owner publishes settlements.
///         - Cumulative-amount leaves let owner amend a published root without
///           resetting prior claims (claimant who already withdrew $X under the
///           old root can withdraw the *difference* under the new one).
///         - sweepUnclaimed has a 90-day timelock after settlement to allow
///           late claimants. Recovered amounts go to the owner-provided
///           recipient (typically platform wallet).
///         - Escape hatch: 30-day timelock on `executeRescue` for full pool
///           sweep, used only if the contract is bricked or the protocol
///           shuts down.
///
/// @dev Leaf format: `keccak256(abi.encodePacked(claimant, cumulativeAmount))`.
///      Use OpenZeppelin's `MerkleProof.verify` semantics — pre-sort sibling
///      hashes when building the tree off-chain.
contract TeamFootyRewardsPool is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Total basis points = 100% (10_000 = 100.00%).
    uint256 public constant BPS_DENOMINATOR = 10_000;

    /// @notice The ERC-20 token held + paid out by this pool.
    IERC20 public immutable token;

    /// @notice Per (cycleId, compId) settlement record.
    struct CompAlloc {
        uint256 amount;        // tokens allocated to this comp in this cycle
        bytes32 merkleRoot;    // root for cumulative-leaf claims
        uint256 paidOut;       // running total of claims under this alloc
        uint64  settledAt;     // unix ts settleCycle was called
        bool    swept;         // true once unclaimed has been swept
    }
    /// @notice cycleId → compId → alloc.
    mapping(bytes32 => mapping(bytes32 => CompAlloc)) public allocs;

    /// @notice Cumulative tokens already claimed: claimant → cycleId → compId → cumulative.
    mapping(address => mapping(bytes32 => mapping(bytes32 => uint256))) public claimedByUser;

    /// @notice Lifetime totals (audit/UI helpers; ground truth is on-chain events).
    uint256 public lifetimePaidOut;
    uint256 public lifetimePlatformRouted;
    uint256 public lifetimeSwept;

    /// @notice Minimum delay between `settledAt` and a sweepUnclaimed call.
    uint256 public constant SWEEP_DELAY = 90 days;

    // ───── Escape hatch (30-day timelock) ─────
    uint256 public rescueProposedAt;
    uint256 public constant RESCUE_DELAY = 30 days;

    // ───── Events ─────
    event CycleSettled(
        bytes32 indexed cycleId,
        uint256 totalAllocated,
        uint256 platformRouted,
        address indexed platformWallet,
        uint256 settledAt
    );
    event CompAllocated(
        bytes32 indexed cycleId,
        bytes32 indexed compId,
        uint256 amount,
        bytes32 merkleRoot
    );
    /// @notice Emitted when an existing alloc's merkle root is replaced
    ///         via amendRoot. Distinct from CompAllocated so indexers
    ///         can tell a fresh settlement from a post-hoc fix.
    event RootAmended(
        bytes32 indexed cycleId,
        bytes32 indexed compId,
        bytes32 oldRoot,
        bytes32 newRoot
    );
    event Claimed(
        address indexed claimant,
        bytes32 indexed cycleId,
        bytes32 indexed compId,
        uint256 amount,
        uint256 cumulative
    );
    event Swept(
        bytes32 indexed cycleId,
        bytes32 indexed compId,
        address indexed to,
        uint256 amount
    );
    event RescueProposed(uint256 effectiveAt);
    event RescueCancelled();
    event Rescued(address indexed to, uint256 amount);

    /// @param _token The ERC-20 token held + paid out (USDC / MockUSDC).
    /// @param _owner Initial owner — MUST be a multi-sig (e.g. Safe).
    constructor(IERC20 _token, address _owner) Ownable(_owner) {
        require(address(_token) != address(0), "Token cannot be zero address");
        require(_owner != address(0), "Owner cannot be zero address");
        token = _token;
    }

    // ───── Ownership safety ─────

    /// @notice Disable Ownable.renounceOwnership — the contract MUST
    ///         have an owner at all times (settle, amend, sweep,
    ///         rescue all gate on it). Renouncing would orphan it
    ///         permanently. Ownership transfers go through
    ///         Ownable2Step's transferOwnership + acceptOwnership
    ///         pattern so a typo in the new owner address can't
    ///         brick the contract.
    function renounceOwnership() public pure override {
        revert("renounce disabled");
    }

    // ───── Deposits ─────
    //
    // The marketplace RPC funds the pool via direct ERC-20 transfers
    // — no contract entry point needed. The pool's authoritative
    // balance is `token.balanceOf(this)`; a previous version exposed a
    // `notifyDeposit` helper but it was never called on the production
    // path (admin-controlled `adminTransfer` skips approve-then-deposit
    // entirely). The metric was misleading, so the entry point has
    // been removed. Lifetime totals are still emitted as events on
    // every settle / claim / sweep.

    // ───── Cycle settlement (owner / multi-sig only) ─────

    /// @notice Snapshot the current pool balance and split it across
    ///         the supplied comps + a platform overflow. Emits one
    ///         CompAllocated event per comp.
    /// @param  cycleId           Stable identifier for this settlement
    ///                            cycle (e.g. `keccak256("wc2026")`).
    /// @param  compIds           Comp identifiers (e.g. `keccak256("wc2026-vicentes")`).
    /// @param  sharesBps         Per-comp share, in basis points.
    /// @param  roots             Merkle roots, one per comp, same order.
    /// @param  platformShareBps  Bps of the snapshot routed to platformWallet
    ///                            immediately. Used during WC for the placeholder
    ///                            comps' (Juninho's, Sergio's) absorbed share.
    /// @param  platformWallet    Recipient of the platform overflow slice.
    ///
    /// Constraints:
    ///   - all four arrays must have equal length
    ///   - sum(sharesBps) + platformShareBps must equal 10_000
    ///   - each (cycleId, compId) can only be settled once (prevents overwrite
    ///     of an existing alloc with a different snapshot — to amend a root,
    ///     use `amendRoot` below).
    function settleCycle(
        bytes32 cycleId,
        bytes32[] calldata compIds,
        uint256[] calldata sharesBps,
        bytes32[] calldata roots,
        uint256 platformShareBps,
        address platformWallet
    ) external onlyOwner nonReentrant {
        uint256 n = compIds.length;
        require(n > 0, "No comps supplied");
        // Cap on the loop bound so a typo can't push the tx past the
        // block gas limit. 64 leaves headroom for the 6 WC comps + 50%
        // expansion at S26/27 without becoming a runtime concern.
        require(n <= 64, "Too many comps");
        require(n == sharesBps.length, "sharesBps length mismatch");
        require(n == roots.length, "roots length mismatch");
        require(platformWallet != address(0) || platformShareBps == 0, "platformWallet required");

        // Validate share sum equals 100%.
        uint256 total = platformShareBps;
        for (uint256 i = 0; i < n; i++) {
            total += sharesBps[i];
        }
        require(total == BPS_DENOMINATOR, "Shares must sum to 10_000");

        // Snapshot current balance — that's what gets allocated.
        uint256 snapshot = token.balanceOf(address(this));
        require(snapshot > 0, "Nothing to settle");

        // Per-comp allocs.
        uint256 totalAllocated = 0;
        for (uint256 i = 0; i < n; i++) {
            CompAlloc storage existing = allocs[cycleId][compIds[i]];
            require(existing.settledAt == 0, "Comp already settled");

            uint256 amt = (snapshot * sharesBps[i]) / BPS_DENOMINATOR;
            existing.amount = amt;
            existing.merkleRoot = roots[i];
            existing.settledAt = uint64(block.timestamp);

            totalAllocated += amt;
            emit CompAllocated(cycleId, compIds[i], amt, roots[i]);
        }

        // Platform overflow — direct transfer, no claim.
        uint256 platformAmt = (snapshot * platformShareBps) / BPS_DENOMINATOR;
        if (platformAmt > 0) {
            lifetimePlatformRouted += platformAmt;
            token.safeTransfer(platformWallet, platformAmt);
        }

        emit CycleSettled(cycleId, totalAllocated, platformAmt, platformWallet, block.timestamp);
    }

    /// @notice Replace the merkle root for a (cycleId, compId) without
    ///         resetting prior claims. Cumulative-leaf semantics handle the
    ///         diff: a user who claimed $X under the old root can claim
    ///         (newCumulative - X) under the new root.
    /// @dev Used to fix scoring errors after settlement. Cannot change the
    ///      `amount` slot — distribution shape is fixed at settle time.
    function amendRoot(
        bytes32 cycleId,
        bytes32 compId,
        bytes32 newRoot
    ) external onlyOwner {
        CompAlloc storage a = allocs[cycleId][compId];
        require(a.settledAt != 0, "Not settled");
        require(!a.swept, "Already swept");
        bytes32 oldRoot = a.merkleRoot;
        a.merkleRoot = newRoot;
        emit RootAmended(cycleId, compId, oldRoot, newRoot);
    }

    // ───── Claims (permissionless in `claimant`) ─────

    /// @notice Claim outstanding tokens for `claimant` against the active
    ///         (cycleId, compId) root. Anyone may call — tokens go to
    ///         `claimant`, not `msg.sender`. Worker can drop earnings to
    ///         users without their signature.
    /// @param  claimant    Entitled address per the merkle leaf.
    /// @param  cycleId     Settlement cycle identifier.
    /// @param  compId      Competition identifier.
    /// @param  cumulative  Lifetime cumulative entitlement under the
    ///                      current root for `claimant`.
    /// @param  proof       Merkle proof for `keccak256(abi.encodePacked(claimant, cumulative))`.
    function claim(
        address claimant,
        bytes32 cycleId,
        bytes32 compId,
        uint256 cumulative,
        bytes32[] calldata proof
    ) external nonReentrant {
        require(claimant != address(0), "Zero claimant");
        require(cumulative > 0, "Cumulative must be positive");

        CompAlloc storage a = allocs[cycleId][compId];
        require(a.settledAt != 0, "Not settled");
        require(a.merkleRoot != bytes32(0), "Root unset");
        // Once an alloc has been swept, its remainder is gone from the
        // pool's balance. A late claim would otherwise pass the
        // paidOut + owed <= a.amount guard (which doesn't decrement
        // a.amount on sweep) and then revert opaquely on
        // safeTransfer's "insufficient balance". Reject up front with
        // a clear error so the caller knows the alloc is sealed.
        require(!a.swept, "Alloc swept");

        bytes32 leaf = keccak256(abi.encodePacked(claimant, cumulative));
        require(MerkleProof.verify(proof, a.merkleRoot, leaf), "Invalid proof");

        uint256 already = claimedByUser[claimant][cycleId][compId];
        require(cumulative > already, "Nothing new to claim");

        uint256 owed = cumulative - already;
        // Defensive cap: per-alloc paidOut + this owed must not exceed
        // the comp's allocation. With well-formed roots this is
        // unreachable; with a buggy off-chain tree it stops over-pay.
        require(a.paidOut + owed <= a.amount, "Exceeds allocation");

        claimedByUser[claimant][cycleId][compId] = cumulative;
        a.paidOut += owed;
        lifetimePaidOut += owed;

        token.safeTransfer(claimant, owed);
        emit Claimed(claimant, cycleId, compId, owed, cumulative);
    }

    // ───── Sweep unclaimed (90-day timelock per alloc) ─────

    /// @notice After SWEEP_DELAY has elapsed since a comp's settlement,
    ///         the owner can recover its unclaimed remainder to `to`.
    ///         Lets dormant entitlements (no wallet, etc.) cycle back
    ///         to the platform instead of locking forever.
    function sweepUnclaimed(
        bytes32 cycleId,
        bytes32 compId,
        address to
    ) external onlyOwner nonReentrant {
        require(to != address(0), "Recipient cannot be zero");
        CompAlloc storage a = allocs[cycleId][compId];
        require(a.settledAt != 0, "Not settled");
        require(!a.swept, "Already swept");
        require(block.timestamp >= uint256(a.settledAt) + SWEEP_DELAY, "Sweep delay not elapsed");

        uint256 remaining = a.amount - a.paidOut;
        a.swept = true;

        if (remaining > 0) {
            lifetimeSwept += remaining;
            token.safeTransfer(to, remaining);
        }
        emit Swept(cycleId, compId, to, remaining);
    }

    // ───── Escape hatch (30-day timelock) ─────

    /// @notice Owner begins the 30-day countdown to rescue all funds.
    ///         Used only if the contract is permanently unable to function
    ///         as intended. Public proposal + delay gives users time to react.
    function proposeRescue() external onlyOwner {
        rescueProposedAt = block.timestamp;
        emit RescueProposed(block.timestamp + RESCUE_DELAY);
    }

    function cancelRescue() external onlyOwner {
        require(rescueProposedAt > 0, "Not proposed");
        rescueProposedAt = 0;
        emit RescueCancelled();
    }

    function executeRescue(address to) external onlyOwner nonReentrant {
        require(rescueProposedAt > 0, "Not proposed");
        require(block.timestamp >= rescueProposedAt + RESCUE_DELAY, "Timelock not elapsed");
        require(to != address(0), "Recipient cannot be zero");

        rescueProposedAt = 0;
        uint256 sweepAmount = token.balanceOf(address(this));
        token.safeTransfer(to, sweepAmount);
        emit Rescued(to, sweepAmount);
    }

    // ───── Views ─────

    /// @notice Live token balance held by the contract.
    function balance() external view returns (uint256) {
        return token.balanceOf(address(this));
    }

    /// @notice Outstanding claimable for `claimant` given a leaf they hold a proof for.
    /// @dev View-only helper — does not verify the proof.
    function unclaimedFor(
        address claimant,
        bytes32 cycleId,
        bytes32 compId,
        uint256 cumulative
    ) external view returns (uint256) {
        uint256 already = claimedByUser[claimant][cycleId][compId];
        return cumulative > already ? cumulative - already : 0;
    }

    /// @notice Per-comp allocation details for a cycle.
    function compAlloc(
        bytes32 cycleId,
        bytes32 compId
    ) external view returns (
        uint256 amount,
        bytes32 merkleRoot,
        uint256 paidOut,
        uint64 settledAt,
        bool swept
    ) {
        CompAlloc storage a = allocs[cycleId][compId];
        return (a.amount, a.merkleRoot, a.paidOut, a.settledAt, a.swept);
    }
}
