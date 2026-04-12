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

// Pre-built notification creators
export async function notifyCardSold(sellerId: string, playerName: string, price: number) {
  await notifyUser(sellerId, "trade_sold", "Card Sold!", `Your ${playerName} card sold for $${price.toFixed(2)}`, { price })
}

export async function notifyCardBought(buyerId: string, playerName: string, price: number) {
  await notifyUser(buyerId, "trade_bought", "Card Purchased", `You bought ${playerName} for $${price.toFixed(2)}`, { price })
}

export async function notifyOfferReceived(ownerId: string, playerName: string, amount: number) {
  await notifyUser(ownerId, "offer_received", "New Offer", `Someone offered $${amount.toFixed(2)} for your ${playerName}`, { amount })
}

export async function notifyOfferAccepted(buyerId: string, playerName: string, amount: number) {
  await notifyUser(buyerId, "offer_accepted", "Offer Accepted!", `Your offer of $${amount.toFixed(2)} for ${playerName} was accepted`, { amount })
}

export async function notifyScoringUpdate(userId: string, points: number) {
  await notifyUser(userId, "scoring_update", "Points Updated", `Your squad earned ${points} points from recent matches`, { points })
}
