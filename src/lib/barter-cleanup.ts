// Server-side utility: adjust open barter offers when a card is removed (burned/sold)
// Removes the card from offered_card_ids / counter_card_ids arrays.
// If an offer's array becomes empty, auto-cancels it. Notifies affected users.

import { notifyUser } from "./notifications"
import { getPlayerById } from "@/data/players"
import { logger } from "./logger"
import type { SupabaseClient } from "@supabase/supabase-js"

/** Look up player name from a card ID */
async function getCardPlayerName(db: SupabaseClient, cardId: string): Promise<string> {
  try {
    const { data } = await db.from("player_cards").select("player_id").eq("id", cardId).single()
    if (data?.player_id) {
      const player = getPlayerById(data.player_id)
      return player?.name || data.player_id
    }
  } catch { /* fall through */ }
  return "a card"
}

/** Look up wanted player name from a player ID */
function getWantedPlayerName(wantedPlayerId: string | null): string {
  if (!wantedPlayerId) return "a player"
  const player = getPlayerById(wantedPlayerId)
  return player?.name || wantedPlayerId
}

export async function adjustBartersForRemovedCard(db: SupabaseClient, cardId: string) {
  try {
    // Fetch all open barter offers (scale is small enough for full scan)
    const { data: offers } = await db
      .from("open_barter_offers")
      .select("id, offered_card_ids, counter_card_ids, proposer_id, counter_by, wanted_player_id")
      .eq("status", "open")

    if (!offers || offers.length === 0) return

    // Look up the burned card's player name once
    const burnedPlayerName = await getCardPlayerName(db, cardId)

    for (const offer of offers) {
      const wantedName = getWantedPlayerName(offer.wanted_player_id)

      // Check if this card is in the proposer's offered cards
      if (offer.offered_card_ids?.includes(cardId)) {
        const remaining = offer.offered_card_ids.filter((id: string) => id !== cardId)
        if (remaining.length === 0) {
          // No cards left → cancel the offer
          await db.from("open_barter_offers").update({ status: "cancelled" }).eq("id", offer.id)
          await db.from("barter_messages").insert({
            barter_offer_id: offer.id, sender_id: offer.proposer_id,
            message_type: "cancel", message: `Auto-cancelled: ${burnedPlayerName} was burned/sold (no cards left)`,
          })
          notifyUser(
            offer.proposer_id, "barter_update", "Barter Cancelled",
            `Your barter offer for ${wantedName} was cancelled — ${burnedPlayerName} was burned/sold and no offered cards remain.`
          ).catch(() => {})
        } else {
          // Shrink the offered array
          await db.from("open_barter_offers").update({ offered_card_ids: remaining }).eq("id", offer.id)
          notifyUser(
            offer.proposer_id, "barter_update", "Update Barter Offer",
            `${burnedPlayerName} was burned/sold and removed from your offer for ${wantedName} (${remaining.length} card${remaining.length > 1 ? "s" : ""} remaining). Review your offer.`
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
              offer.counter_by, "barter_update", "Counter-Offer Cancelled",
              `Your counter-offer for ${wantedName} was cancelled — ${burnedPlayerName} was burned/sold.`
            ).catch(() => {})
          }
        } else {
          await db.from("open_barter_offers").update({ counter_card_ids: remaining }).eq("id", offer.id)
          if (offer.counter_by) {
            notifyUser(
              offer.counter_by, "barter_update", "Counter-Offer Updated",
              `${burnedPlayerName} was removed from your counter-offer for ${wantedName} (${remaining.length} card${remaining.length > 1 ? "s" : ""} remaining).`
            ).catch(() => {})
          }
        }
      }
    }
  } catch (err) {
    logger.error("adjustBartersForRemovedCard error", { cardId, error: err instanceof Error ? err.message : String(err) })
  }
}
