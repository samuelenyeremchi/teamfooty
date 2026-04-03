// Marketplace — our own orderbook built on Supabase
// No external marketplace SDK dependency
// Cards listed here also appear on OpenSea automatically (ERC-1155 on Base)

import { supabase } from "./supabase"
import { getPlayerById } from "@/data/players"
import { PlayerCard } from "@/types"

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
  buyerName: string
  amount: number
  status: string
  expiresAt: string
  createdAt: string
}

// ============================================
// LISTINGS
// ============================================

// Fetch active listings from Supabase
export async function getActiveListings(options?: {
  position?: string
  rarity?: string
  search?: string
  sortBy?: "price-high" | "price-low" | "rating" | "recent"
  limit?: number
  offset?: number
}): Promise<{ listings: ListingData[]; count: number }> {
  if (!supabase) return { listings: [], count: 0 }

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let query = (supabase.from("active_listings") as any).select("*")

    if (options?.limit) query = query.limit(options.limit)
    if (options?.offset) query = query.range(options.offset, options.offset + (options.limit || 20) - 1)

    const { data, error } = await query
    if (error || !data) return { listings: [], count: 0 }

    // Map DB rows to ListingData with full player objects
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const listings: ListingData[] = data.map((row: any) => {
      const player = getPlayerById(row.player_id)
      if (!player) return null
      return {
        cardId: row.card_id,
        playerId: row.player_id,
        sellerId: row.seller_id,
        sellerName: row.seller_name,
        price: Number(row.list_price),
        mintNumber: row.mint_number,
        offerCount: Number(row.offer_count || 0),
        highestOffer: row.highest_offer ? Number(row.highest_offer) : null,
        card: {
          id: row.card_id,
          playerId: row.player_id,
          player,
          mintNumber: row.mint_number,
          ownerId: row.seller_id,
          isListed: true,
          listPrice: Number(row.list_price),
          acquiredAt: new Date(row.acquired_at),
        },
      }
    }).filter(Boolean) as ListingData[]

    // Client-side filtering (position/rarity/search come from player data)
    let filtered = listings
    if (options?.position && options.position !== "ALL") {
      filtered = filtered.filter((l) => l.card.player.position === options.position)
    }
    if (options?.rarity && options.rarity !== "ALL") {
      filtered = filtered.filter((l) => l.card.player.rarity === options.rarity)
    }
    if (options?.search) {
      const s = options.search.toLowerCase()
      filtered = filtered.filter((l) =>
        l.card.player.name.toLowerCase().includes(s) ||
        l.card.player.nationality.toLowerCase().includes(s)
      )
    }

    // Sort
    switch (options?.sortBy) {
      case "price-low": filtered.sort((a, b) => a.price - b.price); break
      case "rating": filtered.sort((a, b) => b.card.player.rating - a.card.player.rating); break
      case "recent": break // already ordered by DB
      default: filtered.sort((a, b) => b.price - a.price) // price-high default
    }

    return { listings: filtered, count: filtered.length }
  } catch (err) {
    console.error("Failed to fetch listings:", err)
    return { listings: [], count: 0 }
  }
}

// List a card for sale
export async function listCard(cardId: string, price: number): Promise<boolean> {
  if (!supabase) return false
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase.from("player_cards") as any)
      .update({ is_listed: true, list_price: price })
      .eq("id", cardId)
    return !error
  } catch { return false }
}

// Cancel a listing
export async function cancelListing(cardId: string): Promise<boolean> {
  if (!supabase) return false
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase.from("player_cards") as any)
      .update({ is_listed: false, list_price: null })
      .eq("id", cardId)
    return !error
  } catch { return false }
}

// ============================================
// BUYING
// ============================================

// Buy a listed card
export async function buyCard(
  cardId: string,
  buyerId: string,
  sellerId: string,
  price: number
): Promise<{ success: boolean; tradeId?: string }> {
  if (!supabase) return { success: false }

  try {
    const platformFee = price * 0.05
    const prizePoolContribution = platformFee * 0.5

    // 1. Record the trade
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: trade, error: tradeErr } = await (supabase.from("trades") as any)
      .insert({
        card_id: cardId,
        seller_id: sellerId,
        buyer_id: buyerId,
        price,
        platform_fee: platformFee,
        prize_pool_contribution: prizePoolContribution,
      })
      .select("id")
      .single()

    if (tradeErr) throw tradeErr

    // 2. Transfer card ownership
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabase.from("player_cards") as any)
      .update({
        owner_id: buyerId,
        is_listed: false,
        list_price: null,
        acquired_at: new Date().toISOString(),
      })
      .eq("id", cardId)

    // 3. Cancel any pending offers on this card
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabase.from("offers") as any)
      .update({ status: "expired" })
      .eq("card_id", cardId)
      .eq("status", "pending")

    return { success: true, tradeId: trade?.id }
  } catch (err) {
    console.error("Buy failed:", err)
    return { success: false }
  }
}

// ============================================
// OFFERS
// ============================================

// Make an offer on a card
export async function makeOffer(
  cardId: string,
  playerId: string,
  buyerId: string,
  amount: number
): Promise<boolean> {
  if (!supabase) return false
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase.from("offers") as any).insert({
      card_id: cardId,
      player_id: playerId,
      buyer_id: buyerId,
      amount,
    })
    return !error
  } catch { return false }
}

// Get offers for a specific card
export async function getOffersForCard(cardId: string): Promise<OfferData[]> {
  if (!supabase) return []
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (supabase.from("offers") as any)
      .select("id, card_id, player_id, buyer_id, amount, status, expires_at, created_at")
      .eq("card_id", cardId)
      .eq("status", "pending")
      .order("amount", { ascending: false })

    if (!data) return []

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return data.map((o: any) => ({
      id: o.id,
      cardId: o.card_id,
      playerId: o.player_id,
      buyerId: o.buyer_id,
      buyerName: "User", // TODO: join with users table
      amount: Number(o.amount),
      status: o.status,
      expiresAt: o.expires_at,
      createdAt: o.created_at,
    }))
  } catch { return [] }
}

// Get offers made by a user
export async function getMyOffers(userId: string): Promise<OfferData[]> {
  if (!supabase) return []
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (supabase.from("offers") as any)
      .select("*")
      .eq("buyer_id", userId)
      .order("created_at", { ascending: false })

    if (!data) return []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return data.map((o: any) => ({
      id: o.id, cardId: o.card_id, playerId: o.player_id,
      buyerId: o.buyer_id, buyerName: "You",
      amount: Number(o.amount), status: o.status,
      expiresAt: o.expires_at, createdAt: o.created_at,
    }))
  } catch { return [] }
}

// Accept an offer (card owner accepts)
export async function acceptOffer(
  offerId: string,
  cardId: string,
  sellerId: string,
  buyerId: string,
  amount: number
): Promise<boolean> {
  if (!supabase) return false
  try {
    // Use buyCard to handle the trade
    const result = await buyCard(cardId, buyerId, sellerId, amount)
    if (!result.success) return false

    // Mark offer as accepted
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabase.from("offers") as any)
      .update({ status: "accepted" })
      .eq("id", offerId)

    return true
  } catch { return false }
}

// Decline an offer
export async function declineOffer(offerId: string): Promise<boolean> {
  if (!supabase) return false
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase.from("offers") as any)
      .update({ status: "declined" })
      .eq("id", offerId)
    return !error
  } catch { return false }
}

// ============================================
// STATS
// ============================================

// Get marketplace stats
export async function getMarketplaceStats(): Promise<{
  totalListings: number
  totalVolume: number
  totalTrades: number
  prizePool: number
}> {
  if (!supabase) return { totalListings: 0, totalVolume: 0, totalTrades: 0, prizePool: 0 }
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { count: listingCount } = await (supabase.from("player_cards") as any)
      .select("id", { count: "exact", head: true })
      .eq("is_listed", true)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: tradeStats } = await (supabase.from("trades") as any)
      .select("price, prize_pool_contribution")

    const totalVolume = tradeStats?.reduce((sum: number, t: { price: number }) => sum + Number(t.price), 0) || 0
    const prizePool = tradeStats?.reduce((sum: number, t: { prize_pool_contribution: number }) => sum + Number(t.prize_pool_contribution), 0) || 0

    return {
      totalListings: listingCount || 0,
      totalVolume: Math.round(totalVolume * 100) / 100,
      totalTrades: tradeStats?.length || 0,
      prizePool: Math.round(prizePool * 100) / 100,
    }
  } catch {
    return { totalListings: 0, totalVolume: 0, totalTrades: 0, prizePool: 0 }
  }
}

// Get recent trades
export async function getRecentTrades(limit = 10): Promise<{
  playerId: string
  price: number
  buyerName: string
  tradedAt: string
}[]> {
  if (!supabase) return []
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (supabase.from("trades") as any)
      .select("card_id, price, buyer_id, traded_at, player_cards(player_id), users!trades_buyer_id_fkey(display_name)")
      .order("traded_at", { ascending: false })
      .limit(limit)

    if (!data) return []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return data.map((t: any) => ({
      playerId: t.player_cards?.player_id || "",
      price: Number(t.price),
      buyerName: t.users?.display_name || "Unknown",
      tradedAt: t.traded_at,
    }))
  } catch { return [] }
}
