import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"

export const maxDuration = 60
import { getPlayerById } from "@/data/players"
import { logger } from "@/lib/logger"
import { errorResponse } from "@/lib/api-errors"
import { barterSchemas, parseBody } from "@/lib/api-schemas"
import { settleBarterOnChain, recordOnChainResult, type OnChainSettleResult } from "./settlement"

// On-chain swap helpers (settleBarterOnChain + recordOnChainResult) live in
// ./settlement.ts so this file can stay focused on the dispatch + per-action
// handlers.

// Perceived value score for sorting offers
const RANK_VALUE: Record<string, number> = {
  "world-class": 100, "elite": 40, "first-team": 15, "squad-player": 5,
}

function calculateOfferValue(cardPlayerIds: string[]): number {
  return cardPlayerIds.reduce((total, pid) => {
    const player = getPlayerById(pid)
    return total + (player ? (RANK_VALUE[player.rank] || 5) : 5)
  }, 0)
}

// Read-only actions that don't require authentication
const PUBLIC_ACTIONS = new Set(["get-open-barters"])

/**
 * Barter can't settle.
 *
 * A swap moves cards between two wallets, and the server has no way to
 * do that: `adminTransfer` was removed from the cards contract because
 * it could move any holder's cards without their approval. What was
 * left committed the swap in the database and left the chain saying
 * both cards never moved.
 *
 * Barter is worth having — it is the zero-fee half of the marketplace —
 * and it comes back when there is an atomic two-way ERC-1155 swap to
 * settle against. `TeamFootyMarket` handles a one-way sale only.
 *
 * Migration 079 refuses `execute_barter_swap` at the database, which is
 * what holds if this route is bypassed.
 */
function barterRetired(): NextResponse {
  return NextResponse.json(
    {
      error:
        "Barter is paused until card-for-card swaps can settle on-chain. Listings still work.",
      code: "RETIRED_OFFCHAIN_TRADE",
    },
    { status: 410 },
  )
}

export async function POST(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  try {
    const body = await req.json()
    const { action, userId } = body

    // Resolve auth before applying the rate-limit cap so the bucket
    // is per-user (privyId) instead of per-IP. The previous ordering
    // applied the limit IP-only, which lumped every signed-in user
    // behind the same NAT / CGNAT into one global bucket.
    //
    // Read-only actions (get-open-barters) are fired on every card
    // modal open — putting them in the "trade" bucket (60/min) is
    // unnecessarily tight. Apply "mutation" (also 60/min today, but
    // separately tuneable) so heavier write actions keep the trade
    // preset below.
    let rateLimitIdentity: string | null = null
    let auth: Awaited<ReturnType<typeof verifyAuth>> | null = null
    if (!PUBLIC_ACTIONS.has(action)) {
      auth = await verifyAuth(req)
      if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
      rateLimitIdentity = auth.privyId ?? null
    }
    const rl = await enforceRateLimit(req, PUBLIC_ACTIONS.has(action) ? "mutation" : "trade", rateLimitIdentity)
    if (rl) return rl

    // Only require auth for non-public actions
    if (!PUBLIC_ACTIONS.has(action)) {
      // auth resolved above; narrow non-null for the rest of this block.
      if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
      if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

      // Every auth-required action MUST have a schema in barterSchemas.
      // A missing entry used to silently skip validation; force a 400
      // so adding a switch case without a schema fails loud in dev.
      const schema = barterSchemas[action as keyof typeof barterSchemas]
      if (!schema) {
        return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 })
      }
      const v = parseBody(schema, body)
      if (v.error) return v.error

      if (auth.privyId && auth.privyId !== "unverified") {
        const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
        if (!authUser || authUser.id !== userId) return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
      }
    }

    switch (action) {

      // CREATE open barter offer
      case "create-open-barter": {
        // Retired — see barterRetired() above.
        logger.warn("barter: retired off-chain action", { action, userId })
        return barterRetired()
      }

      // GET open barter offers for a player
      case "get-open-barters": {
        const { playerId: barterPlayerId } = body
        let query = db.from("open_barter_offers").select("*").eq("status", "open")
        if (barterPlayerId) query = query.eq("wanted_player_id", barterPlayerId)
        const { data: barters } = await query.order("created_at", { ascending: false }).limit(20)

        // Get proposer names + calculate value
        const proposerIds = [...new Set((barters || []).map((b: { proposer_id: string }) => b.proposer_id))]
        const { data: proposers } = proposerIds.length > 0
          ? await db.from("users").select("id, display_name").in("id", proposerIds) : { data: [] }
        const proposerMap = new Map(proposers?.map((p: { id: string; display_name: string }) => [p.id, p.display_name]) || [])

        // Resolve offered card player_ids for value calculation
        const allCardIds = (barters || []).flatMap((b: { offered_card_ids: string[] }) => b.offered_card_ids || [])
        const { data: cardDetails } = allCardIds.length > 0
          ? await db.from("player_cards").select("id, player_id").in("id", allCardIds) : { data: [] }
        const cardPlayerMap = new Map(cardDetails?.map((c: { id: string; player_id: string }) => [c.id, c.player_id]) || [])

        // Build card detail map for rendering
        const cardDetailMap: Record<string, { playerId: string; playerName: string; rank: string; position: string; rating: number }> = {}
        for (const cd of cardDetails || []) {
          const p = getPlayerById(cd.player_id)
          if (p) cardDetailMap[cd.id] = { playerId: cd.player_id, playerName: p.shortName, rank: p.rank, position: p.position, rating: p.rating }
        }

        const enriched = (barters || []).map((b: { proposer_id: string; offered_card_ids: string[]; counter_status?: string }) => {
          const cardPlayerIds = (b.offered_card_ids || []).map((id: string) => cardPlayerMap.get(id)).filter(Boolean) as string[]
          return {
            ...b,
            proposerName: proposerMap.get(b.proposer_id) || "Unknown",
            offeredCount: b.offered_card_ids?.length || 0,
            perceivedValue: calculateOfferValue(cardPlayerIds),
            offeredCards: (b.offered_card_ids || []).map((id: string) => cardDetailMap[id]).filter(Boolean),
          }
        })

        // Sort by perceived value (highest first)
        enriched.sort((a: { perceivedValue: number }, b: { perceivedValue: number }) => b.perceivedValue - a.perceivedValue)

        return NextResponse.json({ offers: enriched })
      }

      // ACCEPT barter offer directly
      case "accept-open-barter": {
        // Retired — see barterRetired() above.
        logger.warn("barter: retired off-chain action", { action, userId })
        return barterRetired()
      }

      // NEGOTIATE: Send a counter-offer (either party)
      case "negotiate": {
        // Retired — see barterRetired() above.
        logger.warn("barter: retired off-chain action", { action, userId })
        return barterRetired()
      }

      // ACCEPT the latest counter-offer
      case "accept-counter": {
        // Retired — see barterRetired() above.
        logger.warn("barter: retired off-chain action", { action, userId })
        return barterRetired()
      }

      // GET negotiation thread
      case "get-thread": {
        const { offerId: threadId } = body

        // Get the barter offer first to verify ownership
        const { data: offerData } = await db.from("open_barter_offers").select("*").eq("id", threadId).single()
        if (!offerData) return NextResponse.json({ error: "Barter not found" }, { status: 404 })

        // Participants: proposer (who made the barter), counter_by (who
        // already stepped into the negotiation), OR a user who owns a
        // card of the `wanted_player_id` — they're the pool of eligible
        // responders and need to see the current offer before deciding
        // whether to accept / counter / ignore. Without this the
        // "Barter · On My Cards" entry point couldn't load the thread.
        const isProposerOrCounter =
          offerData.proposer_id === userId || offerData.counter_by === userId
        if (!isProposerOrCounter) {
          const { data: myCardOfWanted } = await db
            .from("player_cards")
            .select("id")
            .eq("owner_id", userId)
            .eq("player_id", offerData.wanted_player_id)
            .limit(1)
            .maybeSingle()
          if (!myCardOfWanted) {
            return NextResponse.json({ error: "Not a participant in this barter" }, { status: 403 })
          }
        }

        const { data: messages } = await db.from("barter_messages")
          .select("*").eq("barter_offer_id", threadId).order("created_at", { ascending: true })

        const senderIds = [...new Set((messages || []).map((m: { sender_id: string }) => m.sender_id))]
        const { data: senders } = senderIds.length > 0
          ? await db.from("users").select("id, display_name").in("id", senderIds) : { data: [] }
        const senderMap = new Map(senders?.map((s: { id: string; display_name: string }) => [s.id, s.display_name]) || [])

        // Resolve all card IDs from messages to player details
        const allCardIds = (messages || []).flatMap((m: { offered_card_ids?: string[] }) => m.offered_card_ids || [])
        // Also include the barter offer's current offered_card_ids and counter_card_ids
        if (offerData?.offered_card_ids) allCardIds.push(...offerData.offered_card_ids)
        if (offerData?.counter_card_ids) allCardIds.push(...offerData.counter_card_ids)

        const uniqueCardIds = [...new Set(allCardIds)]
        const { data: cardDetails } = uniqueCardIds.length > 0
          ? await db.from("player_cards").select("id, player_id, owner_id").in("id", uniqueCardIds) : { data: [] }

        const cardMap: Record<string, { playerId: string; playerName: string; rank: string; position: string; rating: number }> = {}
        for (const cd of cardDetails || []) {
          const player = getPlayerById(cd.player_id)
          if (player) {
            cardMap[cd.id] = { playerId: cd.player_id, playerName: player.shortName, rank: player.rank, position: player.position, rating: player.rating }
          }
        }

        return NextResponse.json({
          offer: offerData,
          messages: (messages || []).map((m: { sender_id: string; offered_card_ids?: string[] }) => ({
            ...m,
            senderName: senderMap.get(m.sender_id) || "Unknown",
            cards: (m.offered_card_ids || []).map((id: string) => cardMap[id] || null).filter(Boolean),
          })),
          cardMap,
          currentOffer: (offerData?.offered_card_ids || []).map((id: string) => cardMap[id] || null).filter(Boolean),
          counterOffer: (offerData?.counter_card_ids || []).map((id: string) => cardMap[id] || null).filter(Boolean),
        })
      }

      // CANCEL barter offer
      case "cancel-open-barter": {
        const { offerId: cancelId } = body
        const { data: barter } = await db.from("open_barter_offers").select("proposer_id").eq("id", cancelId).single()
        if (!barter || barter.proposer_id !== userId) return NextResponse.json({ error: "Not your offer" }, { status: 403 })
        await db.from("open_barter_offers").update({ status: "cancelled" }).eq("id", cancelId)
        await db.from("barter_messages").insert({ barter_offer_id: cancelId, sender_id: userId, message_type: "cancel" })
        return NextResponse.json({ success: true })
      }

      // RETRY on-chain settlement for a barter whose DB swap committed but
      // whose NFT transfers failed. Callable by either participant of the
      // barter. Idempotent — if chain is already settled we're a no-op.
      case "retry-on-chain-barter": {
        const { offerId: retryId } = body
        if (!retryId) return NextResponse.json({ error: "offerId required" }, { status: 400 })

        const { data: barter } = await db.from("open_barter_offers")
          .select("*").eq("id", retryId).single()
        if (!barter) return NextResponse.json({ error: "Barter not found" }, { status: 404 })
        if (barter.on_chain_status === "settled") {
          return NextResponse.json({ success: true, alreadySettled: true })
        }

        // Only the two parties involved can retry. For counter-accepts the
        // parties are proposer + counter_by; for direct accepts it's
        // proposer + accepted_by.
        const participants = new Set([
          barter.proposer_id,
          barter.accepted_by,
          barter.counter_by,
        ].filter(Boolean) as string[])
        if (!participants.has(userId)) {
          return NextResponse.json({ error: "Not a participant in this barter" }, { status: 403 })
        }

        // Reconstruct the swap direction from the barter row, keyed on who
        // committed the accept (accepted_by). Counter-accepted takes
        // priority because it supersedes the original offer.
        let giverCards: string[]
        let receiverCards: string[]
        let giverId: string
        let receiverId: string
        if (barter.counter_status === "accepted" && barter.accepted_by && barter.accepted_card_id) {
          if (barter.accepted_by === barter.proposer_id) {
            // Proposer accepted the counter: they gave counter_card_ids and
            // received the wanted-player card from counter_by.
            giverCards = barter.counter_card_ids || []
            receiverCards = [barter.accepted_card_id]
            giverId = barter.proposer_id
            receiverId = barter.counter_by!
          } else {
            // Counter-party backed off their counter and took the original
            // offer: they gave the wanted card, got offered_card_ids.
            giverCards = [barter.accepted_card_id]
            receiverCards = barter.offered_card_ids || []
            giverId = barter.accepted_by
            receiverId = barter.proposer_id
          }
        } else if (barter.accepted_by && barter.accepted_card_id) {
          // Direct accept: accepted_by gave accepted_card_id, got proposer's offered_card_ids
          giverCards = [barter.accepted_card_id]
          receiverCards = barter.offered_card_ids || []
          giverId = barter.accepted_by
          receiverId = barter.proposer_id
        } else {
          return NextResponse.json({ error: "Barter not in a settled-in-DB state" }, { status: 400 })
        }

        await db.from("open_barter_offers").update({
          on_chain_status: "pending",
          on_chain_attempt_count: (barter.on_chain_attempt_count ?? 0) + 1,
        }).eq("id", retryId)

        let onChain: OnChainSettleResult = { success: true, txHashes: [], errors: [] }
        try {
          onChain = await settleBarterOnChain(db, giverCards, receiverCards, giverId, receiverId)
        } catch (e) {
          onChain = { success: false, txHashes: [], errors: [`threw: ${String(e)}`] }
        }
        await recordOnChainResult(db, retryId, onChain)

        return NextResponse.json({ success: onChain.success, onChain })
      }

      // LEGACY: Direct card-for-card barter (kept for backward compat)
      case "propose": {
        // Retired — see barterRetired() above.
        logger.warn("barter: retired off-chain action", { action, userId })
        return barterRetired()
      }

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    }
  } catch (err) {
    return errorResponse(err, "Barter API error")
  }
}
