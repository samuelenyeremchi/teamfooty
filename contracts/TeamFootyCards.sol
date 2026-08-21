// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/Strings.sol";

/// @title TeamFooty Player Cards
/// @notice ERC-1155 player cards. One token id per player, hard-capped
///         supply per player, minted by the platform and owned outright
///         by users.
///
/// @dev ── What changed, and why it matters ──
///
///      The previous version had `adminTransfer` and
///      `adminBatchTransfer`: owner-only functions that moved tokens out
///      of any address without approval. That was workable when every
///      wallet was a custodial embedded wallet and the assets were
///      testnet play-money — the platform was effectively the custodian
///      already.
///
///      It is not workable now. Users bring their own wallets and pay
///      real money, and an owner who can seize any card at any time is
///      both a permanent honeypot for the admin key and a reason for
///      anyone who reads the contract not to buy. Both functions are
///      gone. Transfers happen through standard ERC-1155 approvals: a
///      user approves the marketplace contract, and the marketplace
///      moves the card as part of an atomic swap it cannot complete
///      without paying them.
///
///      Supply is permanent. `registerPlayer` rejects re-registration,
///      so a player's cap can never be raised after the fact — which is
///      what makes the scarcity claim checkable rather than a promise.
///      Registration is deliberately callable in waves so players can
///      enter circulation over the season.
///
///      Burning reduces circulating supply without freeing headroom:
///      `totalMinted` only ever increases. A burned card is destroyed
///      supply, not a slot for someone else. That makes the economy
///      deflationary by default.
contract TeamFootyCards is ERC1155, Ownable2Step, Pausable {
    using Strings for uint256;

    string public name = "TeamFooty Player Cards";
    string public symbol = "TFC";

    // ── Supply ──

    /// @notice Max copies that can ever exist of a player. Immutable
    ///         once registered.
    mapping(uint256 => uint256) public maxSupply;
    /// @notice Copies minted so far. Never decreases — burning destroys
    ///         supply rather than freeing it.
    mapping(uint256 => uint256) public totalMinted;
    /// @notice Whether a token id has been registered.
    mapping(uint256 => bool) public playerExists;

    /// @notice Addresses allowed to mint. The pack-sale backend holds
    ///         one; the owner grants and revokes.
    /// @dev Separated from ownership so the hot key that mints packs is
    ///      not the same key that can pause the contract or change the
    ///      metadata URI.
    mapping(address => bool) public minters;

    uint256 public totalPacksMinted;

    string private _baseURI;

    // ── Events ──

    event PlayerRegistered(uint256 indexed tokenId, uint256 maxSupply);
    event PackMinted(address indexed to, uint256[] tokenIds);
    event MinterSet(address indexed account, bool allowed);
    event BaseURISet(string uri);

    modifier onlyMinter() {
        require(minters[msg.sender] || msg.sender == owner(), "Not a minter");
        _;
    }

    /// @param baseURI Metadata base URI.
    /// @param royaltyReceiverAddr EIP-2981 royalty recipient. Set at
    ///        deploy so royalties can never accrue to address(0).
    constructor(string memory baseURI, address royaltyReceiverAddr)
        ERC1155(baseURI)
        Ownable(msg.sender)
    {
        require(royaltyReceiverAddr != address(0), "Royalty receiver cannot be zero address");
        _baseURI = baseURI;
        royaltyReceiver = royaltyReceiverAddr;
    }

    // ── Registration ──

    /// @notice Register a player with a permanent supply cap.
    /// @dev Reverts on re-registration. A cap that could be raised later
    ///      would make every scarcity claim unverifiable.
    function registerPlayer(uint256 tokenId, uint256 supply) public onlyOwner {
        require(!playerExists[tokenId], "Player already registered");
        require(supply > 0, "Supply must be > 0");
        playerExists[tokenId] = true;
        maxSupply[tokenId] = supply;
        emit PlayerRegistered(tokenId, supply);
    }

    /// @notice Register a wave of players in one transaction.
    /// @dev Players are released over the season rather than all at
    ///      once, so this is called repeatedly — not just at deploy.
    function registerPlayers(uint256[] calldata tokenIds, uint256[] calldata supplies) external onlyOwner {
        require(tokenIds.length == supplies.length, "Length mismatch");
        for (uint256 i = 0; i < tokenIds.length; i++) {
            registerPlayer(tokenIds[i], supplies[i]);
        }
    }

    // ── Minting ──

    /// @notice Grant or revoke minting rights.
    function setMinter(address account, bool allowed) external onlyOwner {
        require(account != address(0), "Zero address");
        minters[account] = allowed;
        emit MinterSet(account, allowed);
    }

    /// @notice Mint a pack: one copy each of `tokenIds` to `to`.
    /// @dev No per-address claim limit here. Pack purchase rules
    ///      (one Starter per account, weekly booster caps) are policy
    ///      that changes between seasons; encoding them in an immutable
    ///      contract would mean redeploying to change a shop rule. The
    ///      contract enforces the thing that must never bend — supply.
    function mintPack(address to, uint256[] calldata tokenIds) external onlyMinter whenNotPaused {
        require(to != address(0), "Zero address");
        require(tokenIds.length > 0, "Empty pack");

        uint256[] memory amounts = new uint256[](tokenIds.length);
        for (uint256 i = 0; i < tokenIds.length; i++) {
            uint256 id = tokenIds[i];
            require(playerExists[id], "Player not registered");
            require(totalMinted[id] < maxSupply[id], "Player supply exhausted");
            amounts[i] = 1;
            totalMinted[id]++;
        }

        totalPacksMinted++;
        _mintBatch(to, tokenIds, amounts, "");
        emit PackMinted(to, tokenIds);
    }

    /// @notice Mint specific copies. For replacements and support
    ///         remediation — still bound by the supply cap.
    function mint(address to, uint256 tokenId, uint256 amount) external onlyMinter whenNotPaused {
        require(to != address(0), "Zero address");
        require(playerExists[tokenId], "Player not registered");
        require(totalMinted[tokenId] + amount <= maxSupply[tokenId], "Would exceed supply");
        totalMinted[tokenId] += amount;
        _mint(to, tokenId, amount, "");
    }

    // ── Burning ──

    /// @notice Burn your own cards. Used by the Forge mechanic.
    /// @dev Deliberately does NOT decrement `totalMinted`: burning
    ///      destroys supply permanently rather than freeing a slot for
    ///      someone else to mint into.
    function burn(uint256 tokenId, uint256 amount) external {
        _burn(msg.sender, tokenId, amount);
    }

    function burnBatch(uint256[] calldata tokenIds, uint256[] calldata amounts) external {
        _burnBatch(msg.sender, tokenIds, amounts);
    }

    // ── Ownership safety ──

    /// @notice Disable Ownable.renounceOwnership.
    ///
    /// @dev Renouncing this contract is the single most destructive
    ///      call available on it, and it is one transaction with no
    ///      confirmation step. Ownable2Step protects a TRANSFER — the
    ///      new owner must accept — but renouncing has no counterparty
    ///      to accept, so the two-step pattern doesn't cover it.
    ///
    ///      What an owner-less TeamFootyCards means:
    ///
    ///        - `registerPlayer` is owner-only, and registration is how
    ///          players enter circulation across the season. No owner,
    ///          no new players, ever. The drip stops permanently.
    ///        - `setMinter` is owner-only, so a compromised minting key
    ///          could never be revoked.
    ///        - `unpause` is owner-only. Pause then renounce — in
    ///          either order, by accident or by a compromised key — and
    ///          every card ever minted is frozen in its holder's wallet
    ///          forever. No transfer, no sale, no burn. The assets stay
    ///          real and become permanently immovable.
    ///        - `setRoyalty` is owner-only, so the royalty recipient
    ///          could never be repointed if the splitter needed
    ///          replacing.
    ///
    ///      Ownership still moves, through transferOwnership +
    ///      acceptOwnership. It just cannot go nowhere.
    function renounceOwnership() public pure override {
        revert("renounce disabled");
    }

    // ── Emergency pause ──

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @dev Blocks mints, burns and transfers while paused.
    function _update(
        address from,
        address to,
        uint256[] memory ids,
        uint256[] memory values
    ) internal override whenNotPaused {
        super._update(from, to, ids, values);
    }

    // ── Metadata ──

    function uri(uint256 tokenId) public view override returns (string memory) {
        return string(abi.encodePacked(_baseURI, tokenId.toString(), ".json"));
    }

    function setBaseURI(string memory newURI) external onlyOwner {
        _baseURI = newURI;
        emit BaseURISet(newURI);
        emit URI(newURI, 0);
    }

    // ── Views ──

    function remainingSupply(uint256 tokenId) external view returns (uint256) {
        if (!playerExists[tokenId]) return 0;
        return maxSupply[tokenId] - totalMinted[tokenId];
    }

    /// @notice True once every copy of a player has been minted. Sold-out
    ///         players drop out of pack pools permanently.
    function isSoldOut(uint256 tokenId) external view returns (bool) {
        return playerExists[tokenId] && totalMinted[tokenId] >= maxSupply[tokenId];
    }

    // ── Royalties (EIP-2981) ──

    address public royaltyReceiver;
    /// @dev 10%, the ceiling. Royalties are honored voluntarily by
    ///      marketplaces (see royaltyInfo below), so there is no
    ///      reason to ask for less than the maximum the contract
    ///      permits — a marketplace that ignores 10% would have
    ///      ignored 5%.
    uint96 public royaltyBps = 1000; // 10%

    /// @dev Capped at 10% so a compromised or careless owner cannot make
    ///      secondary sales uneconomic.
    function setRoyalty(address receiver, uint96 bps) external onlyOwner {
        require(receiver != address(0), "Receiver cannot be zero address");
        require(bps <= 1000, "Max 10%");
        royaltyReceiver = receiver;
        royaltyBps = bps;
    }

    function royaltyInfo(uint256, uint256 salePrice) external view returns (address, uint256) {
        return (royaltyReceiver, (salePrice * royaltyBps) / 10000);
    }

    function supportsInterface(bytes4 interfaceId) public view override returns (bool) {
        // EIP-2981 = 0x2a55205a
        return interfaceId == 0x2a55205a || super.supportsInterface(interfaceId);
    }
}
