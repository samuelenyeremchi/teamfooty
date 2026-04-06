import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth, checkRateLimit } from "@/lib/api-auth"
import { notifyUser } from "@/lib/notifications"
import { getPlayerById } from "@/data/players"

export async function POST(req: NextRequest) {
  const rateCheck = checkRateLimit(req)
  if (!rateCheck.allowed) return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 })

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  try {
    const body = await req.json()
    const { action, userId } = body
    if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

    switch (action) {
      case "propose": {
        // Propose a barter: offer your cards for someone else's card
        const { targetCardId, offeredCardIds } = body
        if (!targetCardId || !offeredCardIds?.length) return NextResponse.json({ error: "targetCardId and offeredCardIds required" }, { status: 400 })

        // Verify target card exists and isn't yours
        const { data: target } = await db.from("player_cards").select("id, owner_id, player_id").eq("id", targetCardId).single()
        if (!target) return NextResponse.json({ error: "Target card not found" }, { status: 404 })
        if (target.owner_id === userId) return NextResponse.json({ error: "Can't barter with yourself" }, { status: 400 })

        // Verify you own all offered cards
        const { data: owned } = await db.from("player_cards").select("id").in("id", offeredCardIds).eq("owner_id", userId)
        if (!owned || owned.length !== offeredCardIds.length) return NextResponse.json({ error: "You don't own all offered cards" }, { status: 403 })

        // Create barter offer
        const { data: offer, error: offerErr } = await db.from("barter_offers").insert({
          proposer_id: userId, target_card_id: targetCardId,
        }).select("id").single()
        if (offerErr) return NextResponse.json({ error: offerErr.message }, { status: 500 })

        // Insert offered cards
        await db.from("barter_offer_cards").insert(
          offeredCardIds.map((cardId: string) => ({ barter_offer_id: offer.id, card_id: cardId }))
        )

        // Notify card owner
        const player = getPlayerById(target.player_id)
        notifyUser(target.owner_id, "offer_received", "Barter Offer", `Someone wants to trade ${offeredCardIds.length} card(s) for your ${player?.shortName || "card"}`).catch(() => {})

        return NextResponse.json({ success: true, offerId: offer.id })
      }

      case "accept": {
        const { offerId } = body
        const { data: offer } = await db.from("barter_offers").select("*").eq("id", offerId).single()
        if (!offer || offer.status !== "pending") return NextResponse.json({ error: "Offer not available" }, { status: 400 })

        // Verify caller owns the target card
        const { data: target } = await db.from("player_cards").select("owner_id").eq("id", offer.target_card_id).single()
        if (!target || target.owner_id !== userId) return NextResponse.json({ error: "Not your card" }, { status: 403 })

        // Get offered cards
        const { data: offeredCards } = await db.from("barter_offer_cards").select("card_id").eq("barter_offer_id", offerId)
        if (!offeredCards?.length) return NextResponse.json({ error: "No cards in offer" }, { status: 400 })

        // Swap ownership: target card → proposer, offered cards → acceptor
        await db.from("player_cards").update({ owner_id: offer.proposer_id, acquired_at: new Date().toISOString() }).eq("id", offer.target_card_id)
        for (const oc of offeredCards) {
          await db.from("player_cards").update({ owner_id: userId, acquired_at: new Date().toISOString() }).eq("id", oc.card_id)
        }

        await db.from("barter_offers").update({ status: "accepted" }).eq("id", offerId)

        notifyUser(offer.proposer_id, "offer_accepted", "Barter Accepted!", "Your barter offer was accepted!").catch(() => {})
        return NextResponse.json({ success: true })
      }

      case "decline": {
        const { offerId } = body
        const { data: offer } = await db.from("barter_offers").select("target_card_id").eq("id", offerId).single()
        if (!offer) return NextResponse.json({ error: "Offer not found" }, { status: 404 })

        const { data: target } = await db.from("player_cards").select("owner_id").eq("id", offer.target_card_id).single()
        if (!target || target.owner_id !== userId) return NextResponse.json({ error: "Not your card" }, { status: 403 })

        await db.from("barter_offers").update({ status: "declined" }).eq("id", offerId)
        return NextResponse.json({ success: true })
      }

      case "cancel": {
        const { offerId } = body
        const { data: offer } = await db.from("barter_offers").select("proposer_id").eq("id", offerId).single()
        if (!offer || offer.proposer_id !== userId) return NextResponse.json({ error: "Not your offer" }, { status: 403 })
        await db.from("barter_offers").update({ status: "cancelled" }).eq("id", offerId)
        return NextResponse.json({ success: true })
      }

      case "get-offers": {
        const { cardId } = body
        const { data: offers } = await db.from("barter_offers")
          .select("id, proposer_id, target_card_id, status, created_at, expires_at")
          .eq("target_card_id", cardId).eq("status", "pending")
          .order("created_at", { ascending: false })

        // Get offered cards for each offer
        const result = []
        for (const offer of offers || []) {
          const { data: cards } = await db.from("barter_offer_cards").select("card_id").eq("barter_offer_id", offer.id)
          const { data: proposer } = await db.from("users").select("display_name").eq("id", offer.proposer_id).single()
          result.push({ ...offer, proposerName: proposer?.display_name || "Unknown", offeredCardIds: cards?.map((c) => c.card_id) || [] })
        }
        return NextResponse.json({ offers: result })
      }

      // ============================================
      // OPEN BARTER OFFERS (player-level)
      // ============================================

      case "create-open-barter": {
        const { wantedPlayerId, offeredCardIds } = body
        if (!wantedPlayerId || !offeredCardIds?.length) return NextResponse.json({ error: "wantedPlayerId and offeredCardIds required" }, { status: 400 })

        // Verify ownership of offered cards
        const { data: owned } = await db.from("player_cards").select("id").in("id", offeredCardIds).eq("owner_id", userId)
        if (!owned || owned.length !== offeredCardIds.length) return NextResponse.json({ error: "You don't own all offered cards" }, { status: 403 })

        await db.from("open_barter_offers").insert({
          proposer_id: userId, wanted_player_id: wantedPlayerId, offered_card_ids: offeredCardIds,
        })
        return NextResponse.json({ success: true })
      }

      case "get-open-barters": {
        const { playerId: barterPlayerId } = body
        let query = db.from("open_barter_offers").select("*").eq("status", "open")
        if (barterPlayerId) query = query.eq("wanted_player_id", barterPlayerId)
        const { data: barters } = await query.order("created_at", { ascending: false }).limit(20)

        // Get proposer names + resolve offered card details
        const proposerIds = [...new Set((barters || []).map((b: { proposer_id: string }) => b.proposer_id))]
        const { data: proposers } = proposerIds.length > 0
          ? await db.from("users").select("id, display_name").in("id", proposerIds) : { data: [] }
        const proposerMap = new Map(proposers?.map((p: { id: string; display_name: string }) => [p.id, p.display_name]) || [])

        return NextResponse.json({
          offers: (barters || []).map((b: { proposer_id: string; offered_card_ids: string[] }) => ({
            ...b,
            proposerName: proposerMap.get(b.proposer_id) || "Unknown",
            offeredCount: b.offered_card_ids?.length || 0,
          })),
        })
      }

      case "accept-open-barter": {
        const { offerId: barterId, cardId: myCardId } = body

        const { data: barter } = await db.from("open_barter_offers").select("*").eq("id", barterId).single()
        if (!barter || barter.status !== "open") return NextResponse.json({ error: "Offer not available" }, { status: 400 })

        // Verify acceptor owns a card of the wanted player
        const { data: myCard } = await db.from("player_cards").select("id, player_id, owner_id").eq("id", myCardId).single()
        if (!myCard || myCard.owner_id !== userId) return NextResponse.json({ error: "Not your card" }, { status: 403 })
        if (myCard.player_id !== barter.wanted_player_id) return NextResponse.json({ error: "Card doesn't match wanted player" }, { status: 400 })

        // Swap: my card → proposer, offered cards → me
        await db.from("player_cards").update({ owner_id: barter.proposer_id, acquired_at: new Date().toISOString() }).eq("id", myCardId)
        for (const offeredId of barter.offered_card_ids) {
          await db.from("player_cards").update({ owner_id: userId, acquired_at: new Date().toISOString() }).eq("id", offeredId)
        }

        await db.from("open_barter_offers").update({ status: "accepted", accepted_by: userId, accepted_card_id: myCardId }).eq("id", barterId)

        notifyUser(barter.proposer_id, "offer_accepted", "Barter Accepted!", `Your barter offer was accepted!`).catch(() => {})
        return NextResponse.json({ success: true })
      }

      case "cancel-open-barter": {
        const { offerId: cancelBarterId } = body
        const { data: barter } = await db.from("open_barter_offers").select("proposer_id").eq("id", cancelBarterId).single()
        if (!barter || barter.proposer_id !== userId) return NextResponse.json({ error: "Not your offer" }, { status: 403 })
        await db.from("open_barter_offers").update({ status: "cancelled" }).eq("id", cancelBarterId)
        return NextResponse.json({ success: true })
      }

      // ============================================
      // NEGOTIATION: Counter-offers
      // ============================================

      case "counter-offer": {
        // Card owner doesn't like the offered cards, proposes different ones
        const { offerId: counterOfferId, wantedCardIds, message } = body
        if (!counterOfferId || !wantedCardIds?.length) return NextResponse.json({ error: "offerId and wantedCardIds required" }, { status: 400 })

        const { data: barter } = await db.from("open_barter_offers").select("*").eq("id", counterOfferId).single()
        if (!barter || barter.status !== "open") return NextResponse.json({ error: "Offer not available" }, { status: 400 })

        // Verify counter-offerer owns a card of the wanted player
        const { data: myCards } = await db.from("player_cards").select("id, player_id").eq("owner_id", userId)
        const hasWantedPlayer = myCards?.some((c) => c.player_id === barter.wanted_player_id)
        if (!hasWantedPlayer) return NextResponse.json({ error: "You don't own the wanted player card" }, { status: 403 })

        // Verify the wanted cards belong to the proposer
        const { data: proposerCards } = await db.from("player_cards").select("id").in("id", wantedCardIds).eq("owner_id", barter.proposer_id)
        if (!proposerCards || proposerCards.length !== wantedCardIds.length) {
          return NextResponse.json({ error: "Some requested cards don't belong to the proposer" }, { status: 400 })
        }

        // Save counter-offer
        await db.from("open_barter_offers").update({
          counter_by: userId,
          counter_card_ids: wantedCardIds,
          counter_message: message || null,
          counter_status: "pending",
        }).eq("id", counterOfferId)

        notifyUser(barter.proposer_id, "offer_received", "Counter Offer!", `Someone wants different cards for your barter. Check your offers.`).catch(() => {})
        return NextResponse.json({ success: true })
      }

      case "accept-counter": {
        // Original proposer accepts the counter-offer
        const { offerId: acceptCounterId } = body

        const { data: barter } = await db.from("open_barter_offers").select("*").eq("id", acceptCounterId).single()
        if (!barter) return NextResponse.json({ error: "Offer not found" }, { status: 404 })
        if (barter.proposer_id !== userId) return NextResponse.json({ error: "Not your offer to accept counter on" }, { status: 403 })
        if (barter.counter_status !== "pending") return NextResponse.json({ error: "No pending counter-offer" }, { status: 400 })

        // Find the counter-offerer's card of the wanted player
        const { data: counterCards } = await db.from("player_cards")
          .select("id, player_id")
          .eq("owner_id", barter.counter_by)
          .eq("player_id", barter.wanted_player_id)
          .limit(1)
        if (!counterCards?.length) return NextResponse.json({ error: "Counter-offerer no longer has the wanted card" }, { status: 400 })

        const theirCardId = counterCards[0].id

        // Swap: their wanted player card → proposer, counter_card_ids → counter-offerer
        await db.from("player_cards").update({ owner_id: userId, acquired_at: new Date().toISOString() }).eq("id", theirCardId)
        for (const cardId of barter.counter_card_ids) {
          await db.from("player_cards").update({ owner_id: barter.counter_by, acquired_at: new Date().toISOString() }).eq("id", cardId)
        }

        await db.from("open_barter_offers").update({ status: "accepted", counter_status: "accepted" }).eq("id", acceptCounterId)
        notifyUser(barter.counter_by, "offer_accepted", "Counter Accepted!", "Your counter-offer was accepted! Cards swapped.").catch(() => {})
        return NextResponse.json({ success: true })
      }

      case "decline-counter": {
        const { offerId: declineCounterId } = body
        const { data: barter } = await db.from("open_barter_offers").select("proposer_id").eq("id", declineCounterId).single()
        if (!barter || barter.proposer_id !== userId) return NextResponse.json({ error: "Not your offer" }, { status: 403 })
        await db.from("open_barter_offers").update({ counter_status: "declined", counter_by: null, counter_card_ids: null }).eq("id", declineCounterId)
        return NextResponse.json({ success: true })
      }

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    }
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : JSON.stringify(err) }, { status: 500 })
  }
}
