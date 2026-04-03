"use client"

import { createPublicClient, createWalletClient, http, encodeFunctionData, custom } from "viem"
import { baseSepolia } from "viem/chains"
import { CONTRACTS } from "./contracts"

// Maps our player IDs to on-chain token IDs
// In production, this mapping lives in the contract metadata
// For now, we use a simple hash to generate deterministic token IDs
function playerIdToTokenId(playerId: string): bigint {
  let hash = 0
  for (let i = 0; i < playerId.length; i++) {
    const char = playerId.charCodeAt(i)
    hash = ((hash << 5) - hash) + char
    hash |= 0 // Convert to 32bit integer
  }
  return BigInt(Math.abs(hash))
}

// Register players on-chain (admin only, called once after deployment)
export async function registerPlayersOnChain(
  walletProvider: any, // Privy embedded wallet provider
  players: { id: string; maxSupply: number }[]
) {
  const walletClient = createWalletClient({
    chain: baseSepolia,
    transport: custom(walletProvider),
  })

  const [account] = await walletClient.getAddresses()

  const tokenIds = players.map((p) => playerIdToTokenId(p.id))
  const supplies = players.map((p) => BigInt(p.maxSupply))

  const hash = await walletClient.writeContract({
    address: CONTRACTS.playerCards.address,
    abi: [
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
    ],
    functionName: "registerPlayers",
    args: [tokenIds, supplies],
    account,
  })

  return hash
}

// Mint a pack of 11 cards to a user (admin calls this on behalf of user)
export async function mintPackOnChain(
  walletProvider: any,
  userAddress: `0x${string}`,
  playerIds: string[]
) {
  const walletClient = createWalletClient({
    chain: baseSepolia,
    transport: custom(walletProvider),
  })

  const [account] = await walletClient.getAddresses()
  const tokenIds = playerIds.map(playerIdToTokenId)

  const hash = await walletClient.writeContract({
    address: CONTRACTS.playerCards.address,
    abi: [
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
    ],
    functionName: "mintPack",
    args: [userAddress, tokenIds],
    account,
  })

  return hash
}

// Check if a user has already claimed their pack on-chain
export async function hasClaimedOnChain(userAddress: `0x${string}`): Promise<boolean> {
  const client = createPublicClient({
    chain: baseSepolia,
    transport: http(),
  })

  try {
    const result = await client.readContract({
      address: CONTRACTS.playerCards.address,
      abi: CONTRACTS.playerCards.abi,
      functionName: "hasClaimed",
      args: [userAddress],
    })
    return result as boolean
  } catch {
    return false
  }
}

// Get total packs claimed (for rarity curve)
export async function getTotalPacksClaimed(): Promise<number> {
  const client = createPublicClient({
    chain: baseSepolia,
    transport: http(),
  })

  try {
    const result = await client.readContract({
      address: CONTRACTS.playerCards.address,
      abi: CONTRACTS.playerCards.abi,
      functionName: "totalPacksClaimed",
    })
    return Number(result)
  } catch {
    return 0
  }
}

// Check remaining supply for a player
export async function getRemainingSupply(playerId: string): Promise<number> {
  const client = createPublicClient({
    chain: baseSepolia,
    transport: http(),
  })

  try {
    const tokenId = playerIdToTokenId(playerId)
    const result = await client.readContract({
      address: CONTRACTS.playerCards.address,
      abi: CONTRACTS.playerCards.abi,
      functionName: "remainingSupply",
      args: [tokenId],
    })
    return Number(result)
  } catch {
    return 0
  }
}

export { playerIdToTokenId }
