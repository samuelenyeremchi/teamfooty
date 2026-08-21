// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title TeamFooty Marketplace
/// @notice Atomic card-for-USDG swaps with the fee split enforced
///         on-chain.
///
/// @dev ── Why this contract exists ──
///
///      Settlement used to be: the database flipped ownership, then a
///      backend job tried to make the chain agree by calling an
///      owner-only `adminTransfer` on the cards contract. Two problems.
///      The legs could diverge — a buyer could be debited while the card
///      transfer failed — leaving a reconciliation job to clean up real
///      money. And it only worked because the platform could move anyone's
///      tokens, which is not a property you can offer users who bring
///      their own wallets.
///
///      Here both legs are one transaction. The buyer's USDG and the
///      seller's card move together or neither moves. Nobody is trusted
///      with anyone's assets: the seller approves this contract for the
///      card, the buyer approves it for USDG, and the contract can only
///      ever pull both at once in the direction of a listing the seller
///      created.
///
///      ── Listings are escrow-free ──
///
///      Listing does not transfer the card here. The seller keeps it and
///      grants an approval, so a listed card is still theirs — visible in
///      their wallet, usable in their squad, and revocable by pulling the
///      approval. `buy` verifies ownership and approval at execution
///      time, so a listing whose backing disappeared simply fails rather
///      than settling against nothing.
///
///      This contract deliberately does NOT implement
///      ERC1155Receiver. It never needs to hold a card, and accepting
///      them would mean a card sent here by mistake is trapped forever.
///      Without a receiver, such a transfer reverts and the sender keeps
///      their card.
///
///      ── The fee ──
///
///      `feeBps` is settable but bounded by `MAX_FEE_BPS`, which is
///      immutable and set at deploy. Users can read the ceiling once and
///      know the fee can never exceed it. An unbounded mutable fee reads
///      as rug risk to anyone who checks, and this audience checks.
///
///      The seller bears the fee: the buyer pays the list price and the
///      seller receives price − fee.
contract TeamFootyMarket is Ownable2Step, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Settlement currency (USDG).
    IERC20 public immutable currency;
    /// @notice The cards contract this market trades.
    IERC1155 public immutable cards;

    /// @notice Hard ceiling on the fee, in basis points. Immutable — the
    ///         one number a buyer needs to trust that fees can't be
    ///         raised on them later.
    uint16 public immutable MAX_FEE_BPS;

    /// @notice Current fee, in basis points of the sale price.
    uint16 public feeBps;
    /// @notice Share of the fee routed to the rewards pool, in basis
    ///         points of the fee. The remainder goes to the treasury.
    uint16 public poolShareBps;

    /// @notice Rewards pool contract — receives its share of every fee.
    address public rewardsPool;
    /// @notice Platform treasury — receives the operator's share.
    address public treasury;

    uint16 public constant BPS_DENOMINATOR = 10_000;

    struct Listing {
        address seller;
        uint256 tokenId;
        uint256 amount;
        /// @dev Total price for the whole `amount`, not per unit.
        uint256 price;
        bool active;
    }

    /// @notice listingId => listing.
    mapping(uint256 => Listing) public listings;
    /// @notice Monotonic listing id. Never reused, so a cancelled or
    ///         filled listing id can't be resurrected against a stale
    ///         client.
    uint256 public nextListingId = 1;

    // ── Events ──

    event Listed(uint256 indexed listingId, address indexed seller, uint256 indexed tokenId, uint256 amount, uint256 price);
    event Cancelled(uint256 indexed listingId, address indexed seller);
    event Sold(
        uint256 indexed listingId,
        address indexed seller,
        address indexed buyer,
        uint256 tokenId,
        uint256 amount,
        uint256 price,
        uint256 sellerProceeds,
        uint256 poolFee,
        uint256 treasuryFee
    );
    event FeeUpdated(uint16 feeBps, uint16 poolShareBps);
    event RecipientsUpdated(address rewardsPool, address treasury);

    /// @param _currency        Settlement token (USDG).
    /// @param _cards           Cards contract.
    /// @param _rewardsPool     Rewards pool address.
    /// @param _treasury        Platform treasury. Should be a multi-sig.
    /// @param _maxFeeBps       Permanent fee ceiling. Choose carefully —
    ///                         it can never be raised.
    /// @param _feeBps          Starting fee.
    /// @param _poolShareBps    Starting split of the fee to the pool.
    /// @param _owner           Contract owner. Should be a multi-sig.
    constructor(
        IERC20 _currency,
        IERC1155 _cards,
        address _rewardsPool,
        address _treasury,
        uint16 _maxFeeBps,
        uint16 _feeBps,
        uint16 _poolShareBps,
        address _owner
    ) Ownable(_owner) {
        require(address(_currency) != address(0), "Currency cannot be zero address");
        require(address(_cards) != address(0), "Cards cannot be zero address");
        require(_maxFeeBps <= BPS_DENOMINATOR, "Max fee above 100%");
        require(_feeBps <= _maxFeeBps, "Fee above ceiling");
        require(_poolShareBps <= BPS_DENOMINATOR, "Pool share above 100%");

        currency = _currency;
        cards = _cards;
        MAX_FEE_BPS = _maxFeeBps;
        feeBps = _feeBps;
        poolShareBps = _poolShareBps;
        _setRecipients(_rewardsPool, _treasury);
    }

    // ── Listing ──

    /// @notice List cards for sale. The cards stay in your wallet; this
    ///         only records the offer.
    /// @dev Approval is checked here so a listing that could never fill
    ///      is rejected up front rather than failing at someone else's
    ///      buy attempt.
    function list(uint256 tokenId, uint256 amount, uint256 price) external whenNotPaused returns (uint256 listingId) {
        require(amount > 0, "Amount must be > 0");
        require(price > 0, "Price must be > 0");
        require(cards.balanceOf(msg.sender, tokenId) >= amount, "Insufficient balance");
        require(cards.isApprovedForAll(msg.sender, address(this)), "Market not approved");

        listingId = nextListingId++;
        listings[listingId] = Listing({
            seller: msg.sender,
            tokenId: tokenId,
            amount: amount,
            price: price,
            active: true
        });

        emit Listed(listingId, msg.sender, tokenId, amount, price);
        // Note: nothing stops a seller listing the same copy more than
        // once. Only the first can fill — the rest fail the balance
        // check in `buy` and can be greyed out via `isFillable`. This is
        // how every approval-based market behaves, and enforcing
        // uniqueness on-chain would cost more gas than the confusion is
        // worth.
    }

    /// @notice Withdraw a listing. Seller or owner — the latter so a
    ///         listing can be pulled during an incident without needing
    ///         the seller.
    function cancel(uint256 listingId) external {
        Listing storage l = listings[listingId];
        require(l.active, "Not active");
        require(msg.sender == l.seller || msg.sender == owner(), "Not seller");
        l.active = false;
        emit Cancelled(listingId, l.seller);
    }

    // ── Buying ──

    /// @notice Buy a listing. Card and payment move in one transaction.
    /// @param listingId  Listing to fill.
    /// @param maxPrice   Highest price the buyer will accept. Guards
    ///                   against a price that changed between the client
    ///                   reading the listing and the transaction landing.
    function buy(uint256 listingId, uint256 maxPrice) external nonReentrant whenNotPaused {
        Listing storage l = listings[listingId];
        require(l.active, "Not active");
        require(l.seller != msg.sender, "Cannot buy own listing");
        require(l.price <= maxPrice, "Price exceeds max");

        // Re-check the backing. A seller can transfer the card away or
        // revoke approval after listing; this is where that surfaces,
        // and it must revert rather than take payment for a card that
        // cannot be delivered.
        require(cards.balanceOf(l.seller, l.tokenId) >= l.amount, "Seller no longer holds card");
        require(cards.isApprovedForAll(l.seller, address(this)), "Seller approval revoked");

        uint256 price = l.price;
        uint256 tokenId = l.tokenId;
        uint256 amount = l.amount;
        address seller = l.seller;

        // Close the listing before moving anything — the reentrancy
        // guard already covers this, but a closed listing also means a
        // token with transfer hooks can't re-enter into a second fill.
        l.active = false;

        uint256 fee = (price * feeBps) / BPS_DENOMINATOR;
        uint256 poolFee = (fee * poolShareBps) / BPS_DENOMINATOR;
        uint256 treasuryFee = fee - poolFee;
        uint256 sellerProceeds = price - fee;

        // Payment legs, pulled from the buyer.
        currency.safeTransferFrom(msg.sender, seller, sellerProceeds);
        if (poolFee > 0) currency.safeTransferFrom(msg.sender, rewardsPool, poolFee);
        if (treasuryFee > 0) currency.safeTransferFrom(msg.sender, treasury, treasuryFee);

        // Card leg. Last, so any payment failure reverts before the card
        // moves — though as one transaction, either everything lands or
        // nothing does.
        cards.safeTransferFrom(seller, msg.sender, tokenId, amount, "");

        emit Sold(listingId, seller, msg.sender, tokenId, amount, price, sellerProceeds, poolFee, treasuryFee);
    }

    // ── Admin ──

    /// @notice Update the fee and its split.
    /// @dev Bounded by the immutable ceiling. This is the whole point of
    ///      MAX_FEE_BPS: the rate can be tuned down in response to thin
    ///      volume without users having to trust that it won't be tuned
    ///      up past a number they agreed to.
    function setFee(uint16 _feeBps, uint16 _poolShareBps) external onlyOwner {
        require(_feeBps <= MAX_FEE_BPS, "Fee above ceiling");
        require(_poolShareBps <= BPS_DENOMINATOR, "Pool share above 100%");
        feeBps = _feeBps;
        poolShareBps = _poolShareBps;
        emit FeeUpdated(_feeBps, _poolShareBps);
    }

    function setRecipients(address _rewardsPool, address _treasury) external onlyOwner {
        _setRecipients(_rewardsPool, _treasury);
    }

    function _setRecipients(address _rewardsPool, address _treasury) private {
        require(_rewardsPool != address(0), "Rewards pool cannot be zero address");
        require(_treasury != address(0), "Treasury cannot be zero address");
        rewardsPool = _rewardsPool;
        treasury = _treasury;
        emit RecipientsUpdated(_rewardsPool, _treasury);
    }

    // ── Ownership safety ──

    /// @notice Disable Ownable.renounceOwnership.
    ///
    /// @dev Same reasoning as TeamFootyCards. Ownable2Step guards a
    ///      transfer because the recipient must accept; renouncing has
    ///      no recipient, so it is one unconfirmed call.
    ///
    ///      An owner-less market cannot be unpaused, so pausing it for
    ///      an incident and then losing the owner would strand every
    ///      open listing — sellers keep custody of their cards, but the
    ///      only contract approved to move them stops working, and the
    ///      fee rate and recipients freeze wherever they happened to be.
    ///
    ///      Less catastrophic than the cards contract (a frozen market
    ///      is survivable; a frozen card is not) but there is no reason
    ///      to leave the door open.
    function renounceOwnership() public pure override {
        revert("renounce disabled");
    }

    /// @notice Halt listing and buying. Existing listings survive the
    ///         pause; they simply can't be filled until it lifts.
    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // ── Views ──

    /// @notice Break a price into its legs without executing anything.
    ///         The UI uses this so the number it shows a seller is the
    ///         contract's arithmetic, not a reimplementation of it.
    function quote(uint256 price)
        external
        view
        returns (uint256 sellerProceeds, uint256 poolFee, uint256 treasuryFee)
    {
        uint256 fee = (price * feeBps) / BPS_DENOMINATOR;
        poolFee = (fee * poolShareBps) / BPS_DENOMINATOR;
        treasuryFee = fee - poolFee;
        sellerProceeds = price - fee;
    }

    /// @notice Whether a listing would fill right now. Lets a client grey
    ///         out a listing whose seller moved the card or pulled their
    ///         approval, instead of offering a buy that will revert.
    function isFillable(uint256 listingId) external view returns (bool) {
        Listing memory l = listings[listingId];
        if (!l.active) return false;
        if (cards.balanceOf(l.seller, l.tokenId) < l.amount) return false;
        return cards.isApprovedForAll(l.seller, address(this));
    }
}
