// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title TeamFooty Prize Pool
/// @notice Accumulates marketplace fees and distributes prizes
/// @dev 50% of 5% trade fee goes here (2.5% of each trade)
///      Transparent — anyone can verify total pool on-chain
///      ReentrancyGuard prevents re-entrant payout calls
contract TeamFootyPrizePool is Ownable, ReentrancyGuard {

    uint256 public totalPool;
    uint256 public groupStagePaid;
    uint256 public finalPaid;
    bool public groupStagePaidOut;
    bool public finalPaidOut;

    // Events
    event FeeReceived(uint256 amount, uint256 newTotal);
    event GroupStagePayout(address[] winners, uint256[] amounts, uint256 totalPaid);
    event FinalPayout(address[] winners, uint256[] amounts, uint256 totalPaid);

    constructor() Ownable(msg.sender) {}

    /// @notice Receive fees from marketplace trades
    receive() external payable {
        totalPool += msg.value;
        emit FeeReceived(msg.value, totalPool);
    }

    /// @notice Explicit deposit function
    function deposit() external payable {
        totalPool += msg.value;
        emit FeeReceived(msg.value, totalPool);
    }

    /// @notice Distribute 10% of pool after group stage ends
    /// @param winners Array of winner addresses
    /// @param amounts Array of ETH amounts per winner (must sum to 10% of pool)
    function payoutGroupStage(
        address[] calldata winners,
        uint256[] calldata amounts
    ) external onlyOwner nonReentrant {
        require(!groupStagePaidOut, "Group stage already paid");
        require(winners.length == amounts.length, "Length mismatch");
        require(winners.length > 0, "No winners");

        uint256 totalPaying = 0;
        for (uint256 i = 0; i < amounts.length; i++) {
            require(winners[i] != address(0), "Winner cannot be zero address");
            totalPaying += amounts[i];
        }

        // Must not exceed 10% of total pool
        require(totalPaying <= (totalPool * 10) / 100, "Exceeds 10% of pool");
        require(totalPaying <= address(this).balance, "Insufficient balance");

        // Checks-Effects-Interactions: update state BEFORE external calls
        groupStagePaid = totalPaying;
        groupStagePaidOut = true;

        for (uint256 i = 0; i < winners.length; i++) {
            (bool sent, ) = winners[i].call{value: amounts[i]}("");
            require(sent, "Transfer failed");
        }

        emit GroupStagePayout(winners, amounts, totalPaying);
    }

    /// @notice Distribute 90% of remaining pool after tournament final
    /// @param winners Array of winner addresses
    /// @param amounts Array of ETH amounts per winner
    function payoutFinal(
        address[] calldata winners,
        uint256[] calldata amounts
    ) external onlyOwner nonReentrant {
        require(!finalPaidOut, "Final already paid");
        require(winners.length == amounts.length, "Length mismatch");
        require(winners.length > 0, "No winners");

        uint256 remaining = totalPool - groupStagePaid;
        uint256 totalPaying = 0;
        for (uint256 i = 0; i < amounts.length; i++) {
            require(winners[i] != address(0), "Winner cannot be zero address");
            totalPaying += amounts[i];
        }

        // Must not exceed 90% of remaining pool
        require(totalPaying <= (remaining * 90) / 100, "Exceeds 90% of remaining");
        require(totalPaying <= address(this).balance, "Insufficient balance");

        // Checks-Effects-Interactions: update state BEFORE external calls
        finalPaid = totalPaying;
        finalPaidOut = true;

        for (uint256 i = 0; i < winners.length; i++) {
            (bool sent, ) = winners[i].call{value: amounts[i]}("");
            require(sent, "Transfer failed");
        }

        emit FinalPayout(winners, amounts, totalPaying);
    }

    /// @notice Withdraw leftover funds after both payouts (platform revenue)
    function withdrawRemaining() external onlyOwner nonReentrant {
        require(groupStagePaidOut && finalPaidOut, "Payouts not complete");
        uint256 remaining = address(this).balance;
        require(remaining > 0, "Nothing to withdraw");
        (bool sent, ) = owner().call{value: remaining}("");
        require(sent, "Transfer failed");
    }

    /// @notice View current pool balance
    function poolBalance() external view returns (uint256) {
        return address(this).balance;
    }
}
