// Notification helpers — called from API routes after actions
// Creates notification rows in Supabase

import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"

export async function notifyUser(
  userId: string,
  type: string,
  title: string,
  message: string,
  data?: Record<string, unknown>
) {
  const db = getServiceClient()
  if (!db) return

  try {
    await db.from("notifications").insert({
      user_id: userId,
      type,
      title,
      message,
      data: data || null,
    })
  } catch (err) {
    logger.error("Failed to create notification", { type, userId, error: err instanceof Error ? err.message : String(err) })
  }
}

/**
 * Shared context payload. When the navbar sees `cardId` on a notification it
 * attempts to open the composite card modal directly; `playerId` is the
 * fallback so seller-side sold-card notifications (where the seller no
 * longer owns the card) can still link to something useful.
 */
type CardContext = { cardId?: string; playerId?: string; playerName?: string }

// Pre-built notification creators
export async function notifyCardSold(sellerId: string, playerName: string, price: number, ctx: CardContext = {}) {
  await notifyUser(sellerId, "trade_sold", "Card Sold!", `Your ${playerName} card sold for $${price.toFixed(2)}`, { price, playerName, ...ctx })
}

export async function notifyCardBought(buyerId: string, playerName: string, price: number, ctx: CardContext = {}) {
  await notifyUser(buyerId, "trade_bought", "Card Purchased", `You bought ${playerName} for $${price.toFixed(2)}`, { price, playerName, ...ctx })
}

export async function notifyOfferReceived(ownerId: string, playerName: string, amount: number, ctx: CardContext = {}) {
  await notifyUser(ownerId, "offer_received", "New Offer", `Someone offered $${amount.toFixed(2)} for your ${playerName}`, { amount, playerName, ...ctx })
}

export async function notifyOfferAccepted(buyerId: string, playerName: string, amount: number, ctx: CardContext = {}) {
  await notifyUser(buyerId, "offer_accepted", "Offer Accepted!", `Your offer of $${amount.toFixed(2)} for ${playerName} was accepted`, { amount, playerName, ...ctx })
}

export async function notifyScoringUpdate(userId: string, points: number) {
  await notifyUser(userId, "scoring_update", "Points Updated", `Your squad earned ${points} points from recent matches`, { points })
}
