import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"

export const maxDuration = 60
import { transferCardsBatch, mintCardToUser, getPublicClient } from "@/lib/chain"
import { CONTRACTS, areContractsDeployed } from "@/lib/contracts"
import { notifyUser } from "@/lib/notifications"
import { getPlayerById } from "@/data/players"
import { RANK_LABELS, type PlayerRank } from "@/types"
import { adjustBartersForRemovedCard } from "@/lib/barter-cleanup"
import { logger } from "@/lib/logger"
import { errorResponse, supabaseErrorResponse } from "@/lib/api-errors"
import { barterSchemas, parseBody } from "@/lib/api-schemas"
import type { SupabaseClient } from "@supabase/supabase-js"

/** Aggregated outcome of a barter's on-chain half.
 *  - `success` means every token the swap needed either transferred or was
 *    minted-to-recipient successfully.
 *  - Failures are collected per-leg so we can write them to the barter row
 *    and expose them for retry. */
type OnChainSettleResult = {
  success: boolean
  txHashes: string[]
  errors: string[]
}

// Transfer a batch of cards on-chain, minting any that the sender doesn't hold.
// Returns aggregated tx hashes + any errors per leg. When the sender is missing
// a token but the mint-to-recipient recovery succeeds, we still count it as a
// success — the receiver gets their NFT either way.
async function transferOrMintBatch(
  fromWallet: string,
  toWallet: string,
  tokenIds: number[]
): Promise<OnChainSettleResult> {
  const out: OnChainSettleResult = { success: true, txHashes: [], errors: [] }
  if (tokenIds.length === 0 || !areContractsDeployed()) return out
  const publicClient = getPublicClient()

  // Check which tokens the sender actually holds on-chain
  const heldTokenIds: number[] = []
  const unheldTokenIds: number[] = []

  for (const tid of tokenIds) {
    try {
      const balance = await publicClient.readContract({
        address: CONTRACTS.playerCards.address,
        abi: CONTRACTS.playerCards.abi,
        functionName: "balanceOf",
        args: [fromWallet as `0x${string}`, BigInt(tid)],
      })
      if (Number(balance) > 0) {
        heldTokenIds.push(tid)
      } else {
        unheldTokenIds.push(tid)
      }
    } catch {
      unheldTokenIds.push(tid) // Can't verify — mint directly
    }
  }

  // Transfer tokens the sender holds. Use helper so we get explicit gas
  // (bypasses eth_estimateGas rejections) and an on-chain revert check.
  if (heldTokenIds.length > 0) {
    const result = await transferCardsBatch(fromWallet, toWallet, heldTokenIds)
    if (result.success) {
      if (result.txHash) out.txHashes.push(result.txHash)
    } else {
      logger.warn("Barter batch transfer failed, falling back to mint", { error: result.error, tokenIds: heldTokenIds })
      // Transfer reverted/errored: mint these directly to the recipient so the swap still settles
      unheldTokenIds.push(...heldTokenIds)
    }
  }

  // Mint directly to recipient for tokens the sender doesn't hold.
  // Sequential to avoid admin-wallet nonce races.
  for (const tid of unheldTokenIds) {
    const r = await mintCardToUser(toWallet, tid)
    if (r.success) {
      if (r.txHash) out.txHashes.push(r.txHash)
    } else {
      out.success = false
      out.errors.push(`token=${tid}: ${r.error ?? "mint failed"}`)
      logger.warn("Barter direct mint failed", { tokenId: tid, error: r.error, txHash: r.txHash })
    }
  }

  return out
}

// On-chain NFT swap for barter trades. Returns aggregated status from both
// legs so the caller can record it on the barter row and surface it to the UI.
async function settleBarterOnChain(
  db: SupabaseClient,
  giverCardIds: string[],
  receiverCardIds: string[],
  giverId: string,
  receiverId: string
): Promise<OnChainSettleResult> {
  const out: OnChainSettleResult = { success: true, txHashes: [], errors: [] }
  const allCardIds = [...giverCardIds, ...receiverCardIds].filter(Boolean)
  if (allCardIds.length === 0) return out

  const { data: cards } = await db.from("player_cards").select("id, token_id").in("id", allCardIds)
  const tokenMap = new Map(cards?.map((c) => [c.id, c.token_id]) || [])

  const { data: users } = await db.from("users").select("id, wallet_address").in("id", [giverId, receiverId])
  const giverWallet = users?.find((u) => u.id === giverId)?.wallet_address
  const receiverWallet = users?.find((u) => u.id === receiverId)?.wallet_address
  if (!giverWallet || !receiverWallet) {
    return { success: false, txHashes: [], errors: [`missing wallet: giver=${!!giverWallet} receiver=${!!receiverWallet}`] }
  }

  // Transfer giver's cards → receiver (mint if sender doesn't hold on-chain)
  // Run sequentially to avoid admin wallet nonce collisions
  const giverTokenIds = giverCardIds.map((id) => tokenMap.get(id)).filter(Boolean) as number[]
  if (giverTokenIds.length > 0) {
    try {
      const r = await transferOrMintBatch(giverWallet, receiverWallet, giverTokenIds)
      out.txHashes.push(...r.txHashes)
      if (!r.success) { out.success = false; out.errors.push(...r.errors.map((e) => `giver→receiver: ${e}`)) }
    } catch (e) {
      out.success = false
      out.errors.push(`giver→receiver threw: ${String(e)}`)
      logger.warn("Barter on-chain (giver→receiver) failed", { error: String(e) })
    }
  }

  // Transfer receiver's cards → giver (mint if sender doesn't hold on-chain)
  const receiverTokenIds = receiverCardIds.map((id) => tokenMap.get(id)).filter(Boolean) as number[]
  if (receiverTokenIds.length > 0) {
    try {
      const r = await transferOrMintBatch(receiverWallet, giverWallet, receiverTokenIds)
      out.txHashes.push(...r.txHashes)
      if (!r.success) { out.success = false; out.errors.push(...r.errors.map((e) => `receiver→giver: ${e}`)) }
    } catch (e) {
      out.success = false
      out.errors.push(`receiver→giver threw: ${String(e)}`)
      logger.warn("Barter on-chain (receiver→giver) failed", { error: String(e) })
    }
  }

  return out
}

// Write the on-chain settlement result onto the barter row so the UI can
// surface failures and a retry sweep can find them.
async function recordOnChainResult(
  db: SupabaseClient,
  offerId: string,
  result: OnChainSettleResult,
) {
  await db.from("open_barter_offers").update({
    on_chain_status: result.success ? "settled" : "failed",
    on_chain_tx_hashes: result.txHashes.length ? result.txHashes : null,
    on_chain_error: result.errors.length ? result.errors.join(" | ").slice(0, 2000) : null,
    on_chain_settled_at: result.success ? new Date().toISOString() : null,
  }).eq("id", offerId)
}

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

export async function POST(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  try {
    const body = await req.json()
    const { action, userId } = body

    // Read-only actions (get-open-barters) are fired on every card
    // modal open — putting them in the "trade" bucket (20/min) drags
    // normal browsing into rate-limit jail. Apply the more generous
    // "mutation" bucket (60/min) for public reads; the heavier write
    // actions keep the strict trade limit below.
    const rl = await enforceRateLimit(req, PUBLIC_ACTIONS.has(action) ? "mutation" : "trade")
    if (rl) return rl

    // Only require auth for non-public actions
    if (!PUBLIC_ACTIONS.has(action)) {
      const auth = await verifyAuth(req)
      if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
      if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

      const schema = barterSchemas[action as keyof typeof barterSchemas]
      if (schema) {
        const v = parseBody(schema, body)
        if (v.error) return v.error
      }

      if (auth.privyId && auth.privyId !== "unverified") {
        const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
        if (!authUser || authUser.id !== userId) return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
      }
    }

    switch (action) {

      // ============================================
      // CREATE open barter offer
      // ============================================
      case "create-open-barter": {
        const { wantedPlayerId, offeredCardIds } = body
        if (!wantedPlayerId || !offeredCardIds?.length) return NextResponse.json({ error: "wantedPlayerId and offeredCardIds required" }, { status: 400 })

        const { data: owned, error: ownErr } = await db.from("player_cards").select("id, player_id").in("id", offeredCardIds).eq("owner_id", userId)
        if (ownErr) return supabaseErrorResponse(ownErr, "Barter ownership check failed", { userId, offeredCardIds })
        if (!owned || owned.length !== offeredCardIds.length) {
          const ownedIds = new Set((owned || []).map((c: { id: string }) => c.id))
          const missing = offeredCardIds.filter((id: string) => !ownedIds.has(id))
          logger.warn("Barter card ownership mismatch", { userId, expected: offeredCardIds.length, found: owned?.length || 0, missingIds: missing })
          return NextResponse.json({ error: `You don't own all offered cards (${owned?.length || 0}/${offeredCardIds.length} found). Try refreshing your cards.` }, { status: 403 })
        }

        const { data: offer, error: err } = await db.from("open_barter_offers").insert({
          proposer_id: userId, wanted_player_id: wantedPlayerId, offered_card_ids: offeredCardIds,
        }).select("id").single()
        if (err) return supabaseErrorResponse(err, "Barter open-offer insert failed", { userId, wantedPlayerId })

        // Log initial message in thread
        await db.from("barter_messages").insert({
          barter_offer_id: offer.id, sender_id: userId, message_type: "initial", offered_card_ids: offeredCardIds,
        })

        return NextResponse.json({ success: true, offerId: offer.id })
      }

      // ============================================
      // GET open barter offers for a player
      // ============================================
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

      // ============================================
      // ACCEPT barter offer directly
      // ============================================
      case "accept-open-barter": {
        const { offerId: acceptId, cardId: myCardId } = body

        const { data: barter } = await db.from("open_barter_offers").select("*").eq("id", acceptId).single()
        if (!barter || barter.status !== "open") return NextResponse.json({ error: "Offer not available" }, { status: 400 })

        const { data: myCard } = await db.from("player_cards").select("id, player_id, owner_id").eq("id", myCardId).single()
        if (!myCard || myCard.owner_id !== userId) return NextResponse.json({ error: "Not your card" }, { status: 403 })
        if (myCard.player_id !== barter.wanted_player_id) return NextResponse.json({ error: "Card doesn't match wanted player" }, { status: 400 })

        // Atomic swap: my card → proposer, proposer's offered cards → me
        const { data: swapResult, error: swapErr } = await db.rpc("execute_barter_swap", {
          p_give_card_ids: [myCardId],
          p_receive_card_ids: barter.offered_card_ids,
          p_giver_id: userId,
          p_receiver_id: barter.proposer_id,
          p_offer_id: acceptId,
        })
        if (swapErr) {
          logger.error("execute_barter_swap RPC error", { error: swapErr.message, offerId: acceptId })
          return NextResponse.json({ error: `Swap failed: ${swapErr.message}` }, { status: 500 })
        }
        const swapRes = swapResult as { success?: boolean; error?: string; code?: string }
        if (!swapRes?.success) {
          logger.warn("execute_barter_swap returned error", { result: swapRes, offerId: acceptId })
          return NextResponse.json({ error: swapRes?.error || "Swap failed", code: swapRes?.code }, { status: 400 })
        }

        // Mark the barter accepted + the chain half pending. The row now
        // acts as a ledger: if we crash between here and on-chain settle,
        // the retry sweep will pick it up.
        await db.from("open_barter_offers").update({
          accepted_by: userId,
          accepted_card_id: myCardId,
          on_chain_status: "pending",
          on_chain_attempt_count: 1,
        }).eq("id", acceptId)
        await db.from("barter_messages").insert({ barter_offer_id: acceptId, sender_id: userId, message_type: "accept" })

        // Adjust OTHER open barter offers that referenced any swapped cards
        adjustBartersForRemovedCard(db, myCardId).catch((e) => logger.warn("Barter side-effect failed", { error: String(e) }))
        for (const cid of barter.offered_card_ids) {
          adjustBartersForRemovedCard(db, cid).catch((e) => logger.warn("Barter side-effect failed", { error: String(e) }))
        }

        const wantedPlayer = getPlayerById(barter.wanted_player_id)
        await notifyUser(barter.proposer_id, "offer_accepted", "Barter Accepted!", `Your barter for ${wantedPlayer?.shortName || "a card"} was accepted!`, {
          playerId: barter.wanted_player_id, playerName: wantedPlayer?.shortName,
        }).catch((e) => logger.warn("Barter side-effect failed", { error: String(e) }))

        // On-chain NFT transfers — capture aggregated result and persist it so
        // a failure is observable (not log-and-swallow). DB state is already
        // authoritative for gameplay; this lets us retry the chain side.
        let onChain: OnChainSettleResult = { success: true, txHashes: [], errors: [] }
        try {
          onChain = await settleBarterOnChain(db, [myCardId], barter.offered_card_ids, userId, barter.proposer_id)
        } catch (e) {
          onChain = { success: false, txHashes: [], errors: [`threw: ${String(e)}`] }
          logger.warn("On-chain barter transfer failed", { error: String(e) })
        }
        await recordOnChainResult(db, acceptId, onChain)
        if (!onChain.success) {
          logger.error("Barter DB committed but on-chain failed — retry pending", { offerId: acceptId, errors: onChain.errors })
        }

        return NextResponse.json({ success: true, onChain })
      }

      // ============================================
      // NEGOTIATE: Send a counter-offer (either party)
      // ============================================
      case "negotiate": {
        const { offerId: negId, offeredCardIds: counterCards, message } = body
        if (!negId || !counterCards?.length) return NextResponse.json({ error: "offerId and offeredCardIds required" }, { status: 400 })

        const { data: barter } = await db.from("open_barter_offers").select("*").eq("id", negId).single()
        if (!barter || barter.status !== "open") return NextResponse.json({ error: "Offer not available" }, { status: 400 })

        // Either party can negotiate
        const isProposer = barter.proposer_id === userId
        const isCounterParty = barter.counter_by === userId || barter.accepted_by === userId

        // If neither party, check if user owns the wanted card (new respondent)
        if (!isProposer && !isCounterParty) {
          const { data: ownsCard } = await db.from("player_cards").select("id")
            .eq("owner_id", userId).eq("player_id", barter.wanted_player_id).limit(1)
          if (!ownsCard?.length) return NextResponse.json({ error: "You're not part of this negotiation" }, { status: 403 })
        }

        // Verify card ownership:
        // - If I'm the proposer, I'm offering MY cards → cards should be mine
        // - If I'm the card owner, I'm requesting THEIR cards → cards should be the proposer's
        const expectedOwner = isProposer ? userId : barter.proposer_id
        const { data: ownedCards } = await db.from("player_cards").select("id").in("id", counterCards).eq("owner_id", expectedOwner)
        if (!ownedCards || ownedCards.length !== counterCards.length) {
          return NextResponse.json({ error: `Cards don't belong to ${isProposer ? "you" : "the proposer"}` }, { status: 403 })
        }

        // Update barter state based on who is negotiating
        if (isProposer) {
          // Proposer is updating their offer — clear the counter-offer, set to waiting
          await db.from("open_barter_offers").update({
            offered_card_ids: counterCards,
            counter_card_ids: null,
            counter_by: null,
            counter_message: null,
            counter_status: null, // Waiting for owner's response
          }).eq("id", negId)
        } else {
          // Card owner is counter-offering — set what they want from proposer
          await db.from("open_barter_offers").update({
            counter_by: userId,
            counter_card_ids: counterCards,
            counter_message: message || null,
            counter_status: "pending",
          }).eq("id", negId)
        }

        // Log in thread
        await db.from("barter_messages").insert({
          barter_offer_id: negId, sender_id: userId, message_type: "counter",
          offered_card_ids: counterCards, message: message || null,
        })

        // Notify the other party
        const otherUserId = isProposer ? barter.counter_by : barter.proposer_id
        if (otherUserId) {
          await notifyUser(otherUserId, "offer_received", "Counter Offer", "New counter-offer on your barter. Check your offers!", {
            playerId: barter.wanted_player_id,
          }).catch((e) => logger.warn("Barter side-effect failed", { error: String(e) }))
        }

        return NextResponse.json({ success: true })
      }

      // ============================================
      // ACCEPT the latest counter-offer
      // ============================================
      case "accept-counter": {
        const { offerId: acceptCounterId, cardId: acceptCardId } = body

        const { data: barter } = await db.from("open_barter_offers").select("*").eq("id", acceptCounterId).single()
        if (!barter) return NextResponse.json({ error: "Offer not found" }, { status: 404 })
        if (barter.counter_status !== "pending") return NextResponse.json({ error: "No pending counter" }, { status: 400 })

        // Determine who is accepting and what gets swapped
        const acceptorIsProposer = barter.proposer_id === userId
        const otherParty = acceptorIsProposer ? barter.counter_by : barter.proposer_id

        // The two cards we'll commit to `accepted_card_id` depend on who
        // accepted — we want the wanted-player card id recorded either way
        // so the retry sweep can reconstruct the swap without guessing.
        let acceptedCardId: string | undefined
        let acceptedByUserId: string | undefined

        if (acceptorIsProposer) {
          // Proposer accepts counter:
          //   * proposer currently owns counter_card_ids (counter_by demanded them)
          //   * counter_by currently owns the wanted-player card
          //   * swap: counter_card_ids  (proposer → counter_by)
          //           wanted card       (counter_by → proposer)
          const { data: counterCard } = await db.from("player_cards").select("id")
            .eq("owner_id", barter.counter_by).eq("player_id", barter.wanted_player_id).limit(1).single()
          if (!counterCard) return NextResponse.json({ error: "Counter-offerer no longer has the wanted card" }, { status: 400 })

          const { data: swapResult, error: swapErr } = await db.rpc("execute_barter_swap", {
            p_give_card_ids: barter.counter_card_ids || [],
            p_receive_card_ids: [counterCard.id],
            p_giver_id: userId,                  // proposer gives their counter_card_ids
            p_receiver_id: barter.counter_by,    // counter_by gives the wanted card back
            p_offer_id: acceptCounterId,
          })
          if (swapErr) {
            logger.error("accept-counter swap RPC error", { error: swapErr.message, offerId: acceptCounterId })
            return NextResponse.json({ error: `Swap failed: ${swapErr.message}` }, { status: 500 })
          }
          const sr = swapResult as { success?: boolean; error?: string; code?: string }
          if (!sr?.success) {
            logger.warn("accept-counter swap returned error", { result: sr, offerId: acceptCounterId })
            return NextResponse.json({ error: sr?.error || "Swap failed", code: sr?.code }, { status: 400 })
          }

          acceptedCardId = counterCard.id
          acceptedByUserId = userId
        } else {
          // Counter-party accepts (backs off their counter and takes the
          // original offer): they give the wanted card, get offered_card_ids.
          if (!acceptCardId) return NextResponse.json({ error: "cardId required" }, { status: 400 })

          const { data: swapResult, error: swapErr } = await db.rpc("execute_barter_swap", {
            p_give_card_ids: [acceptCardId],
            p_receive_card_ids: barter.offered_card_ids || [],
            p_giver_id: userId,
            p_receiver_id: barter.proposer_id,
            p_offer_id: acceptCounterId,
          })
          if (swapErr) {
            logger.error("accept-counter swap RPC error", { error: swapErr.message, offerId: acceptCounterId })
            return NextResponse.json({ error: `Swap failed: ${swapErr.message}` }, { status: 500 })
          }
          const sr = swapResult as { success?: boolean; error?: string; code?: string }
          if (!sr?.success) {
            logger.warn("accept-counter swap returned error", { result: sr, offerId: acceptCounterId })
            return NextResponse.json({ error: sr?.error || "Swap failed", code: sr?.code }, { status: 400 })
          }

          acceptedCardId = acceptCardId
          acceptedByUserId = userId
        }

        // Mark the counter-accept in DB + pending on-chain. Also record
        // accepted_by / accepted_card_id so the retry sweep can reconstruct
        // the swap direction without re-deriving it from state.
        await db.from("open_barter_offers").update({
          counter_status: "accepted",
          accepted_by: acceptedByUserId,
          accepted_card_id: acceptedCardId,
          on_chain_status: "pending",
          on_chain_attempt_count: 1,
        }).eq("id", acceptCounterId)
        await db.from("barter_messages").insert({ barter_offer_id: acceptCounterId, sender_id: userId, message_type: "accept" })

        if (otherParty) await notifyUser(otherParty, "offer_accepted", "Barter Complete!", "Your barter negotiation concluded. Cards swapped!", {
          playerId: barter.wanted_player_id,
        }).catch((e) => logger.warn("Barter side-effect failed", { error: String(e) }))

        // On-chain NFT transfers — capture and persist the outcome.
        // Direction matches the DB swap above.
        let onChain: OnChainSettleResult = { success: true, txHashes: [], errors: [] }
        try {
          if (acceptorIsProposer) {
            // proposer → counter_by: counter_card_ids
            // counter_by → proposer: accepted wanted card
            onChain = await settleBarterOnChain(
              db, barter.counter_card_ids || [], [acceptedCardId!], userId, barter.counter_by,
            )
          } else {
            // counter-party → proposer: wanted card
            // proposer → counter-party: offered_card_ids
            onChain = await settleBarterOnChain(
              db, [acceptedCardId!], barter.offered_card_ids || [], userId, barter.proposer_id,
            )
          }
        } catch (e) {
          onChain = { success: false, txHashes: [], errors: [`threw: ${String(e)}`] }
          logger.warn("On-chain counter-accept transfer failed", { error: String(e) })
        }
        await recordOnChainResult(db, acceptCounterId, onChain)
        if (!onChain.success) {
          logger.error("Counter-accept DB committed but on-chain failed — retry pending", { offerId: acceptCounterId, errors: onChain.errors })
        }

        return NextResponse.json({ success: true, onChain })
      }

      // ============================================
      // GET negotiation thread
      // ============================================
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

      // ============================================
      // CANCEL barter offer
      // ============================================
      case "cancel-open-barter": {
        const { offerId: cancelId } = body
        const { data: barter } = await db.from("open_barter_offers").select("proposer_id").eq("id", cancelId).single()
        if (!barter || barter.proposer_id !== userId) return NextResponse.json({ error: "Not your offer" }, { status: 403 })
        await db.from("open_barter_offers").update({ status: "cancelled" }).eq("id", cancelId)
        await db.from("barter_messages").insert({ barter_offer_id: cancelId, sender_id: userId, message_type: "cancel" })
        return NextResponse.json({ success: true })
      }

      // ============================================
      // RETRY on-chain settlement for a barter whose DB swap committed but
      // whose NFT transfers failed. Callable by either participant of the
      // barter. Idempotent — if chain is already settled we're a no-op.
      // ============================================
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

      // ============================================
      // LEGACY: Direct card-for-card barter (kept for backward compat)
      // ============================================
      case "propose": {
        const { targetCardId, offeredCardIds } = body
        if (!targetCardId || !offeredCardIds?.length) return NextResponse.json({ error: "targetCardId and offeredCardIds required" }, { status: 400 })

        const { data: target } = await db.from("player_cards").select("id, owner_id, player_id").eq("id", targetCardId).single()
        if (!target) return NextResponse.json({ error: "Target card not found" }, { status: 404 })
        if (target.owner_id === userId) return NextResponse.json({ error: "Can't barter with yourself" }, { status: 400 })

        const { data: owned } = await db.from("player_cards").select("id").in("id", offeredCardIds).eq("owner_id", userId)
        if (!owned || owned.length !== offeredCardIds.length) return NextResponse.json({ error: "You don't own all offered cards" }, { status: 403 })

        const { data: offer } = await db.from("barter_offers").insert({
          proposer_id: userId, target_card_id: targetCardId,
        }).select("id").single()

        if (offer) {
          await db.from("barter_offer_cards").insert(
            offeredCardIds.map((cardId: string) => ({ barter_offer_id: offer.id, card_id: cardId }))
          )
          const player = getPlayerById(target.player_id)
          await notifyUser(target.owner_id, "offer_received", "Barter Offer", `Someone wants to trade for your ${player?.shortName || "card"}`, {
            cardId: targetCardId, playerId: target.player_id, playerName: player?.shortName,
          }).catch((e) => logger.warn("Barter side-effect failed", { error: String(e) }))
        }

        return NextResponse.json({ success: true })
      }

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    }
  } catch (err) {
    return errorResponse(err, "Barter API error")
  }
}
