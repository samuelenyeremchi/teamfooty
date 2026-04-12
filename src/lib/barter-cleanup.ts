// Server-side utility: adjust open barter offers when a card is removed (burned/sold)
// Removes the card from offered_card_ids / counter_card_ids arrays.
// If an offer's array becomes empty, auto-cancels it. Notifies affected users.

import { notifyUser } from "./notifications"
import { logger } from "./logger"
import type { SupabaseClient } from "@supabase/supabase-js"

export async function adjustBartersForRemovedCard(db: SupabaseClient, cardId: string) {
  try {
    // Fetch all open barter offers (scale is small enough for full scan)
    const { data: offers } = await db
      .from("open_barter_offers")
      .select("id, offered_card_ids, counter_card_ids, proposer_id, counter_by, wanted_player_id")
      .eq("status", "open")

    if (!offers || offers.length === 0) return

    for (const offer of offers) {
      // Check if this card is in the proposer's offered cards
      if (offer.offered_card_ids?.includes(cardId)) {
        const remaining = offer.offered_card_ids.filter((id: string) => id !== cardId)
        if (remaining.length === 0) {
          // No cards left → cancel the offer
          await db.from("open_barter_offers").update({ status: "cancelled" }).eq("id", offer.id)
          await db.from("barter_messages").insert({
            barter_offer_id: offer.id, sender_id: offer.proposer_id,
            message_type: "cancel", message: "Auto-cancelled: all offered cards were sold or burned",
          })
          notifyUser(
            offer.proposer_id, "system", "Barter Cancelled",
            "Your barter offer was automatically cancelled because all offered cards were sold or burned."
          ).catch(() => {})
        } else {
          // Shrink the offered array
          await db.from("open_barter_offers").update({ offered_card_ids: remaining }).eq("id", offer.id)
          notifyUser(
            offer.proposer_id, "system", "Barter Offer Updated",
            `A card was removed from your barter offer (now ${remaining.length} cards). Please review and adjust your offer.`
          ).catch(() => {})
        }
      }

      // Check if this card is in a counter-offer
      if (offer.counter_card_ids?.includes(cardId)) {
        const remaining = offer.counter_card_ids.filter((id: string) => id !== cardId)
        if (remaining.length === 0) {
          // Clear the counter-offer entirely
          await db.from("open_barter_offers").update({
            counter_card_ids: null, counter_status: null, counter_by: null, counter_message: null,
          }).eq("id", offer.id)
          if (offer.counter_by) {
            notifyUser(
              offer.counter_by, "system", "Counter-Offer Cancelled",
              "Your counter-offer was cancelled because all requested cards were sold or burned."
            ).catch(() => {})
          }
        } else {
          await db.from("open_barter_offers").update({ counter_card_ids: remaining }).eq("id", offer.id)
          if (offer.counter_by) {
            notifyUser(
              offer.counter_by, "system", "Counter-Offer Updated",
              `A card was removed from your counter-offer (now ${remaining.length} cards). Please review.`
            ).catch(() => {})
          }
        }
      }
    }
  } catch (err) {
    logger.error("adjustBartersForRemovedCard error", { cardId, error: err instanceof Error ? err.message : String(err) })
  }
}
