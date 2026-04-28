// Marketplace client
// All functions accept an `authFetch` parameter — the authenticated fetch
// from useAuthFetch(). This ensures Privy tokens are always included.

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
  listExpiresAt: string | null
  card: PlayerCard
}

export interface OfferData {
  id: string
  cardId: string
  playerId: string
  buyerId: string
  buyerName?: string
  amount: number
  status: string
  expiresAt: string
  createdAt: string
}

export interface MarketplaceStats {
  totalListings: number
  totalVolume: number
  totalTrades: number
  /** 2.5% of each trade — accumulated in the prize-pool contract. */
  prizePool: number
  /** Other 2.5% of each trade — accumulated in the platform treasury Safe. */
  platformRevenue: number
}

type AuthFetch = (url: string, options?: RequestInit) => Promise<Response>

// ============================================
// FETCH LISTINGS (public, no auth needed)
// ============================================

export async function fetchListings(): Promise<{ listings: ListingData[]; stats: MarketplaceStats }> {
  try {
    const res = await fetch("/api/marketplace")
    const data = await res.json()

    const listings: ListingData[] = (data.listings || []).map((l: Record<string, unknown>) => {
      const player = getPlayerById(l.playerId as string)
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
          listExpiresAt: (l.listExpiresAt as string | null) ?? null,
          acquiredAt: new Date(),
        },
      }
    }).filter(Boolean)

    return {
      listings,
      stats: data.stats || { totalListings: 0, totalVolume: 0, totalTrades: 0, prizePool: 0, platformRevenue: 0 },
    }
  } catch {
    return { listings: [], stats: { totalListings: 0, totalVolume: 0, totalTrades: 0, prizePool: 0, platformRevenue: 0 } }
  }
}

// ============================================
// AUTHENTICATED ACTIONS
// ============================================

/** Structured on-chain settlement result, mirrored from the server. When
 *  `success` is false, the DB committed but the NFT/USDC transfer didn't —
 *  the UI should offer a retry. */
export interface OnChainResult {
  success: boolean
  txHashes: string[]
  errors: string[]
}

export interface MarketplaceActionResult {
  success: boolean
  error?: string
  /** Trade row id, present on buy/accept-offer/fill-open-offer responses. */
  tradeId?: string
  /** Aggregated NFT + USDC settlement outcome. */
  onChain?: OnChainResult
}

async function marketplaceAction(
  authFetch: AuthFetch,
  body: Record<string, unknown>
): Promise<MarketplaceActionResult> {
  try {
    const res = await authFetch("/api/marketplace", {
      method: "POST",
      body: JSON.stringify(body),
    })
    const data = await res.json()
    if (!res.ok) {
      const errMsg = typeof data.error === "string" ? data.error : JSON.stringify(data.error || data)
      return { success: false, error: errMsg || `HTTP ${res.status}` }
    }
    return { success: true, ...data }
  } catch (err) {
    return { success: false, error: String(err) }
  }
}

export async function retryOnChainTrade(authFetch: AuthFetch, tradeId: string) {
  return marketplaceAction(authFetch, { action: "retry-on-chain-trade", tradeId })
}

/** Durations the UI offers and the backend accepts. */
export const OFFER_DURATION_OPTIONS: { label: string; days: number }[] = [
  { label: "1 day",    days: 1 },
  { label: "3 days",   days: 3 },
  { label: "1 week",   days: 7 },
  { label: "2 weeks",  days: 14 },
  { label: "1 month",  days: 30 },
]
export const DEFAULT_DURATION_DAYS = 7

export async function listCard(authFetch: AuthFetch, cardId: string, price: number, userId: string, durationDays?: number) {
  return marketplaceAction(authFetch, { action: "list", cardId, price, userId, durationDays })
}

export async function cancelListing(authFetch: AuthFetch, cardId: string, userId: string) {
  return marketplaceAction(authFetch, { action: "cancel", cardId, userId })
}

export async function updateListingPrice(authFetch: AuthFetch, cardId: string, price: number, userId: string, durationDays?: number) {
  return marketplaceAction(authFetch, { action: "update-price", cardId, price, userId, durationDays })
}

export async function buyCard(authFetch: AuthFetch, cardId: string, sellerId: string, price: number, userId: string) {
  return marketplaceAction(authFetch, { action: "buy", cardId, sellerId, price, userId })
}

export async function makeOffer(
  authFetch: AuthFetch,
  cardId: string,
  playerId: string,
  amount: number,
  userId: string,
  durationDays?: number,
) {
  return marketplaceAction(authFetch, { action: "offer", cardId, playerId, amount, userId, durationDays })
}

export async function updateOffer(
  authFetch: AuthFetch,
  cardId: string,
  amount: number,
  userId: string,
  durationDays?: number,
) {
  return marketplaceAction(authFetch, { action: "update-offer", cardId, amount, userId, durationDays })
}

export async function cancelOffer(authFetch: AuthFetch, cardId: string, userId: string) {
  return marketplaceAction(authFetch, { action: "cancel-offer", cardId, userId })
}

export async function acceptOffer(authFetch: AuthFetch, offerId: string, cardId: string, userId: string) {
  return marketplaceAction(authFetch, { action: "accept-offer", offerId, cardId, userId })
}

/**
 * Seller-side "decline". UI no longer exposes this (offers just expire), but
 * the endpoint and helper stay for admin tooling and as an escape hatch.
 */
export async function declineOffer(authFetch: AuthFetch, offerId: string, userId: string) {
  return marketplaceAction(authFetch, { action: "decline-offer", offerId, userId })
}

export async function getOffersForCard(authFetch: AuthFetch, cardId: string, userId: string): Promise<OfferData[]> {
  try {
    const res = await authFetch("/api/marketplace", {
      method: "POST",
      body: JSON.stringify({ action: "get-offers", cardId, userId }),
    })
    const data = await res.json()
    return data.offers || []
  } catch {
    return []
  }
}

/** Returns the caller's own pending offer on a card, if any. */
export async function getMyOfferForCard(authFetch: AuthFetch, cardId: string, userId: string): Promise<OfferData | null> {
  try {
    const res = await authFetch("/api/marketplace", {
      method: "POST",
      body: JSON.stringify({ action: "get-my-offer-for-card", cardId, userId }),
    })
    const data = await res.json()
    return data.offer ?? null
  } catch {
    return null
  }
}

// ============================================
// AGGREGATED OFFER FEEDS (for Offers tab)
// ============================================

export interface OutgoingCardOffer {
  type: "card_offer"
  id: string
  cardId: string
  playerId: string
  amount: number
  expiresAt: string
  createdAt: string
  cardIsListed: boolean
  cardListPrice: number | null
  sellerId: string | null
}

export interface OutgoingOpenOffer {
  type: "open_offer"
  id: string
  playerId: string
  pricePerCard: number
  quantity: number
  filled: number
  remaining: number
  expiresAt: string | null
  createdAt: string
}

export interface IncomingCardOffer {
  type: "card_offer"
  id: string
  cardId: string
  playerId: string
  buyerId: string
  buyerName: string
  amount: number
  expiresAt: string
  createdAt: string
  cardIsListed: boolean
  cardListPrice: number | null
}

export interface IncomingOpenOffer {
  type: "open_offer"
  id: string
  playerId: string
  buyerId: string
  buyerName: string
  pricePerCard: number
  quantity: number
  filled: number
  remaining: number
  expiresAt: string | null
  createdAt: string
}

export async function getMyOutgoingOffers(
  authFetch: AuthFetch,
  userId: string,
): Promise<{ cardOffers: OutgoingCardOffer[]; openOffers: OutgoingOpenOffer[] }> {
  try {
    const res = await authFetch("/api/marketplace", {
      method: "POST",
      body: JSON.stringify({ action: "get-my-outgoing-offers", userId }),
    })
    const data = await res.json()
    return { cardOffers: data.cardOffers || [], openOffers: data.openOffers || [] }
  } catch {
    return { cardOffers: [], openOffers: [] }
  }
}

export async function getMyIncomingOffers(
  authFetch: AuthFetch,
  userId: string,
): Promise<{ cardOffers: IncomingCardOffer[]; openOffers: IncomingOpenOffer[] }> {
  try {
    const res = await authFetch("/api/marketplace", {
      method: "POST",
      body: JSON.stringify({ action: "get-my-incoming-offers", userId }),
    })
    const data = await res.json()
    return { cardOffers: data.cardOffers || [], openOffers: data.openOffers || [] }
  } catch {
    return { cardOffers: [], openOffers: [] }
  }
}

/**
 * Fetch a single card by id. Used when the viewer doesn't own the card
 * (Recent Sales, notification deep-link for a card they sold) so the
 * composite modal still has a PlayerCard to render. Returns null on 404 /
 * network error — callers should fall through to a marketplace filter.
 */
export async function fetchCardById(cardId: string): Promise<PlayerCard | null> {
  try {
    const res = await fetch(`/api/card/${encodeURIComponent(cardId)}`)
    if (!res.ok) return null
    const data = await res.json()
    if (!data.card) return null
    return {
      ...data.card,
      acquiredAt: new Date(data.card.acquiredAt),
    } as PlayerCard
  } catch {
    return null
  }
}

// Refresh user's cards from server
export async function refreshUserCards(userId: string): Promise<PlayerCard[]> {
  try {
    const res = await fetch(`/api/pack?userId=${userId}`)
    const data = await res.json()
    if (!data.cards) return []

    return data.cards.map((c: {
      id: string; player_id: string; mint_number: number;
      is_listed: boolean; list_price: number | null;
      list_expires_at?: string | null; acquired_at: string;
      captained_count?: number | null;
      captain_bonus_points?: number | string | null;
      motm_count?: number | null;
      best_round_points?: number | string | null;
      best_round_opponent?: string | null;
      qualified_to_knockouts_at?: string | null;
      acquisition_price?: number | string | null;
      pack_ordinal?: number | null;
    }) => {
      const player = getPlayerById(c.player_id)
      if (!player) return null
      return {
        id: c.id,
        playerId: c.player_id,
        player,
        mintNumber: c.mint_number,
        ownerId: userId,
        isListed: c.is_listed,
        listPrice: c.list_price,
        listExpiresAt: c.list_expires_at ?? null,
        acquiredAt: new Date(c.acquired_at),
        captainedCount: c.captained_count ?? 0,
        captainBonusPoints: c.captain_bonus_points == null ? 0 : Number(c.captain_bonus_points),
        motmCount: c.motm_count ?? 0,
        bestRoundPoints: c.best_round_points == null ? null : Number(c.best_round_points),
        bestRoundOpponent: c.best_round_opponent ?? null,
        qualifiedToKnockoutsAt: c.qualified_to_knockouts_at ?? null,
        acquisitionPrice: c.acquisition_price == null ? null : Number(c.acquisition_price),
        packOrdinal: c.pack_ordinal ?? null,
      }
    }).filter(Boolean)
  } catch {
    return []
  }
}

// ============================================
// OPEN OFFERS (player-level buy orders)
// ============================================

export interface OpenOffer {
  id: string
  buyer_id: string
  buyerName: string
  player_id: string
  price_per_card: number
  quantity: number
  filled: number
  remaining: number
  status: string
  created_at: string
}

export async function createOpenOffer(authFetch: AuthFetch, playerId: string, pricePerCard: number, quantity: number, userId: string) {
  return marketplaceAction(authFetch, { action: "create-open-offer", playerId, pricePerCard, quantity, userId })
}

export async function cancelOpenOffer(authFetch: AuthFetch, offerId: string, userId: string) {
  return marketplaceAction(authFetch, { action: "cancel-open-offer", offerId, userId })
}

export async function fillOpenOffer(authFetch: AuthFetch, offerId: string, cardId: string, userId: string) {
  return marketplaceAction(authFetch, { action: "fill-open-offer", offerId, cardId, userId })
}

export async function getOpenOffers(authFetch: AuthFetch, playerId?: string, userId?: string): Promise<OpenOffer[]> {
  try {
    // get-open-offers is a public read-only action — use plain fetch to avoid auth issues
    const res = await fetch("/api/marketplace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "get-open-offers", playerId }),
    })
    const data = await res.json()
    return data.offers || []
  } catch {
    return []
  }
}
