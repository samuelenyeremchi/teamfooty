// Contract addresses and ABIs for on-chain interaction.
// Target chain is Robinhood Chain — see ACTIVE_CHAIN at the bottom.

export const CONTRACTS = {
  playerCards: {
    address: (process.env.NEXT_PUBLIC_CARDS_CONTRACT || "0xD37B7BbB31C5A9DC53fdd0e2FaD57C8276eB8746") as `0x${string}`,
    // Minimal ABI for frontend interactions
    abi: [
      // OpenZeppelin ERC-1155 custom errors (needed for viem to decode revert reasons)
      {
        name: "ERC1155InsufficientBalance",
        type: "error",
        inputs: [
          { name: "sender", type: "address" },
          { name: "balance", type: "uint256" },
          { name: "needed", type: "uint256" },
          { name: "tokenId", type: "uint256" },
        ],
      },
      {
        name: "ERC1155InvalidReceiver",
        type: "error",
        inputs: [{ name: "receiver", type: "address" }],
      },
      {
        name: "ERC1155InvalidSender",
        type: "error",
        inputs: [{ name: "sender", type: "address" }],
      },
      {
        name: "ERC1155MissingApprovalForAll",
        type: "error",
        inputs: [
          { name: "operator", type: "address" },
          { name: "owner", type: "address" },
        ],
      },
      {
        name: "OwnableUnauthorizedAccount",
        type: "error",
        inputs: [{ name: "account", type: "address" }],
      },
      {
        name: "OwnableInvalidOwner",
        type: "error",
        inputs: [{ name: "owner", type: "address" }],
      },
      {
        name: "EnforcedPause",
        type: "error",
        inputs: [],
      },
      {
        name: "ExpectedPause",
        type: "error",
        inputs: [],
      },
      {
        name: "hasClaimed",
        type: "function",
        stateMutability: "view",
        inputs: [{ name: "user", type: "address" }],
        outputs: [{ name: "", type: "bool" }],
      },
      {
        name: "totalPacksClaimed",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [{ name: "", type: "uint256" }],
      },
      {
        name: "remainingSupply",
        type: "function",
        stateMutability: "view",
        inputs: [{ name: "tokenId", type: "uint256" }],
        outputs: [{ name: "", type: "uint256" }],
      },
      {
        name: "balanceOf",
        type: "function",
        stateMutability: "view",
        inputs: [
          { name: "account", type: "address" },
          { name: "id", type: "uint256" },
        ],
        outputs: [{ name: "", type: "uint256" }],
      },
      {
        name: "uri",
        type: "function",
        stateMutability: "view",
        inputs: [{ name: "tokenId", type: "uint256" }],
        outputs: [{ name: "", type: "string" }],
      },
      {
        name: "royaltyInfo",
        type: "function",
        stateMutability: "view",
        inputs: [
          { name: "tokenId", type: "uint256" },
          { name: "salePrice", type: "uint256" },
        ],
        outputs: [
          { name: "receiver", type: "address" },
          { name: "royaltyAmount", type: "uint256" },
        ],
      },
      {
        name: "mintPack",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "to", type: "address" },
          { name: "tokenIds", type: "uint256[]" },
        ],
        outputs: [],
      },
      {
        name: "mint",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "to", type: "address" },
          { name: "tokenId", type: "uint256" },
          { name: "amount", type: "uint256" },
        ],
        outputs: [],
      },
      {
        name: "registerPlayers",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "tokenIds", type: "uint256[]" },
          { name: "supplies", type: "uint256[]" },
        ],
        outputs: [],
      },
      // adminTransfer / adminBatchTransfer are GONE from the contract.
      // They moved tokens out of any address without approval, which is
      // not a property users with their own wallets can be asked to
      // accept. Card movement goes through the marketplace escrow, or
      // through standard ERC-1155 transfers the holder signs.
      {
        name: "setApprovalForAll",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "operator", type: "address" },
          { name: "approved", type: "bool" },
        ],
        outputs: [],
      },
      {
        name: "isApprovedForAll",
        type: "function",
        stateMutability: "view",
        inputs: [
          { name: "account", type: "address" },
          { name: "operator", type: "address" },
        ],
        outputs: [{ name: "", type: "bool" }],
      },
      {
        name: "safeTransferFrom",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "from", type: "address" },
          { name: "to", type: "address" },
          { name: "id", type: "uint256" },
          { name: "amount", type: "uint256" },
          { name: "data", type: "bytes" },
        ],
        outputs: [],
      },
      {
        name: "isSoldOut",
        type: "function",
        stateMutability: "view",
        inputs: [{ name: "tokenId", type: "uint256" }],
        outputs: [{ name: "", type: "bool" }],
      },
      {
        name: "burn",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "tokenId", type: "uint256" },
          { name: "amount", type: "uint256" },
        ],
        outputs: [],
      },
    ] as const,
  },
  rewardsPool: {
    // TeamFootyRewardsPool — single-pool, multi-cycle, multi-comp escrow.
    // Receives the pool slice of every marketplace trade — 90% of the
    // 10% fee, so 9% of trade value — settles per-cycle into per-comp
    // merkle roots, pays out via
    // permissionless `claim(claimant, ...)` so a worker can drop earnings
    // to users without requiring their signature. owner() must be the
    // platform multi-sig.
    //
    // Deployed at NEXT_PUBLIC_REWARDS_POOL_CONTRACT. Replaces the
    // pre-pivot single-pool TeamFootyPrizePool (which still has its own
    // ABI exported below for back-compat with anything reading from the
    // old address).
    address: (process.env.NEXT_PUBLIC_REWARDS_POOL_CONTRACT || "0x0000000000000000000000000000000000000000") as `0x${string}`,
    abi: [
      // ───── Views ─────
      {
        name: "balance",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [{ name: "", type: "uint256" }],
      },
      {
        name: "lifetimePaidOut",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [{ name: "", type: "uint256" }],
      },
      {
        name: "lifetimePlatformRouted",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [{ name: "", type: "uint256" }],
      },
      {
        name: "lifetimeSwept",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [{ name: "", type: "uint256" }],
      },
      {
        name: "compAlloc",
        type: "function",
        stateMutability: "view",
        inputs: [
          { name: "cycleId", type: "bytes32" },
          { name: "compId", type: "bytes32" },
        ],
        outputs: [
          { name: "amount", type: "uint256" },
          { name: "merkleRoot", type: "bytes32" },
          { name: "paidOut", type: "uint256" },
          { name: "settledAt", type: "uint64" },
          { name: "swept", type: "bool" },
        ],
      },
      {
        name: "claimedByUser",
        type: "function",
        stateMutability: "view",
        inputs: [
          { name: "claimant", type: "address" },
          { name: "cycleId", type: "bytes32" },
          { name: "compId", type: "bytes32" },
        ],
        outputs: [{ name: "", type: "uint256" }],
      },
      {
        name: "unclaimedFor",
        type: "function",
        stateMutability: "view",
        inputs: [
          { name: "claimant", type: "address" },
          { name: "cycleId", type: "bytes32" },
          { name: "compId", type: "bytes32" },
          { name: "cumulative", type: "uint256" },
        ],
        outputs: [{ name: "", type: "uint256" }],
      },
      // ───── Writes (permissionless / permissioned mix) ─────
      {
        // Anyone may call. Tokens go to `claimant`, not msg.sender.
        // Worker invokes this on behalf of users for the auto-drop UX.
        name: "claim",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "claimant", type: "address" },
          { name: "cycleId", type: "bytes32" },
          { name: "compId", type: "bytes32" },
          { name: "cumulative", type: "uint256" },
          { name: "proof", type: "bytes32[]" },
        ],
        outputs: [],
      },
      // ───── Owner-only (via Safe) ─────
      {
        name: "settleCycle",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "cycleId", type: "bytes32" },
          { name: "compIds", type: "bytes32[]" },
          { name: "sharesBps", type: "uint256[]" },
          { name: "roots", type: "bytes32[]" },
          { name: "platformShareBps", type: "uint256" },
          { name: "platformWallet", type: "address" },
        ],
        outputs: [],
      },
      {
        name: "amendRoot",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "cycleId", type: "bytes32" },
          { name: "compId", type: "bytes32" },
          { name: "newRoot", type: "bytes32" },
        ],
        outputs: [],
      },
      {
        name: "sweepUnclaimed",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "cycleId", type: "bytes32" },
          { name: "compId", type: "bytes32" },
          { name: "to", type: "address" },
        ],
        outputs: [],
      },
      // ───── Events ─────
      {
        name: "CycleSettled",
        type: "event",
        inputs: [
          { name: "cycleId", type: "bytes32", indexed: true },
          { name: "totalAllocated", type: "uint256", indexed: false },
          { name: "platformRouted", type: "uint256", indexed: false },
          { name: "platformWallet", type: "address", indexed: true },
          { name: "settledAt", type: "uint256", indexed: false },
        ],
      },
      {
        name: "CompAllocated",
        type: "event",
        inputs: [
          { name: "cycleId", type: "bytes32", indexed: true },
          { name: "compId", type: "bytes32", indexed: true },
          { name: "amount", type: "uint256", indexed: false },
          { name: "merkleRoot", type: "bytes32", indexed: false },
        ],
      },
      {
        name: "RootAmended",
        type: "event",
        inputs: [
          { name: "cycleId", type: "bytes32", indexed: true },
          { name: "compId", type: "bytes32", indexed: true },
          { name: "oldRoot", type: "bytes32", indexed: false },
          { name: "newRoot", type: "bytes32", indexed: false },
        ],
      },
      {
        name: "Claimed",
        type: "event",
        inputs: [
          { name: "claimant", type: "address", indexed: true },
          { name: "cycleId", type: "bytes32", indexed: true },
          { name: "compId", type: "bytes32", indexed: true },
          { name: "amount", type: "uint256", indexed: false },
          { name: "cumulative", type: "uint256", indexed: false },
        ],
      },
      {
        name: "Swept",
        type: "event",
        inputs: [
          { name: "cycleId", type: "bytes32", indexed: true },
          { name: "compId", type: "bytes32", indexed: true },
          { name: "to", type: "address", indexed: true },
          { name: "amount", type: "uint256", indexed: false },
        ],
      },
    ] as const,
  },
  // USDG — Paxos-issued, natively on Robinhood Chain. Settlement
  // currency for packs, listings, the marketplace fee and the
  // rewards pool. Standard 6-decimal ERC-20.
  // TeamFootyMarket — escrow-free listings settled in USDG.
  //
  // Cards never leave the seller's wallet. A listing is a record plus a
  // standing ERC-1155 approval, and `buy` moves the card and splits the
  // payment in one transaction. That is the whole reason this contract
  // exists: the alternative was an owner-only `adminTransfer` on the
  // cards contract, which could move anyone's cards without asking.
  //
  // Both legs are pull-based, so a buy needs TWO approvals in place:
  // the seller's `setApprovalForAll` on the cards (checked at list
  // time and again at buy time) and the buyer's USDG allowance to this
  // address. `isFillable` reports whether the seller's half still
  // holds, so a listing whose card moved on can be greyed out rather
  // than offered and reverted.
  market: {
    address: (process.env.NEXT_PUBLIC_MARKET_CONTRACT || "0x0000000000000000000000000000000000000000") as `0x${string}`,
    abi: [
      {
        name: "list",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "tokenId", type: "uint256" },
          { name: "amount", type: "uint256" },
          { name: "price", type: "uint256" },
        ],
        outputs: [{ name: "listingId", type: "uint256" }],
      },
      {
        name: "cancel",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [{ name: "listingId", type: "uint256" }],
        outputs: [],
      },
      // maxPrice is not optional in practice. Without it a listing
      // re-priced between the client reading it and the transaction
      // landing would fill at the new price, silently.
      {
        name: "buy",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "listingId", type: "uint256" },
          { name: "maxPrice", type: "uint256" },
        ],
        outputs: [],
      },
      {
        name: "listings",
        type: "function",
        stateMutability: "view",
        inputs: [{ name: "", type: "uint256" }],
        outputs: [
          { name: "seller", type: "address" },
          { name: "tokenId", type: "uint256" },
          { name: "amount", type: "uint256" },
          { name: "price", type: "uint256" },
          { name: "active", type: "bool" },
        ],
      },
      {
        name: "isFillable",
        type: "function",
        stateMutability: "view",
        inputs: [{ name: "listingId", type: "uint256" }],
        outputs: [{ name: "", type: "bool" }],
      },
      {
        name: "quote",
        type: "function",
        stateMutability: "view",
        inputs: [{ name: "price", type: "uint256" }],
        outputs: [
          { name: "sellerProceeds", type: "uint256" },
          { name: "poolFee", type: "uint256" },
          { name: "treasuryFee", type: "uint256" },
        ],
      },
      { name: "feeBps", type: "function", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "uint16" }] },
      { name: "poolShareBps", type: "function", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "uint16" }] },
      { name: "nextListingId", type: "function", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "uint256" }] },
      {
        name: "Listed",
        type: "event",
        inputs: [
          { name: "listingId", type: "uint256", indexed: true },
          { name: "seller", type: "address", indexed: true },
          { name: "tokenId", type: "uint256", indexed: true },
          { name: "amount", type: "uint256", indexed: false },
          { name: "price", type: "uint256", indexed: false },
        ],
      },
      {
        name: "Cancelled",
        type: "event",
        inputs: [
          { name: "listingId", type: "uint256", indexed: true },
          { name: "seller", type: "address", indexed: true },
        ],
      },
      {
        name: "Sold",
        type: "event",
        inputs: [
          { name: "listingId", type: "uint256", indexed: true },
          { name: "seller", type: "address", indexed: true },
          { name: "buyer", type: "address", indexed: true },
          { name: "tokenId", type: "uint256", indexed: false },
          { name: "amount", type: "uint256", indexed: false },
          { name: "price", type: "uint256", indexed: false },
          { name: "sellerProceeds", type: "uint256", indexed: false },
          { name: "poolFee", type: "uint256", indexed: false },
          { name: "treasuryFee", type: "uint256", indexed: false },
        ],
      },
    ] as const,
  },
  usdg: {
    address: (process.env.NEXT_PUBLIC_USDG_CONTRACT || "0x0000000000000000000000000000000000000000") as `0x${string}`,
    decimals: 6,
    abi: [
      // Standard ERC-20 only. USDG is Paxos-issued: there is no mint,
      // no burnFrom and no adminTransfer, because we hold no privileged
      // role on it. The MockUSDC-era entries that assumed otherwise are
      // gone — keeping them in the ABI would let code compile against
      // functions that revert on the real token.
      {
        name: "approve",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "spender", type: "address" },
          { name: "amount", type: "uint256" },
        ],
        outputs: [{ name: "", type: "bool" }],
      },
      {
        name: "allowance",
        type: "function",
        stateMutability: "view",
        inputs: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
        ],
        outputs: [{ name: "", type: "uint256" }],
      },
      {
        name: "transfer",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "to", type: "address" },
          { name: "amount", type: "uint256" },
        ],
        outputs: [{ name: "", type: "bool" }],
      },
      {
        name: "balanceOf",
        type: "function",
        stateMutability: "view",
        inputs: [{ name: "account", type: "address" }],
        outputs: [{ name: "", type: "uint256" }],
      },
      {
        name: "decimals",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [{ name: "", type: "uint8" }],
      },
      {
        name: "totalSupply",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [{ name: "", type: "uint256" }],
      },
    ] as const,
  },
} as const

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000"

export function areContractsDeployed(): boolean {
  return (
    CONTRACTS.playerCards.address !== ZERO_ADDRESS &&
    CONTRACTS.rewardsPool.address !== ZERO_ADDRESS
  )
}

export function isRewardsPoolDeployed(): boolean {
  return CONTRACTS.rewardsPool.address !== ZERO_ADDRESS
}

export function isUsdgConfigured(): boolean {
  return CONTRACTS.usdg.address !== ZERO_ADDRESS
}

// Robinhood Chain — Arbitrum Orbit L2, EVM-equivalent, ETH for gas.
//
// Two networks. Which one is live is driven by NEXT_PUBLIC_CHAIN_ID so
// a preview deploy can point at testnet while production points at
// mainnet, without a code change. Default is testnet — shipping a
// misconfigured env should land on the network where mistakes are free,
// not the one holding real USDG.
//
// Settlement is USDG (Paxos, natively issued on this chain). Gas is
// ETH but sponsored via an ERC-4337 paymaster, so users never hold it.

export const ROBINHOOD_MAINNET = {
  id: 4663,
  name: "Robinhood Chain",
  network: "robinhood",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc.mainnet.chain.robinhood.com"] },
    public: { http: ["https://rpc.mainnet.chain.robinhood.com"] },
  },
  blockExplorers: {
    default: { name: "Blockscout", url: "https://robinhoodchain.blockscout.com" },
  },
} as const

export const ROBINHOOD_TESTNET = {
  id: 46630,
  name: "Robinhood Chain Testnet",
  network: "robinhood-testnet",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc.testnet.chain.robinhood.com"] },
    public: { http: ["https://rpc.testnet.chain.robinhood.com"] },
  },
  blockExplorers: {
    default: { name: "Blockscout", url: "https://testnet.robinhoodchain.blockscout.com" },
  },
} as const

/**
 * The chain this deployment talks to.
 *
 * Testnet unless CHAIN_ID explicitly says mainnet — a misconfigured
 * env should land on the network where mistakes are free.
 *
 * The loud branch matters as much as the default. Falling back on an
 * UNSET variable is normal (that is dev). Falling back on a variable
 * that is set to something we don't recognise is a config error, and
 * silently resolving it to testnet in production means every
 * transaction goes to a chain where the contracts don't exist —
 * failures that read as bugs instead of as a bad deploy. env.ts
 * rejects an unrecognised value at boot server-side; this is the
 * client-side half, which logs rather than throws because a throw
 * here white-screens the app.
 */
function resolveActiveChain() {
  const configured = process.env.NEXT_PUBLIC_CHAIN_ID
  if (configured === String(ROBINHOOD_MAINNET.id)) return ROBINHOOD_MAINNET
  if (configured && configured !== String(ROBINHOOD_TESTNET.id)) {
    console.error(
      `[chain] NEXT_PUBLIC_CHAIN_ID is "${configured}", which is neither ` +
      `${ROBINHOOD_MAINNET.id} (Robinhood mainnet) nor ${ROBINHOOD_TESTNET.id} ` +
      `(Robinhood testnet). Falling back to testnet — contracts will not be found.`,
    )
  }
  return ROBINHOOD_TESTNET
}

export const ACTIVE_CHAIN = resolveActiveChain()

export function isMainnet(): boolean {
  return ACTIVE_CHAIN.id === ROBINHOOD_MAINNET.id
}

/** Explorer URL for a transaction hash on the active chain. UI links
 *  should go through this rather than hardcoding a host. */
export function txExplorerUrl(txHash: string): string {
  return `${ACTIVE_CHAIN.blockExplorers.default.url}/tx/${txHash}`
}

/** Explorer URL for an address on the active chain. */
export function addressExplorerUrl(address: string): string {
  return `${ACTIVE_CHAIN.blockExplorers.default.url}/address/${address}`
}
