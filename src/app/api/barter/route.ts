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

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    }
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : JSON.stringify(err) }, { status: 500 })
  }
}
