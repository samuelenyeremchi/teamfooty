// Marketplace client — calls our API routes
// No direct Supabase calls from client (avoids RLS issues with Privy auth)

import { PlayerCard } from "@/types"
import { getPlayerById } from "@/data/players"

export interface ListingData {
  cardId: string
  playerId: string
  sellerId: string
  sellerName: string
  price: number
  mintNumber: number
  offerCount: number
  highestOffer: number | null
  card: PlayerCard
}

export interface OfferData {
  id: string
  cardId: string
  playerId: string
  buyerId: string
  amount: number
  status: string
  expiresAt: string
  createdAt: string
}

export interface MarketplaceStats {
  totalListings: number
  totalVolume: number
  totalTrades: number
  prizePool: number
}

// ============================================
// FETCH LISTINGS
// ============================================

export async function fetchListings(): Promise<{ listings: ListingData[]; stats: MarketplaceStats }> {
  try {
    const res = await fetch("/api/marketplace")
    const data = await res.json()

    // Reconstruct full PlayerCard objects from API response
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const listings: ListingData[] = (data.listings || []).map((l: any) => {
      const player = getPlayerById(l.playerId)
      if (!player) return null
      return {
        ...l,
        card: {
          id: l.cardId,
          playerId: l.playerId,
          player,
          mintNumber: l.mintNumber,
          ownerId: l.sellerId,
          isListed: true,
          listPrice: l.price,
          acquiredAt: new Date(),
        },
      }
    }).filter(Boolean)

    return { listings, stats: data.stats || { totalListings: 0, totalVolume: 0, totalTrades: 0, prizePool: 0 } }
  } catch {
    return { listings: [], stats: { totalListings: 0, totalVolume: 0, totalTrades: 0, prizePool: 0 } }
  }
}

// ============================================
// ACTIONS (all call POST /api/marketplace)
// ============================================

// Get Privy auth token from cookies/storage for API calls
function getAuthToken(): string | null {
  if (typeof window === "undefined") return null
  // Privy stores the token — we need to access it
  // The token is passed via the privy-token cookie or localStorage
  try {
    const privyToken = document.cookie
      .split("; ")
      .find((row) => row.startsWith("privy-token="))
      ?.split("=")[1]
    return privyToken || null
  } catch {
    return null
  }
}

async function marketplaceAction(body: Record<string, unknown>): Promise<{ success: boolean; error?: string }> {
  try {
    const token = getAuthToken()
    const headers: Record<string, string> = { "Content-Type": "application/json" }
    if (token) headers["Authorization"] = `Bearer ${token}`

    const res = await fetch("/api/marketplace", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    })
    const data = await res.json()
    if (!res.ok) {
      return { success: false, error: data.error || "Request failed" }
    }
    return data
  } catch {
    return { success: false, error: "Network error" }
  }
}

export async function listCard(cardId: string, price: number, userId: string): Promise<boolean> {
  const result = await marketplaceAction({ action: "list", cardId, price, userId })
  return result.success
}

export async function cancelListing(cardId: string, userId: string): Promise<boolean> {
  const result = await marketplaceAction({ action: "cancel", cardId, userId })
  return result.success
}

export async function buyCard(cardId: string, sellerId: string, price: number, userId: string): Promise<boolean> {
  const result = await marketplaceAction({ action: "buy", cardId, sellerId, price, userId })
  return result.success
}

export async function makeOffer(cardId: string, playerId: string, amount: number, userId: string): Promise<boolean> {
  const result = await marketplaceAction({ action: "offer", cardId, playerId, amount, userId })
  return result.success
}

export async function acceptOffer(offerId: string, cardId: string, buyerId: string, amount: number, userId: string): Promise<boolean> {
  const result = await marketplaceAction({ action: "accept-offer", offerId, cardId, buyerId, amount, userId })
  return result.success
}

export async function declineOffer(offerId: string, userId: string): Promise<boolean> {
  const result = await marketplaceAction({ action: "decline-offer", offerId, userId })
  return result.success
}

export async function getOffersForCard(cardId: string, userId: string): Promise<OfferData[]> {
  try {
    const token = getAuthToken()
    const headers: Record<string, string> = { "Content-Type": "application/json" }
    if (token) headers["Authorization"] = `Bearer ${token}`

    const res = await fetch("/api/marketplace", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "get-offers", cardId, userId }),
    })
    const data = await res.json()
    return data.offers || []
  } catch {
    return []
  }
}
