// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/Strings.sol";

/// @title TeamFooty Player Cards
/// @notice ERC-1155 contract for World Cup 2026 fantasy football player cards
/// @dev Each token ID represents a unique player. Supply is capped per player.
///      Only the platform (owner) can mint. Users trade freely.
///      Pausable: owner can freeze all transfers in an emergency.
contract TeamFootyCards is ERC1155, Ownable, Pausable {
    using Strings for uint256;

    string public name = "TeamFooty: World Cup 2026";
    string public symbol = "TF26";

    // Player supply tracking
    mapping(uint256 => uint256) public maxSupply;      // tokenId => max copies
    mapping(uint256 => uint256) public totalMinted;    // tokenId => minted so far
    mapping(uint256 => bool) public playerExists;      // tokenId => registered

    // Pack tracking
    mapping(address => bool) public hasClaimed;        // 1 free pack per user
    uint256 public totalPacksClaimed;

    // Base URI for metadata
    string private _baseURI;

    // Events
    event PlayerRegistered(uint256 indexed tokenId, uint256 maxSupply);
    event PackClaimed(address indexed user, uint256[] tokenIds, uint256[] amounts);
    event PackMinted(address indexed to, uint256[] tokenIds);

    /// @param baseURI Metadata base URI (IPFS or API endpoint)
    /// @param royaltyReceiverAddr Address that receives EIP-2981 royalties (should be PrizePool or treasury)
    constructor(string memory baseURI, address royaltyReceiverAddr) ERC1155(baseURI) Ownable(msg.sender) {
        _baseURI = baseURI;
        // Set royaltyReceiver at deploy time — avoids royalties going to address(0)
        require(royaltyReceiverAddr != address(0), "Royalty receiver cannot be zero address");
        royaltyReceiver = royaltyReceiverAddr;
    }

    // =========================================
    // ADMIN: Register players
    // =========================================

    /// @notice Register a player with a supply cap
    /// @param tokenId Unique ID for this player (maps to player data off-chain)
    /// @param supply Maximum number of copies (500 for Elite, 3000 for Standard, etc.)
    function registerPlayer(uint256 tokenId, uint256 supply) external onlyOwner {
        require(!playerExists[tokenId], "Player already registered");
        require(supply > 0, "Supply must be > 0");
        playerExists[tokenId] = true;
        maxSupply[tokenId] = supply;
        emit PlayerRegistered(tokenId, supply);
    }

    /// @notice Batch register multiple players
    function registerPlayers(uint256[] calldata tokenIds, uint256[] calldata supplies) external onlyOwner {
        require(tokenIds.length == supplies.length, "Length mismatch");
        for (uint256 i = 0; i < tokenIds.length; i++) {
            require(!playerExists[tokenIds[i]], "Player already registered");
            require(supplies[i] > 0, "Supply must be > 0");
            playerExists[tokenIds[i]] = true;
            maxSupply[tokenIds[i]] = supplies[i];
            emit PlayerRegistered(tokenIds[i], supplies[i]);
        }
    }

    // =========================================
    // ADMIN: Mint cards (called by platform)
    // =========================================

    /// @notice Mint a pack of cards to a user (platform calls this after pack generation)
    /// @param to User's wallet address
    /// @param tokenIds Array of player token IDs in the pack
    function mintPack(address to, uint256[] calldata tokenIds) external onlyOwner whenNotPaused {
        require(!hasClaimed[to], "Already claimed pack");

        uint256[] memory amounts = new uint256[](tokenIds.length);
        for (uint256 i = 0; i < tokenIds.length; i++) {
            require(playerExists[tokenIds[i]], "Player not registered");
            require(
                totalMinted[tokenIds[i]] < maxSupply[tokenIds[i]],
                "Player supply exhausted"
            );
            amounts[i] = 1; // 1 copy of each player per pack
            totalMinted[tokenIds[i]]++;
        }

        hasClaimed[to] = true;
        totalPacksClaimed++;

        _mintBatch(to, tokenIds, amounts, "");
        emit PackClaimed(to, tokenIds, amounts);
    }

    /// @notice Admin mint (for airdrops, replacements, burn mechanic rewards)
    function adminMint(address to, uint256 tokenId, uint256 amount) external onlyOwner whenNotPaused {
        require(playerExists[tokenId], "Player not registered");
        require(
            totalMinted[tokenId] + amount <= maxSupply[tokenId],
            "Would exceed supply"
        );
        totalMinted[tokenId] += amount;
        _mint(to, tokenId, amount, "");
    }

    /// @notice Admin transfer — move a card between users (marketplace trade settlement)
    /// @dev Bypasses approval check. Only owner (platform) can call.
    function adminTransfer(address from, address to, uint256 tokenId, uint256 amount) external onlyOwner whenNotPaused {
        _safeTransferFrom(from, to, tokenId, amount, "");
    }

    /// @notice Admin batch transfer — move multiple cards between users
    function adminBatchTransfer(address from, address to, uint256[] calldata tokenIds, uint256[] calldata amounts) external onlyOwner whenNotPaused {
        _safeBatchTransferFrom(from, to, tokenIds, amounts, "");
    }

    // =========================================
    // EMERGENCY PAUSE
    // =========================================

    /// @notice Freeze all minting and transfers (emergency only)
    function pause() external onlyOwner {
        _pause();
    }

    /// @notice Resume normal operations
    function unpause() external onlyOwner {
        _unpause();
    }

    /// @dev Block all token transfers (mints, burns, safeTransferFrom) when paused
    function _update(
        address from,
        address to,
        uint256[] memory ids,
        uint256[] memory values
    ) internal override whenNotPaused {
        super._update(from, to, ids, values);
    }

    // =========================================
    // METADATA
    // =========================================

    function uri(uint256 tokenId) public view override returns (string memory) {
        return string(abi.encodePacked(_baseURI, tokenId.toString(), ".json"));
    }

    function setBaseURI(string memory newURI) external onlyOwner {
        _baseURI = newURI;
        emit URI(newURI, 0);
    }

    // =========================================
    // VIEWS
    // =========================================

    function remainingSupply(uint256 tokenId) external view returns (uint256) {
        if (!playerExists[tokenId]) return 0;
        return maxSupply[tokenId] - totalMinted[tokenId];
    }

    // =========================================
    // ROYALTIES (EIP-2981)
    // =========================================

    address public royaltyReceiver;
    uint96 public royaltyBps = 500; // 5% = 500 basis points

    function setRoyalty(address receiver, uint96 bps) external onlyOwner {
        require(receiver != address(0), "Receiver cannot be zero address");
        require(bps <= 1000, "Max 10%");
        royaltyReceiver = receiver;
        royaltyBps = bps;
    }

    function royaltyInfo(uint256, uint256 salePrice)
        external
        view
        returns (address, uint256)
    {
        uint256 royaltyAmount = (salePrice * royaltyBps) / 10000;
        return (royaltyReceiver, royaltyAmount);
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override
        returns (bool)
    {
        // EIP-2981 interface ID = 0x2a55205a
        return interfaceId == 0x2a55205a || super.supportsInterface(interfaceId);
    }
}
