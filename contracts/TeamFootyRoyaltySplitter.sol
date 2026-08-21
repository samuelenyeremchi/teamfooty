// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title TeamFootyRoyaltySplitter
/// @notice EIP-2981 royalty recipient for TeamFootyCards. Splits every
///         royalty the same way the in-app marketplace splits its fee,
///         so a card trading off-platform funds the rewards pool
///         exactly as much as one trading in-app.
///
/// @dev ── Why this exists ──
///
///      The cards contract deployed with its royalty receiver set to
///      the DEPLOYER'S EOA. Every off-platform royalty would have
///      landed in a single hot key — nothing to the pool, nothing to
///      the treasury, and value accruing to the same key that holds
///      deploy rights.
///
///      ── Venue neutrality is the point ──
///
///      In-app, TeamFootyMarket takes 10% and splits it 90/10 to
///      pool/treasury: 9% of trade value to the pool, 1% to the
///      operator. This contract receives the 10% EIP-2981 royalty from
///      everywhere else and applies the identical 90/10.
///
///      The result is that we do not care where a card trades. That is
///      a deliberate product position: fighting secondary markets
///      costs liquidity, annoys exactly the users this is built for,
///      and — per OpenSea's own operator-filter experiment — loses
///      anyway. Better to be paid the same either way and compete on
///      the experience.
///
///      ── No owner ──
///
///      Nothing here is configurable and there is no admin. The
///      recipients and the split are immutable, and `release` is
///      permissionless: anyone may push funds, and funds can only go
///      to the two addresses fixed at construction. A caller cannot
///      redirect a single unit.
///
///      That is a deliberate trade against flexibility. If a recipient
///      is ever wrong, the fix is to deploy a new splitter and repoint
///      `TeamFootyCards.setRoyalty` — one owner-only call on a
///      contract that already has an owner. Adding a second admin
///      surface here would buy nothing and widen the trust surface.
///
///      ── One token settles, everything else passes through ──
///
///      TeamFootyRewardsPool settles in ONE token. `settleCycle`
///      snapshots `token.balanceOf(this)`, so anything else sent there
///      is invisible to allocation and claims.
///
///      Royalties do not respect that. EIP-2981 pays in whatever
///      currency the sale used, and a marketplace's currency setting
///      can change without asking us. So:
///
///        USDG        → split on-chain, pool's share goes straight in
///        everything  → 100% to treasury, with an event recording what
///        else          the pool is owed, to be converted and forwarded
///
///      Sending ETH to the pool instead would be worse, not better: it
///      would sit there undistributable. An off-chain conversion with
///      an on-chain receipt beats an on-chain transfer that strands
///      the money.
contract TeamFootyRoyaltySplitter is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant BPS_DENOMINATOR = 10_000;

    /// @notice The token the rewards pool settles in. Only this one is
    ///         split on-chain; see the module note.
    IERC20 public immutable settlementToken;

    /// @notice TeamFootyRewardsPool. Accepts raw transfers — funding it
    ///         needs no call, which is why the pool share can be a
    ///         plain `safeTransfer`.
    address public immutable rewardsPool;

    /// @notice Platform treasury. Receives its share, plus the whole of
    ///         any asset that is not the settlement token.
    address public immutable treasury;

    /// @notice Pool's share of a royalty, in basis points. 9000 to
    ///         mirror TeamFootyMarket's fee split exactly.
    uint16 public immutable poolShareBps;

    event RoyaltySplit(uint256 poolAmount, uint256 treasuryAmount);
    /// @notice A non-settlement asset was forwarded whole to the
    ///         treasury. `poolOwed` is what the pool is due once it has
    ///         been converted — the on-chain receipt for an off-chain
    ///         obligation.
    event ForeignAssetForwarded(address indexed asset, uint256 amount, uint256 poolOwed);
    event NativeForwarded(uint256 amount, uint256 poolOwed);

    constructor(
        IERC20 _settlementToken,
        address _rewardsPool,
        address _treasury,
        uint16 _poolShareBps
    ) {
        require(address(_settlementToken) != address(0), "Token cannot be zero address");
        require(_rewardsPool != address(0), "Pool cannot be zero address");
        require(_treasury != address(0), "Treasury cannot be zero address");
        require(_poolShareBps <= BPS_DENOMINATOR, "Pool share above 100%");

        settlementToken = _settlementToken;
        rewardsPool = _rewardsPool;
        treasury = _treasury;
        poolShareBps = _poolShareBps;
    }

    /// @notice Accept native ETH. Without this, a royalty denominated
    ///         in ETH reverts — and takes the sale that sent it with
    ///         it. We do not break other people's trades over our own
    ///         accounting preferences.
    receive() external payable {}

    /// @notice Split the settlement-token balance and push both shares.
    /// @dev Permissionless. The recipients are immutable, so the worst
    ///      a caller can do is pay gas to move our money to our own
    ///      addresses. Truncation dust stays for the next release
    ///      rather than being assigned arbitrarily.
    function release() external nonReentrant {
        uint256 balance = settlementToken.balanceOf(address(this));
        require(balance > 0, "Nothing to release");

        uint256 poolAmount = (balance * poolShareBps) / BPS_DENOMINATOR;
        uint256 treasuryAmount = balance - poolAmount;

        if (poolAmount > 0) settlementToken.safeTransfer(rewardsPool, poolAmount);
        if (treasuryAmount > 0) settlementToken.safeTransfer(treasury, treasuryAmount);

        emit RoyaltySplit(poolAmount, treasuryAmount);
    }

    /// @notice Forward a non-settlement ERC-20 to the treasury whole,
    ///         recording what the pool is owed once converted.
    /// @dev Rejects the settlement token so this can never become a
    ///      second, unsplit path for the asset `release` exists to
    ///      split — that would route the pool's 90% to the treasury.
    function releaseForeignToken(address asset) external nonReentrant {
        require(asset != address(settlementToken), "Use release() for the settlement token");
        require(asset != address(0), "Zero asset");

        uint256 amount = IERC20(asset).balanceOf(address(this));
        require(amount > 0, "No balance of that asset");

        uint256 poolOwed = (amount * poolShareBps) / BPS_DENOMINATOR;
        IERC20(asset).safeTransfer(treasury, amount);
        emit ForeignAssetForwarded(asset, amount, poolOwed);
    }

    /// @notice Forward native ETH to the treasury whole, recording what
    ///         the pool is owed once converted.
    function releaseNative() external nonReentrant {
        uint256 amount = address(this).balance;
        require(amount > 0, "No native balance");

        uint256 poolOwed = (amount * poolShareBps) / BPS_DENOMINATOR;
        (bool ok, ) = treasury.call{value: amount}("");
        require(ok, "Native transfer failed");
        emit NativeForwarded(amount, poolOwed);
    }

    /// @notice Settlement-token balance awaiting release.
    function pending() external view returns (uint256) {
        return settlementToken.balanceOf(address(this));
    }
}
