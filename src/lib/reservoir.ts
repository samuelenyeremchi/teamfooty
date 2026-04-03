// Reservoir SDK integration for OpenSea marketplace
// This lets our cards trade on OpenSea automatically via the Reservoir orderbook

import { CONTRACTS } from "./contracts"

const RESERVOIR_BASE_URL = "https://api-base-sepolia.reservoir.tools"
const RESERVOIR_API_KEY = process.env.NEXT_PUBLIC_RESERVOIR_API_KEY || ""

// Types for Reservoir API responses
interface ReservoirToken {
  token: {
    tokenId: string
    name: string
    image: string
    collection: { name: string }
  }
  market: {
    floorAsk: {
      price: { amount: { decimal: number; usd: number } } | null
    }
  }
  ownership?: {
    tokenCount: string
  }
}

interface ReservoirListing {
  id: string
  price: { amount: { decimal: number; usd: number } }
  maker: string
  createdAt: string
  tokenSetId: string
}

interface ReservoirActivity {
  type: string
  price?: { amount: { decimal: number; usd: number } }
  from: string
  to: string
  timestamp: number
  tokenId: string
}

// Fetch headers
function headers() {
  const h: Record<string, string> = {
    "Content-Type": "application/json",
  }
  if (RESERVOIR_API_KEY) {
    h["x-api-key"] = RESERVOIR_API_KEY
  }
  return h
}

// Get all listed cards from our collection
export async function getListings(
  offset = 0,
  limit = 20,
  sortBy: "price" | "createdAt" = "price"
): Promise<{ listings: ReservoirListing[]; total: number }> {
  try {
    const res = await fetch(
      `${RESERVOIR_BASE_URL}/orders/asks/v5?contracts=${CONTRACTS.playerCards.address}&sortBy=${sortBy}&offset=${offset}&limit=${limit}`,
      { headers: headers() }
    )
    const data = await res.json()
    return {
      listings: data.orders || [],
      total: data.orders?.length || 0,
    }
  } catch (err) {
    console.error("Reservoir getListings error:", err)
    return { listings: [], total: 0 }
  }
}

// Get floor price for a specific player (token ID)
export async function getTokenFloorPrice(tokenId: string): Promise<number | null> {
  try {
    const res = await fetch(
      `${RESERVOIR_BASE_URL}/tokens/v7?tokens=${CONTRACTS.playerCards.address}:${tokenId}`,
      { headers: headers() }
    )
    const data = await res.json()
    const token = data.tokens?.[0] as ReservoirToken | undefined
    return token?.market?.floorAsk?.price?.amount?.decimal || null
  } catch {
    return null
  }
}

// Get collection stats (floor, volume, listed count)
export async function getCollectionStats() {
  try {
    const res = await fetch(
      `${RESERVOIR_BASE_URL}/collections/v7?contract=${CONTRACTS.playerCards.address}`,
      { headers: headers() }
    )
    const data = await res.json()
    const collection = data.collections?.[0]
    return {
      floorPrice: collection?.floorAsk?.price?.amount?.decimal || 0,
      totalVolume: collection?.volume?.allTime || 0,
      listedCount: collection?.onSaleCount || 0,
      ownerCount: collection?.ownerCount || 0,
    }
  } catch {
    return { floorPrice: 0, totalVolume: 0, listedCount: 0, ownerCount: 0 }
  }
}

// Get recent trading activity
export async function getRecentActivity(limit = 20): Promise<ReservoirActivity[]> {
  try {
    const res = await fetch(
      `${RESERVOIR_BASE_URL}/collections/activity/v6?collection=${CONTRACTS.playerCards.address}&limit=${limit}&types=sale&types=ask`,
      { headers: headers() }
    )
    const data = await res.json()
    return data.activities || []
  } catch {
    return []
  }
}

// Get tokens owned by a specific wallet
export async function getOwnedTokens(walletAddress: string) {
  try {
    const res = await fetch(
      `${RESERVOIR_BASE_URL}/users/${walletAddress}/tokens/v10?collection=${CONTRACTS.playerCards.address}&limit=50`,
      { headers: headers() }
    )
    const data = await res.json()
    return data.tokens || []
  } catch {
    return []
  }
}

// Build a buy transaction (user executes via their wallet)
export async function getBuyTransaction(
  orderId: string,
  buyerAddress: string
) {
  try {
    const res = await fetch(`${RESERVOIR_BASE_URL}/execute/buy/v7`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        items: [{ orderId, quantity: 1 }],
        taker: buyerAddress,
      }),
    })
    const data = await res.json()
    return data.steps || []
  } catch {
    return []
  }
}

// Build a list (sell) transaction
export async function getListTransaction(
  tokenId: string,
  price: string, // in ETH
  sellerAddress: string
) {
  try {
    const res = await fetch(`${RESERVOIR_BASE_URL}/execute/list/v5`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        maker: sellerAddress,
        source: "teamfooty.xyz",
        params: [
          {
            token: `${CONTRACTS.playerCards.address}:${tokenId}`,
            weiPrice: (parseFloat(price) * 1e18).toString(),
            orderKind: "seaport-v1.6",
            orderbook: "opensea",
            expirationTime: Math.floor(Date.now() / 1000) + 86400 * 30, // 30 days
          },
        ],
      }),
    })
    const data = await res.json()
    return data.steps || []
  } catch {
    return []
  }
}
