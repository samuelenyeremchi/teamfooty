// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title MockERC20
/// @notice A stand-in for USDG in tests. TEST ONLY — never deployed.
///
/// @dev USDG is issued by Paxos and we hold no privileged role on it,
///      which is exactly why a mock is needed: there is no way to mint
///      test balances of the real thing.
///
///      Six decimals, matching USDG, because the fee arithmetic rounds
///      and an 18-decimal mock would hide the rounding entirely. The
///      dust test in TeamFootyMarket.test.ts only means something at
///      the real precision.
contract MockERC20 is ERC20 {
    uint8 private immutable _decimals;

    constructor(string memory name_, string memory symbol_, uint8 decimals_)
        ERC20(name_, symbol_)
    {
        _decimals = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
