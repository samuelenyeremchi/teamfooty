// Notification helpers — called from API routes after actions.
// Creates notification rows in Supabase + fans out to Web Push subscriptions.

import { after } from "next/server"
import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"
import { dispatchPushToUser } from "./push-server"

// Route types to the in-app deep-link that makes sense for that notification.
// Navbar's click handler also peels off cardId/playerId to open the composite
// modal on the relevant slide — see slideForType in navbar.tsx.
function deepLinkForType(type: string, data?: Record<string, unknown>): string {
  switch (type) {
    case "trade_sold":
    case "trade_bought":
      return "/profile"
    case "offer_received":
    case "offer_accepted":
    case "offer_countered":
    case "offer_expiring_soon":
      return "/marketplace?tab=offers"
    case "barter_offer_received":
    case "barter_counter_received":
    case "barter_update":
      return "/marketplace?tab=barter"
    case "match_starting":
    case "captain_scored":
      return "/team"
    case "reward_queued":
      return "/profile"
    default:
      if (data && typeof data.playerName === "string") {
        return `/marketplace?q=${encodeURIComponent(data.playerName)}`
      }
      return "/"
  }
}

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

  // Push fan-out happens AFTER the HTTP response is sent — Next.js keeps
  // the serverless function alive until after() resolves, so we don't pay
  // the latency cost on the caller's response time but the push dispatch
  // still reliably completes. Plain fire-and-forget (`void ...`) got
  // frozen mid-request on Vercel after the response shipped; after()
  // explicitly reserves the function lifetime for post-response work.
  //
  // dispatchPushToUser swallows its own errors; the .catch is belt-and-
  // braces for any pathological case.
  after(async () => {
    try {
      await dispatchPushToUser(userId, {
        title,
        body: message,
        tag: type,
        url: deepLinkForType(type, data),
        data: data || undefined,
      })
    } catch (err) {
      logger.warn("push dispatch failed", {
        type,
        userId,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  })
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
