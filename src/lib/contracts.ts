// Contract addresses and ABIs for on-chain interaction
// Deployed to Base Sepolia on April 3, 2026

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
        name: "adminMint",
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
      {
        name: "adminTransfer",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "from", type: "address" },
          { name: "to", type: "address" },
          { name: "tokenId", type: "uint256" },
          { name: "amount", type: "uint256" },
        ],
        outputs: [],
      },
      {
        name: "adminBatchTransfer",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "from", type: "address" },
          { name: "to", type: "address" },
          { name: "tokenIds", type: "uint256[]" },
          { name: "amounts", type: "uint256[]" },
        ],
        outputs: [],
      },
    ] as const,
  },
  prizePool: {
    address: (process.env.NEXT_PUBLIC_PRIZE_POOL_CONTRACT || "0xE89c36da373aA52f185158036A0c8A69dd2aEa3e") as `0x${string}`,
    abi: [
      {
        name: "totalPool",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [{ name: "", type: "uint256" }],
      },
      {
        name: "poolBalance",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [{ name: "", type: "uint256" }],
      },
      {
        name: "groupStagePaidOut",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [{ name: "", type: "bool" }],
      },
      {
        name: "finalPaidOut",
        type: "function",
        stateMutability: "view",
        inputs: [],
        outputs: [{ name: "", type: "bool" }],
      },
      {
        name: "deposit",
        type: "function",
        stateMutability: "payable",
        inputs: [],
        outputs: [],
      },
      // Events for tracking
      {
        name: "FeeReceived",
        type: "event",
        inputs: [
          { name: "amount", type: "uint256", indexed: false },
          { name: "newTotal", type: "uint256", indexed: false },
        ],
      },
    ] as const,
  },
  mockUsdc: {
    address: (process.env.NEXT_PUBLIC_MOCK_USDC_CONTRACT || "0x0000000000000000000000000000000000000000") as `0x${string}`,
    decimals: 6,
    abi: [
      {
        name: "mint",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "to", type: "address" },
          { name: "amount", type: "uint256" },
        ],
        outputs: [],
      },
      {
        name: "burnFrom",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "from", type: "address" },
          { name: "amount", type: "uint256" },
        ],
        outputs: [],
      },
      {
        name: "adminTransfer",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [
          { name: "from", type: "address" },
          { name: "to", type: "address" },
          { name: "amount", type: "uint256" },
        ],
        outputs: [],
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
    CONTRACTS.prizePool.address !== ZERO_ADDRESS
  )
}

export function isMockUsdcDeployed(): boolean {
  return CONTRACTS.mockUsdc.address !== ZERO_ADDRESS
}

// Base chain config for viem
export const BASE_CHAIN = {
  id: 8453,
  name: "Base",
  network: "base",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://mainnet.base.org"] },
    public: { http: ["https://mainnet.base.org"] },
  },
  blockExplorers: {
    default: { name: "BaseScan", url: "https://basescan.org" },
  },
} as const

// Base Sepolia (testnet) for development
export const BASE_SEPOLIA = {
  id: 84532,
  name: "Base Sepolia",
  network: "base-sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://sepolia.base.org"] },
    public: { http: ["https://sepolia.base.org"] },
  },
  blockExplorers: {
    default: { name: "BaseScan", url: "https://sepolia.basescan.org" },
  },
} as const
