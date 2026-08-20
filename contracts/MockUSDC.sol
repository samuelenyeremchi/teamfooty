// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/// @title MockUSDC — Testnet USD Coin for TeamFooty
/// @notice Simple ERC-20 with 6 decimals (like real USDC).
///         Only the platform (owner) can mint and burn.
///         LOCAL / TEST ONLY. Production settles in USDG (Paxos-issued,
///         natively on Robinhood Chain), which we do not deploy or
///         control. This contract is retained purely as a stand-in for
///         local testing and any environment without a USDG deployment.
///         Never point NEXT_PUBLIC_USDG_CONTRACT at this on mainnet.
contract MockUSDC is ERC20, Ownable {
    uint8 private constant _DECIMALS = 6;

    constructor() ERC20("TeamFooty USD", "tfUSD") Ownable(msg.sender) {}

    function decimals() public pure override returns (uint8) {
        return _DECIMALS;
    }

    /// @notice Mint tokens to a user (faucet, rewards, etc.)
    /// @param to Recipient address
    /// @param amount Amount in smallest unit (1 USDC = 1_000_000)
    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    /// @notice Mint tokens to multiple users in one tx (batch faucet)
    /// @param recipients Array of addresses
    /// @param amounts Array of amounts
    function mintBatch(address[] calldata recipients, uint256[] calldata amounts) external onlyOwner {
        require(recipients.length == amounts.length, "Length mismatch");
        for (uint256 i = 0; i < recipients.length; i++) {
            _mint(recipients[i], amounts[i]);
        }
    }

    /// @notice Burn tokens from a user (admin only — for trade settlement)
    /// @param from Address to burn from
    /// @param amount Amount to burn
    function burnFrom(address from, uint256 amount) external onlyOwner {
        _burn(from, amount);
    }

    /// @notice Admin transfer — move tokens between users (trade settlement)
    /// @dev Bypasses allowance. Only owner can call.
    /// @param from Sender
    /// @param to Recipient
    /// @param amount Amount to transfer
    function adminTransfer(address from, address to, uint256 amount) external onlyOwner {
        _transfer(from, to, amount);
    }
}
