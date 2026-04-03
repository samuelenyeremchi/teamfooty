// Contract addresses and ABIs for on-chain interaction
// Update addresses after deployment to Base

export const CONTRACTS = {
  // Will be updated after deployment to Base
  playerCards: {
    address: process.env.NEXT_PUBLIC_CARDS_CONTRACT as `0x${string}` || "0x0000000000000000000000000000000000000000" as `0x${string}`,
    // Minimal ABI for frontend interactions
    abi: [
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
    ] as const,
  },
  prizePool: {
    address: process.env.NEXT_PUBLIC_PRIZE_POOL_CONTRACT as `0x${string}` || "0x0000000000000000000000000000000000000000" as `0x${string}`,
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
} as const

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000"

export function areContractsDeployed(): boolean {
  return (
    CONTRACTS.playerCards.address !== ZERO_ADDRESS &&
    CONTRACTS.prizePool.address !== ZERO_ADDRESS
  )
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
