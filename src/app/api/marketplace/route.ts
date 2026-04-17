import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { verifyAuth, checkRateLimit } from "@/lib/api-auth"
import { notifyCardSold, notifyCardBought, notifyOfferReceived, notifyOfferAccepted } from "@/lib/notifications"
import { logger } from "@/lib/logger"
import { adjustBartersForRemovedCard } from "@/lib/barter-cleanup"
import { marketplaceSchemas, parseBody } from "@/lib/api-schemas"
import { MARKETPLACE_FEE_RATE, PRIZE_POOL_FEE_SHARE, MAX_CARDS_PER_USER } from "@/lib/utils"
import { transferMockUsdc, transferCard, mintCardToUser, getAdminAddress, getPublicClient } from "@/lib/chain"
import { CONTRACTS, areContractsDeployed } from "@/lib/contracts"
import type { SupabaseClient } from "@supabase/supabase-js"

// Allow up to 60s for on-chain operations (Vercel default is 10s)
export const maxDuration = 60

// On-chain NFT transfer: move ERC-1155 card from seller → buyer.
//
// Strategy: try the transfer first. If it reverts with InsufficientBalance
// (the seller doesn't actually hold the token on-chain, e.g. their pack mint
// silently failed), mint to the seller and retry the transfer. This avoids
// the "check balance, then act" pattern that kept tripping over public RPC
// stale reads on Base Sepolia.
//
// Only fall back to mint-to-buyer if both the seller-mint AND the retry fail
// — that's a genuine impossibility (supply exhausted, contract paused, owner
// mismatch), not a flaky RPC.
async function settleCardTransfer(
  db: SupabaseClient,
  cardId: string,
  fromUserId: string,
  toUserId: string,
): Promise<{ status: string; detail?: string; txHash?: string }> {
  const { data: card } = await db.from("player_cards").select("token_id").eq("id", cardId).single()
  if (!card?.token_id) return { status: "skipped", detail: "token_id is null" }

  const { data: users } = await db.from("users").select("id, wallet_address").in("id", [fromUserId, toUserId])
  const fromWallet = users?.find((u) => u.id === fromUserId)?.wallet_address
  const toWallet = users?.find((u) => u.id === toUserId)?.wallet_address
  if (!toWallet) return { status: "skipped", detail: "buyer wallet missing" }
  if (!fromWallet) return { status: "skipped", detail: "seller wallet missing" }

  if (!getAdminAddress()) return { status: "skipped", detail: "no admin client" }

  // Attempt 1: just transfer. Most of the time the seller already has the NFT
  // (from pack mint or listing JIT mint) and this is the only chain call.
  const first = await transferCard(fromWallet, toWallet, card.token_id)
  if (first.success) {
    return { status: "transferred", detail: `seller=${fromWallet} buyer=${toWallet}`, txHash: first.txHash }
  }

  // Insufficient-balance recovery: the seller's on-chain copy is missing.
  // Mint one to them and retry the transfer.
  if (isInsufficientBalanceError(first.error)) {
    logger.info("settleCardTransfer: transfer reverted with InsufficientBalance, minting to seller and retrying", {
      cardId, tokenId: card.token_id, fromWallet, firstTxHash: first.txHash,
    })
    const mint = await mintCardToUser(fromWallet, card.token_id)
    if (!mint.success) {
      logger.error("settleCardTransfer: mint-to-seller failed during recovery", {
        cardId, tokenId: card.token_id, fromWallet, error: mint.error,
      })
      return await mintDirectToBuyer(toWallet, card.token_id, `mint-to-seller failed: ${mint.error}`)
    }
    const retry = await transferCard(fromWallet, toWallet, card.token_id)
    if (retry.success) {
      return { status: "transferred_after_mint", detail: `seller=${fromWallet} buyer=${toWallet}`, txHash: retry.txHash }
    }
    logger.error("settleCardTransfer: retry transfer reverted after mint-to-seller", {
      cardId, tokenId: card.token_id, fromWallet, toWallet,
      retryError: retry.error, retryTxHash: retry.txHash, mintTxHash: mint.txHash,
    })
    return await mintDirectToBuyer(toWallet, card.token_id, `retry transfer failed: ${retry.error}`)
  }

  // Some other revert (paused, owner mismatch, invalid receiver). Not
  // recoverable by minting to the seller — surface it.
  logger.error("settleCardTransfer: adminTransfer failed with non-balance error; last-resort mint-to-buyer", {
    cardId, tokenId: card.token_id, fromWallet, toWallet,
    transferError: first.error, txHash: first.txHash,
  })
  return await mintDirectToBuyer(toWallet, card.token_id, `transfer failed: ${first.error}`)
}

// Detect the OZ ERC-1155 "ERC1155InsufficientBalance" custom error, no matter
// how viem wraps it in the message string.
function isInsufficientBalanceError(err: string | undefined): boolean {
  if (!err) return false
  return /ERC1155InsufficientBalance|InsufficientBalance/i.test(err)
}

// Last-resort fallback. Inflates `totalMinted` against `maxSupply` and leaves
// a stale copy in the seller's wallet — call only when a real transfer is
// genuinely impossible.
async function mintDirectToBuyer(
  toWallet: string,
  tokenId: number,
  reason: string,
): Promise<{ status: string; detail?: string; txHash?: string }> {
  const r = await mintCardToUser(toWallet, tokenId)
  if (r.success) return { status: "minted_to_buyer", detail: reason, txHash: r.txHash }
  return { status: "error", detail: `${reason}; mint-to-buyer also failed: ${r.error}`, txHash: r.txHash }
}

// On-chain trade settlement: transfer MockUSDC from buyer to seller (minus fee)
// Fee is tracked in DB (not transferred on-chain to save time within Vercel's 10s limit)
async function settleTrade(db: SupabaseClient, buyerId: string, sellerId: string, price: number) {
  const fee = price * MARKETPLACE_FEE_RATE
  const sellerAmount = price - fee

  const { data: users } = await db.from("users").select("id, wallet_address").in("id", [buyerId, sellerId])
  const buyerWallet = users?.find((u) => u.id === buyerId)?.wallet_address
  const sellerWallet = users?.find((u) => u.id === sellerId)?.wallet_address

  if (!buyerWallet || !sellerWallet) {
    logger.warn("settleTrade: missing wallets", { buyerWallet: !!buyerWallet, sellerWallet: !!sellerWallet })
    return
  }

  const r = await transferMockUsdc(buyerWallet, sellerWallet, sellerAmount)
  if (!r.success) logger.warn("USDC transfer failed", { error: r.error })
}

// ============================================
// GET /api/marketplace — fetch active listings (public)
// ============================================
export async function GET(req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ listings: [], stats: {} })

  try {
    const { data: cards } = await db
      .from("player_cards")
      .select("id, player_id, owner_id, list_price, mint_number, acquired_at, token_id")
      .eq("is_listed", true)
      .not("list_price", "is", null)
      .order("list_price", { ascending: false })
      .limit(100)

    if (!cards || cards.length === 0) {
      return NextResponse.json({ listings: [], stats: { totalListings: 0, totalVolume: 0, totalTrades: 0, prizePool: 0 } })
    }

    const ownerIds = [...new Set(cards.map((c) => c.owner_id))]
    const { data: users } = await db.from("users").select("id, display_name").in("id", ownerIds)
    const userMap = new Map(users?.map((u) => [u.id, u.display_name]) || [])

    const cardIds = cards.map((c) => c.id)
    const { data: offers } = await db.from("offers").select("card_id, amount").in("card_id", cardIds).eq("status", "pending").gt("expires_at", new Date().toISOString())

    const offersByCard = new Map<string, { count: number; highest: number }>()
    for (const o of offers || []) {
      const e = offersByCard.get(o.card_id)
      if (e) { e.count++; e.highest = Math.max(e.highest, Number(o.amount)) }
      else offersByCard.set(o.card_id, { count: 1, highest: Number(o.amount) })
    }

    const listings = cards.map((c) => {
      const player = getPlayerById(c.player_id)
      if (!player) return null
      const oi = offersByCard.get(c.id)
      return {
        cardId: c.id, playerId: c.player_id, sellerId: c.owner_id,
        sellerName: userMap.get(c.owner_id) || "Unknown",
        price: Number(c.list_price), mintNumber: c.mint_number,
        offerCount: oi?.count || 0, highestOffer: oi?.highest || null,
        player: { name: player.name, shortName: player.shortName, nationality: player.nationality, nationalityCode: player.nationalityCode, position: player.position, rarity: player.rank, rating: player.rating, stats: player.stats },
      }
    }).filter(Boolean)

    const { data: tradeData } = await db.from("trades").select("price, prize_pool_contribution")
    const totalVolume = tradeData?.reduce((s, t) => s + Number(t.price), 0) || 0
    const prizePool = tradeData?.reduce((s, t) => s + Number(t.prize_pool_contribution), 0) || 0

    return NextResponse.json({
      listings,
      stats: { totalListings: listings.length, totalVolume: Math.round(totalVolume * 100) / 100, totalTrades: tradeData?.length || 0, prizePool: Math.round(prizePool * 100) / 100 },
    })
  } catch (err) {
    logger.error("Marketplace GET error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ listings: [], stats: {} }, { status: 500 })
  }
}

// Read-only actions that don't require authentication
const PUBLIC_POST_ACTIONS = new Set(["get-open-offers"])

// ============================================
// POST /api/marketplace — authenticated actions (+ public reads)
// ============================================
export async function POST(req: NextRequest) {
  // Rate limit
  const rateCheck = checkRateLimit(req)
  if (!rateCheck.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded. Try again in a minute." }, { status: 429 })
  }

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "Database not configured" }, { status: 500 })

  try {
    const body = await req.json()
    const { action, userId } = body

    // Only require auth for non-public actions
    if (!PUBLIC_POST_ACTIONS.has(action)) {
      const auth = await verifyAuth(req)
      if (!auth.authenticated) {
        return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
      }

      if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

      // Validate body shape for actions that handle money
      const schema = marketplaceSchemas[action as keyof typeof marketplaceSchemas]
      if (schema) {
        const v = parseBody(schema, body)
        if (v.error) return v.error
      }

      // If Privy verification returned a real privyId, verify the userId belongs to that Privy user
      if (auth.privyId && auth.privyId !== "unverified") {
        const { data: user } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
        if (!user || user.id !== userId) {
          return NextResponse.json({ error: "User ID mismatch — you can only act on your own behalf" }, { status: 403 })
        }
      }
    }

    switch (action) {
      case "list": {
        const { cardId, price } = body
        if (!cardId || !price || price < 0.01 || price > 99999.99) return NextResponse.json({ error: "cardId and price ($0.01 - $99,999.99) required" }, { status: 400 })

        // Verify caller owns this card + check lockout + ensure token_id exists
        const { data: card } = await db.from("player_cards").select("owner_id, is_listed, listable_after, token_id").eq("id", cardId).single()
        if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 })
        if (card.owner_id !== userId) return NextResponse.json({ error: "You don't own this card" }, { status: 403 })
        if (card.is_listed) return NextResponse.json({ error: "Card already listed" }, { status: 400 })

        // 48-hour marketplace lockout for newly claimed cards
        if (card.listable_after && new Date(card.listable_after) > new Date()) {
          const hoursLeft = Math.ceil((new Date(card.listable_after).getTime() - Date.now()) / (1000 * 60 * 60))
          return NextResponse.json({ error: `Card is locked for ${hoursLeft} more hour${hoursLeft === 1 ? "" : "s"} after claiming` }, { status: 400 })
        }

        // Block listing if card has no token_id (on-chain mint hasn't run yet)
        if (!card.token_id) {
          return NextResponse.json({ error: "Card is still being minted. Please wait a moment and try again." }, { status: 400 })
        }

        // Block listing if seller has no wallet synced
        const { data: seller } = await db.from("users").select("wallet_address").eq("id", userId).single()
        if (!seller?.wallet_address) {
          return NextResponse.json({ error: "Wallet not synced yet. Please wait a moment and try again." }, { status: 400 })
        }

        // Ensure seller actually holds the NFT on-chain before listing.
        // If not, just-in-time mint so the eventual buyer sees a real transfer.
        if (areContractsDeployed()) {
          const publicClient = getPublicClient()
          let needsMint = false
          try {
            const balance = await publicClient.readContract({
              address: CONTRACTS.playerCards.address,
              abi: CONTRACTS.playerCards.abi,
              functionName: "balanceOf",
              args: [seller.wallet_address as `0x${string}`, BigInt(card.token_id)],
            })
            needsMint = Number(balance) === 0
          } catch (balanceErr) {
            // Read failed — allow listing; the buy-time settle path will mint if needed.
            logger.warn("On-chain balance check failed at listing", { cardId, error: balanceErr instanceof Error ? balanceErr.message : String(balanceErr) })
          }
          if (needsMint) {
            const r = await mintCardToUser(seller.wallet_address, card.token_id)
            if (!r.success) {
              logger.warn("Just-in-time listing mint failed", { cardId, error: r.error, txHash: r.txHash })
              return NextResponse.json(
                { error: `Failed to prepare card for listing: ${r.error ?? "unknown"}`, txHash: r.txHash },
                { status: 500 },
              )
            }
            logger.info("Just-in-time mint for listing", { cardId, tokenId: card.token_id, wallet: seller.wallet_address, txHash: r.txHash })
          }
        }

        await db.from("player_cards").update({ is_listed: true, list_price: price }).eq("id", cardId)
        return NextResponse.json({ success: true })
      }

      case "update-price": {
        const { cardId, price } = body
        if (!cardId || !price || price < 0.01 || price > 99999.99) {
          return NextResponse.json({ error: "cardId and price ($0.01 - $99,999.99) required" }, { status: 400 })
        }
        const { data: card } = await db.from("player_cards").select("owner_id, is_listed").eq("id", cardId).single()
        if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 })
        if (card.owner_id !== userId) return NextResponse.json({ error: "You don't own this card" }, { status: 403 })
        if (!card.is_listed) return NextResponse.json({ error: "Card is not currently listed" }, { status: 400 })

        await db.from("player_cards").update({ list_price: price }).eq("id", cardId)
        return NextResponse.json({ success: true })
      }

      case "cancel": {
        const { cardId } = body
        // Verify ownership
        const { data: card } = await db.from("player_cards").select("owner_id").eq("id", cardId).single()
        if (!card || card.owner_id !== userId) return NextResponse.json({ error: "Not your card" }, { status: 403 })

        await db.from("player_cards").update({ is_listed: false, list_price: null }).eq("id", cardId)
        // Cancel pending offers too
        await db.from("offers").update({ status: "cancelled" }).eq("card_id", cardId).eq("status", "pending")
        return NextResponse.json({ success: true })
      }

      case "buy": {
        const { cardId, sellerId, price } = body
        if (!cardId || !sellerId || !price) return NextResponse.json({ error: "Missing fields" }, { status: 400 })

        if (sellerId === userId) return NextResponse.json({ error: "Can't buy your own card" }, { status: 400 })

        // Atomic purchase via Postgres RPC — handles all race conditions in a single transaction
        const { data: rpcResult, error: rpcErr } = await db.rpc("execute_card_purchase", {
          p_buyer_id:       userId,
          p_card_id:        cardId,
          p_expected_price: price,
          p_max_cards:      30,
        })

        if (rpcErr) {
          logger.error("execute_card_purchase RPC error", { error: rpcErr.message, cardId, buyerId: userId })
          return NextResponse.json({ error: "Purchase failed. Please try again." }, { status: 500 })
        }

        const result = rpcResult as { success?: boolean; error?: string; code?: string; seller_id?: string; player_id?: string }

        if (!result?.success) {
          const statusMap: Record<string, number> = {
            CARD_NOT_FOUND: 404, NOT_LISTED: 400, OWN_CARD: 400,
            PRICE_CHANGED: 409, INSUFFICIENT_BALANCE: 400, CARD_LIMIT: 400,
          }
          const status = statusMap[result?.code || ""] || 400
          return NextResponse.json({ error: result?.error || "Purchase failed" }, { status })
        }

        // Post-purchase side effects (fire-and-forget — not in the critical path)
        const playerName = getPlayerById(result.player_id || "")?.shortName || "card"
        adjustBartersForRemovedCard(db, cardId).catch((e) => logger.warn("Post-buy barter cleanup failed", { cardId, error: String(e) }))
        notifyCardSold(result.seller_id || sellerId, playerName, price).catch((e) => logger.warn("Post-buy seller notification failed", { error: String(e) }))
        notifyCardBought(userId, playerName, price).catch((e) => logger.warn("Post-buy buyer notification failed", { error: String(e) }))

        // On-chain settlement — NFT first (most critical), then USDC
        let nftResult: { status: string; detail?: string } = { status: "not_attempted" }
        let tradeResult = "not_attempted"

        try {
          nftResult = await settleCardTransfer(db, cardId, result.seller_id || sellerId, userId)
        } catch (e) {
          nftResult = { status: "error", detail: String(e) }
        }

        try {
          await settleTrade(db, userId, result.seller_id || sellerId, price)
          tradeResult = "ok"
        } catch (e) {
          tradeResult = `error: ${String(e)}`
        }

        return NextResponse.json({ success: true, onChain: { nft: nftResult, trade: tradeResult } })
      }

      case "offer": {
        const { cardId, playerId, amount } = body
        if (!cardId || !amount || amount < 0.01) return NextResponse.json({ error: "Missing fields or amount too low" }, { status: 400 })

        // Verify card exists and isn't yours
        const { data: card } = await db.from("player_cards").select("owner_id").eq("id", cardId).single()
        if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 })
        if (card.owner_id === userId) return NextResponse.json({ error: "Can't offer on your own card" }, { status: 400 })

        // Check for duplicate pending offer from same user (exclude expired)
        const { data: existingOffer } = await db.from("offers")
          .select("id").eq("card_id", cardId).eq("buyer_id", userId).eq("status", "pending").gt("expires_at", new Date().toISOString()).single()
        if (existingOffer) return NextResponse.json({ error: "You already have a pending offer on this card" }, { status: 400 })

        await db.from("offers").insert({
          card_id: cardId, player_id: playerId || "", buyer_id: userId, amount,
        })

        // Notify card owner
        const offeredPlayer = getPlayerById(playerId || "")
        notifyOfferReceived(card.owner_id, offeredPlayer?.shortName || "card", amount).catch((e) => logger.warn("Offer notification failed", { error: String(e) }))

        return NextResponse.json({ success: true })
      }

      case "update-offer": {
        // Buyer updates the amount on their own pending offer on a card.
        const { cardId, amount } = body
        if (!cardId || !amount || amount < 0.01) return NextResponse.json({ error: "Missing fields or amount too low" }, { status: 400 })

        const { data: existing } = await db.from("offers")
          .select("id, buyer_id")
          .eq("card_id", cardId)
          .eq("buyer_id", userId)
          .eq("status", "pending")
          .gt("expires_at", new Date().toISOString())
          .single()
        if (!existing) return NextResponse.json({ error: "No pending offer to update" }, { status: 404 })

        await db.from("offers").update({ amount }).eq("id", existing.id)
        return NextResponse.json({ success: true })
      }

      case "cancel-offer": {
        // Buyer cancels (withdraws) their own pending offer. Distinct from
        // decline-offer, which is the seller refusing one (now UI-hidden but
        // kept for admin tooling).
        const { cardId, offerId } = body
        if (!cardId && !offerId) return NextResponse.json({ error: "cardId or offerId required" }, { status: 400 })

        const query = db.from("offers")
          .select("id")
          .eq("buyer_id", userId)
          .eq("status", "pending")
        const { data: offer } = offerId
          ? await query.eq("id", offerId).single()
          : await query.eq("card_id", cardId).gt("expires_at", new Date().toISOString()).single()
        if (!offer) return NextResponse.json({ error: "No pending offer to cancel" }, { status: 404 })

        await db.from("offers").update({ status: "cancelled" }).eq("id", offer.id)
        return NextResponse.json({ success: true })
      }

      case "get-my-offer-for-card": {
        // Returns the caller's own pending offer on a card (if any).
        const { cardId } = body
        if (!cardId) return NextResponse.json({ error: "cardId required" }, { status: 400 })

        const { data: offer } = await db.from("offers")
          .select("id, card_id, player_id, buyer_id, amount, status, expires_at, created_at")
          .eq("card_id", cardId)
          .eq("buyer_id", userId)
          .eq("status", "pending")
          .gt("expires_at", new Date().toISOString())
          .single()

        if (!offer) return NextResponse.json({ offer: null })
        return NextResponse.json({
          offer: {
            id: offer.id, cardId: offer.card_id, playerId: offer.player_id,
            buyerId: offer.buyer_id, amount: offer.amount, status: offer.status,
            expiresAt: offer.expires_at, createdAt: offer.created_at,
          },
        })
      }

      case "get-my-outgoing-offers": {
        // Offers I've made (card-specific + open). Used by the "My Offers"
        // sub-tab in the Offers view so card-specific offers surface there.
        const now = new Date().toISOString()

        const { data: cardOffers } = await db.from("offers")
          .select("id, card_id, player_id, amount, status, expires_at, created_at")
          .eq("buyer_id", userId)
          .eq("status", "pending")
          .gt("expires_at", now)
          .order("created_at", { ascending: false })

        // Enrich with card + listing info so the UI can show "still listed"
        const cardIds = [...new Set((cardOffers || []).map((o) => o.card_id))]
        const { data: cards } = cardIds.length > 0
          ? await db.from("player_cards").select("id, player_id, owner_id, is_listed, list_price").in("id", cardIds)
          : { data: [] }
        const cardMap = new Map((cards || []).map((c) => [c.id, c]))

        const enrichedCardOffers = (cardOffers || []).map((o) => {
          const card = cardMap.get(o.card_id)
          return {
            type: "card_offer" as const,
            id: o.id,
            cardId: o.card_id,
            playerId: o.player_id || card?.player_id || "",
            amount: Number(o.amount),
            expiresAt: o.expires_at,
            createdAt: o.created_at,
            cardIsListed: card?.is_listed ?? false,
            cardListPrice: card?.list_price != null ? Number(card.list_price) : null,
            sellerId: card?.owner_id || null,
          }
        })

        const { data: openOffers } = await db.from("open_offers")
          .select("id, player_id, price_per_card, quantity, filled, status, created_at")
          .eq("buyer_id", userId)
          .eq("status", "open")
          .order("created_at", { ascending: false })

        const enrichedOpenOffers = (openOffers || []).map((o) => ({
          type: "open_offer" as const,
          id: o.id,
          playerId: o.player_id,
          pricePerCard: Number(o.price_per_card),
          quantity: o.quantity,
          filled: o.filled,
          remaining: o.quantity - o.filled,
          createdAt: o.created_at,
        }))

        return NextResponse.json({ cardOffers: enrichedCardOffers, openOffers: enrichedOpenOffers })
      }

      case "get-my-incoming-offers": {
        // Offers received on my cards (card-specific) + open offers that
        // target players I own cards of. Shown in the "On My Cards" sub-tab.
        const now = new Date().toISOString()

        // 1. All my cards (grouped by player so we can match open offers)
        const { data: myCards } = await db.from("player_cards")
          .select("id, player_id, is_listed, list_price")
          .eq("owner_id", userId)
        const myCardIds = (myCards || []).map((c) => c.id)
        const myPlayerIds = [...new Set((myCards || []).map((c) => c.player_id))]

        // 2. Card-specific offers on those cards
        const { data: cardOffers } = myCardIds.length > 0
          ? await db.from("offers")
              .select("id, card_id, player_id, buyer_id, amount, expires_at, created_at")
              .in("card_id", myCardIds)
              .eq("status", "pending")
              .gt("expires_at", now)
              .order("amount", { ascending: false })
          : { data: [] }

        // 3. Open offers anyone posted for players I own
        const { data: openOffers } = myPlayerIds.length > 0
          ? await db.from("open_offers")
              .select("id, buyer_id, player_id, price_per_card, quantity, filled, status, created_at")
              .in("player_id", myPlayerIds)
              .eq("status", "open")
              .order("price_per_card", { ascending: false })
          : { data: [] }

        // Enrich with buyer names
        const buyerIds = [
          ...new Set([...(cardOffers || []).map((o) => o.buyer_id), ...(openOffers || []).map((o) => o.buyer_id)]),
        ]
        const { data: buyers } = buyerIds.length > 0
          ? await db.from("users").select("id, display_name").in("id", buyerIds)
          : { data: [] }
        const buyerMap = new Map((buyers || []).map((b) => [b.id, b.display_name]))

        const cardMap = new Map((myCards || []).map((c) => [c.id, c]))

        const shapedCardOffers = (cardOffers || []).map((o) => {
          const card = cardMap.get(o.card_id)
          return {
            type: "card_offer" as const,
            id: o.id,
            cardId: o.card_id,
            playerId: o.player_id || card?.player_id || "",
            buyerId: o.buyer_id,
            buyerName: buyerMap.get(o.buyer_id) || "Unknown",
            amount: Number(o.amount),
            expiresAt: o.expires_at,
            createdAt: o.created_at,
            cardIsListed: card?.is_listed ?? false,
            cardListPrice: card?.list_price != null ? Number(card.list_price) : null,
          }
        })

        const shapedOpenOffers = (openOffers || []).map((o) => ({
          type: "open_offer" as const,
          id: o.id,
          playerId: o.player_id,
          buyerId: o.buyer_id,
          buyerName: buyerMap.get(o.buyer_id) || "Unknown",
          pricePerCard: Number(o.price_per_card),
          quantity: o.quantity,
          filled: o.filled,
          remaining: o.quantity - o.filled,
          createdAt: o.created_at,
        }))

        return NextResponse.json({ cardOffers: shapedCardOffers, openOffers: shapedOpenOffers })
      }

      case "accept-offer": {
        const { offerId, cardId, buyerId, amount } = body
        if (!offerId || !cardId || !buyerId || !amount) return NextResponse.json({ error: "Missing fields" }, { status: 400 })

        // Atomic offer acceptance via Postgres RPC — prevents double-accept race
        const { data: rpcResult, error: rpcErr } = await db.rpc("execute_offer_accept", {
          p_seller_id:      userId,
          p_offer_id:       offerId,
          p_card_id:        cardId,
          p_expected_amount: amount,
          p_buyer_id:       buyerId,
          p_max_cards:      30,
        })

        if (rpcErr) {
          logger.error("execute_offer_accept RPC error", { error: rpcErr.message, offerId, cardId })
          return NextResponse.json({ error: "Accept failed. Please try again." }, { status: 500 })
        }

        const result = rpcResult as { success?: boolean; error?: string; code?: string; player_id?: string }

        if (!result?.success) {
          const statusMap: Record<string, number> = {
            CARD_NOT_FOUND: 404, NOT_OWNER: 403, OFFER_NOT_FOUND: 404,
            OFFER_STALE: 400, OFFER_EXPIRED: 400, BUYER_MISMATCH: 400,
            AMOUNT_MISMATCH: 409, CARD_LIMIT: 400,
          }
          const status = statusMap[result?.code || ""] || 400
          return NextResponse.json({ error: result?.error || "Accept failed" }, { status })
        }

        const playerName = getPlayerById(result.player_id || "")?.shortName || "card"
        notifyOfferAccepted(buyerId, playerName, amount).catch((e) => logger.warn("Offer-accept notification failed", { error: String(e) }))
        notifyCardSold(userId, playerName, amount).catch((e) => logger.warn("Offer-accept seller notification failed", { error: String(e) }))

        // On-chain settlement — run sequentially to avoid admin wallet nonce conflicts
        try {
          await settleTrade(db, buyerId, userId, amount)
          await settleCardTransfer(db, cardId, userId, buyerId)
        } catch (e) {
          logger.warn("On-chain offer settlement failed", { error: String(e) })
        }

        return NextResponse.json({ success: true })
      }

      case "decline-offer": {
        const { offerId } = body

        // Verify caller owns the card that was offered on
        const { data: offer } = await db.from("offers").select("card_id").eq("id", offerId).single()
        if (!offer) return NextResponse.json({ error: "Offer not found" }, { status: 404 })

        const { data: card } = await db.from("player_cards").select("owner_id").eq("id", offer.card_id).single()
        if (!card || card.owner_id !== userId) return NextResponse.json({ error: "Not your card" }, { status: 403 })

        await db.from("offers").update({ status: "declined" }).eq("id", offerId)
        return NextResponse.json({ success: true })
      }

      case "get-offers": {
        const { cardId } = body
        const { data } = await db.from("offers")
          .select("id, card_id, player_id, buyer_id, amount, status, expires_at, created_at")
          .eq("card_id", cardId)
          .eq("status", "pending")
          .gt("expires_at", new Date().toISOString())
          .order("amount", { ascending: false })

        // Get buyer names
        const buyerIds = [...new Set((data || []).map((o) => o.buyer_id))]
        const { data: buyers } = buyerIds.length > 0
          ? await db.from("users").select("id, display_name").in("id", buyerIds)
          : { data: [] }
        const buyerMap = new Map(buyers?.map((b) => [b.id, b.display_name]) || [])

        return NextResponse.json({
          offers: (data || []).map((o) => ({
            id: o.id,
            cardId: o.card_id,
            playerId: o.player_id,
            buyerId: o.buyer_id,
            amount: o.amount,
            status: o.status,
            expiresAt: o.expires_at,
            createdAt: o.created_at,
            buyerName: buyerMap.get(o.buyer_id) || "Unknown",
          })),
        })
      }

      // ============================================
      // OPEN OFFERS (player-level buy orders)
      // "I want to buy ANY Mbappé card for $5"
      // ============================================

      case "create-open-offer": {
        const { playerId, pricePerCard, quantity } = body
        if (!playerId || !pricePerCard || pricePerCard < 0.01) return NextResponse.json({ error: "playerId and pricePerCard required" }, { status: 400 })
        const qty = quantity || 1

        const { data: rpcResult, error: rpcErr } = await db.rpc("create_open_offer", {
          p_buyer_id: userId,
          p_player_id: playerId,
          p_price_per_card: pricePerCard,
          p_quantity: qty,
        })

        if (rpcErr) {
          logger.error("create_open_offer RPC error", { error: rpcErr.message, userId })
          // Surface the actual error — common causes: RPC not deployed, balance issues
          const msg = rpcErr.message?.includes("function") ? "Open offer RPC not found — run migration 015" : rpcErr.message || "Failed to create offer"
          return NextResponse.json({ error: msg }, { status: 500 })
        }

        const result = rpcResult as { success?: boolean; error?: string; code?: string }
        if (!result?.success) {
          const statusMap: Record<string, number> = { INSUFFICIENT_BALANCE: 400, DUPLICATE: 400 }
          return NextResponse.json({ error: result?.error || "Failed" }, { status: statusMap[result?.code || ""] || 400 })
        }

        return NextResponse.json({ success: true })
      }

      case "cancel-open-offer": {
        const { offerId: ooId } = body

        const { data: rpcResult, error: rpcErr } = await db.rpc("cancel_open_offer", {
          p_user_id: userId,
          p_offer_id: ooId,
        })

        if (rpcErr) {
          logger.error("cancel_open_offer RPC error", { error: rpcErr.message, userId })
          return NextResponse.json({ error: "Failed to cancel offer. Please try again." }, { status: 500 })
        }

        const result = rpcResult as { success?: boolean; error?: string; code?: string }
        if (!result?.success) {
          const statusMap: Record<string, number> = { NOT_FOUND: 404, NOT_OWNER: 403, ALREADY_CLOSED: 400 }
          return NextResponse.json({ error: result?.error || "Failed" }, { status: statusMap[result?.code || ""] || 400 })
        }

        return NextResponse.json({ success: true })
      }

      case "fill-open-offer": {
        const { offerId: fillId, cardId: fillCardId } = body

        const { data: rpcResult, error: rpcErr } = await db.rpc("fill_open_offer", {
          p_seller_id: userId,
          p_offer_id: fillId,
          p_card_id: fillCardId,
          p_fee_rate: MARKETPLACE_FEE_RATE,
          p_prize_share: PRIZE_POOL_FEE_SHARE,
        })

        if (rpcErr) {
          logger.error("fill_open_offer RPC error", { error: rpcErr.message, userId, offerId: fillId })
          return NextResponse.json({ error: "Fill failed. Please try again." }, { status: 500 })
        }

        const result = rpcResult as { success?: boolean; error?: string; code?: string; buyer_id?: string; player_id?: string; price?: number }
        if (!result?.success) {
          const statusMap: Record<string, number> = {
            NOT_FOUND: 404, NOT_OPEN: 400, ALREADY_FILLED: 400,
            CARD_NOT_FOUND: 404, NOT_OWNER: 403, PLAYER_MISMATCH: 400,
          }
          return NextResponse.json({ error: result?.error || "Fill failed" }, { status: statusMap[result?.code || ""] || 400 })
        }

        // Post-fill side effects (fire-and-forget)
        adjustBartersForRemovedCard(db, fillCardId).catch((e) => logger.warn("Post-fill barter cleanup failed", { error: String(e) }))
        const fillPlayer = getPlayerById(result.player_id || "")
        notifyCardSold(userId, fillPlayer?.shortName || "card", result.price || 0).catch((e) => logger.warn("Post-fill seller notification failed", { error: String(e) }))
        notifyCardBought(result.buyer_id || "", fillPlayer?.shortName || "card", result.price || 0).catch((e) => logger.warn("Post-fill buyer notification failed", { error: String(e) }))

        // On-chain settlement — use after() so Vercel keeps function alive
        // On-chain settlement — run sequentially to avoid admin wallet nonce conflicts
        try {
          if (result.buyer_id && result.price) {
            await settleTrade(db, result.buyer_id, userId, result.price)
          }
          if (result.buyer_id) {
            await settleCardTransfer(db, fillCardId, userId, result.buyer_id)
          }
        } catch (e) {
          logger.warn("On-chain fill settlement failed", { error: String(e) })
        }

        return NextResponse.json({ success: true })
      }

      case "get-open-offers": {
        const { playerId: ooPlayerId } = body
        let ooQuery = db.from("open_offers").select("*").eq("status", "open").gt("expires_at", new Date().toISOString())
        if (ooPlayerId) ooQuery = ooQuery.eq("player_id", ooPlayerId)
        const { data: openOffers } = await ooQuery.order("price_per_card", { ascending: false }).limit(50)

        const ooBuyerIds = [...new Set((openOffers || []).map((o: { buyer_id: string }) => o.buyer_id))]
        const { data: ooBuyers } = ooBuyerIds.length > 0
          ? await db.from("users").select("id, display_name").in("id", ooBuyerIds) : { data: [] }
        const ooBuyerMap = new Map(ooBuyers?.map((b: { id: string; display_name: string }) => [b.id, b.display_name]) || [])

        return NextResponse.json({
          offers: (openOffers || []).map((o: { buyer_id: string; quantity: number; filled: number }) => ({
            ...o, buyerName: ooBuyerMap.get(o.buyer_id) || "Unknown", remaining: o.quantity - o.filled,
          })),
        })
      }

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    }
  } catch (err) {
    logger.error("Marketplace POST error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
