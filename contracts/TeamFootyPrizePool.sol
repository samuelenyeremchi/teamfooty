// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title TeamFooty Prize Pool — merkle-claim USDC escrow
/// @notice Holds USDC (or any ERC-20) accumulated from marketplace fees
///         and pays out at season end via a multi-sig-published merkle
///         distribution. Users claim individually with a merkle proof
///         (pull-pattern), so a single tx posts the entire payout for
///         arbitrarily many recipients and gas is paid by the claimants.
///
/// @dev Trust model:
///         - `owner` should be a Gnosis Safe multi-sig, NOT an EOA.
///         - Anyone can deposit. Only owner can publish a distribution
///           (`setMerkleRoot`). Only addresses in the merkle tree can
///           withdraw, and only after `seasonEndTimestamp`.
///         - Cumulative-amount leaves let the owner amend a published
///           root (e.g. fix a data error) without resetting prior claims:
///           a claimant who already withdrew $X under the old root can
///           withdraw the *difference* under the new one.
///         - Escape hatch: 30-day timelock on `executeRescue`, used only
///           if the contract is bricked or the protocol shuts down.
///
/// @dev Leaf format: `keccak256(abi.encodePacked(claimant, cumulativeAmount))`.
///      Use OpenZeppelin's `MerkleProof.verify` semantics — pre-sort
///      sibling hashes when building the tree off-chain.
contract TeamFootyPrizePool is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice The ERC-20 token held + paid out by this pool.
    IERC20 public immutable token;

    /// @notice Earliest timestamp at which any payout can be claimed.
    /// Trustless commitment: not a single token leaves before this.
    uint256 public immutable seasonEndTimestamp;

    /// @notice Current distribution merkle root. Each leaf is
    ///         keccak256(abi.encodePacked(claimant, cumulativeAmount)).
    ///         `bytes32(0)` means no distribution is published yet.
    bytes32 public merkleRoot;

    /// @notice Cumulative tokens already claimed by each address.
    /// Diffed against the leaf's cumulative amount to compute the
    /// outstanding payable on each claim — makes amended roots safe.
    mapping(address => uint256) public claimedByAddress;

    /// @notice Lifetime total deposits credited via `deposit()`.
    /// Audit-only — ground truth is `token.balanceOf(address(this))`.
    uint256 public totalDeposited;

    /// @notice Lifetime total claimed across all recipients.
    uint256 public totalClaimed;

    // ───── Escape hatch (30-day timelock) ─────

    /// @notice Block.timestamp at which a rescue was proposed; 0 = none pending.
    uint256 public rescueProposedAt;

    /// @notice Mandatory delay between proposing and executing a rescue.
    uint256 public constant RESCUE_DELAY = 30 days;

    // ───── Events ─────
    event Deposited(address indexed from, uint256 amount, uint256 newTotalDeposited);
    event MerkleRootSet(bytes32 indexed root);
    event Claimed(address indexed claimant, uint256 amount, uint256 cumulative);
    event RescueProposed(uint256 effectiveAt);
    event RescueCancelled();
    event Rescued(address indexed to, uint256 amount);

    /// @param _token The ERC-20 token held + paid out (USDC).
    /// @param _seasonEndTimestamp Earliest UNIX timestamp at which claims are allowed.
    /// @param _owner Initial owner — must be a multi-sig (e.g. Safe).
    constructor(IERC20 _token, uint256 _seasonEndTimestamp, address _owner) Ownable(_owner) {
        require(address(_token) != address(0), "Token cannot be zero address");
        require(_owner != address(0), "Owner cannot be zero address");
        require(_seasonEndTimestamp > block.timestamp, "Season end must be in the future");
        token = _token;
        seasonEndTimestamp = _seasonEndTimestamp;
    }

    // ───── Deposits (open to anyone) ─────

    /// @notice Deposit ERC-20 into the pool. Caller must have approved this
    ///         contract for at least `amount` beforehand.
    /// @dev Untrusted callers can deposit; anti-spam is implicit (ERC-20
    ///      transfers cost gas + tokens).
    function deposit(uint256 amount) external {
        require(amount > 0, "Amount must be positive");
        token.safeTransferFrom(msg.sender, address(this), amount);
        totalDeposited += amount;
        emit Deposited(msg.sender, amount, totalDeposited);
    }

    // ───── Distribution (owner-only — i.e. Safe-only) ─────

    /// @notice Publish or amend the distribution merkle root.
    /// @dev Each leaf is `keccak256(abi.encodePacked(address, uint256))`
    ///      where the uint256 is the *cumulative* lifetime amount that
    ///      address is owed under this root. Diff-claim semantics keep
    ///      prior partial claims valid against amended roots.
    function setMerkleRoot(bytes32 _root) external onlyOwner {
        merkleRoot = _root;
        emit MerkleRootSet(_root);
    }

    // ───── Claims (pull-pattern) ─────

    /// @notice Claim outstanding tokens against the active merkle root.
    /// @param cumulative Lifetime amount the caller is entitled to under the
    ///                   current `merkleRoot`. Must match the leaf the proof
    ///                   was generated for.
    /// @param proof Merkle proof for `keccak256(abi.encodePacked(msg.sender, cumulative))`.
    function claim(uint256 cumulative, bytes32[] calldata proof) external nonReentrant {
        require(block.timestamp >= seasonEndTimestamp, "Season not ended");
        require(merkleRoot != bytes32(0), "Distribution not set");
        require(cumulative > 0, "Cumulative must be positive");

        bytes32 leaf = keccak256(abi.encodePacked(msg.sender, cumulative));
        require(MerkleProof.verify(proof, merkleRoot, leaf), "Invalid proof");

        uint256 alreadyClaimed = claimedByAddress[msg.sender];
        require(cumulative > alreadyClaimed, "Nothing new to claim");

        uint256 owed = cumulative - alreadyClaimed;
        claimedByAddress[msg.sender] = cumulative;
        totalClaimed += owed;

        token.safeTransfer(msg.sender, owed);
        emit Claimed(msg.sender, owed, cumulative);
    }

    // ───── Escape hatch ─────

    /// @notice Owner begins the 30-day countdown to rescue all funds.
    /// @dev Used only if the contract is permanently unable to function
    ///      as intended (oracle data wrong, scoring corrupt, protocol
    ///      shutdown). Public proposal + delay gives users time to react.
    function proposeRescue() external onlyOwner {
        rescueProposedAt = block.timestamp;
        emit RescueProposed(block.timestamp + RESCUE_DELAY);
    }

    /// @notice Cancel a pending rescue (resets the timer).
    function cancelRescue() external onlyOwner {
        require(rescueProposedAt > 0, "Not proposed");
        rescueProposedAt = 0;
        emit RescueCancelled();
    }

    /// @notice After RESCUE_DELAY has elapsed since `proposeRescue`, the
    ///         owner can sweep the contract's full token balance to `to`.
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
    function unclaimedFor(address claimant, uint256 cumulative) external view returns (uint256) {
        uint256 already = claimedByAddress[claimant];
        return cumulative > already ? cumulative - already : 0;
    }
}
