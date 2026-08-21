import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { notifyCardSold, notifyCardBought, notifyOfferReceived, notifyOfferAccepted } from "@/lib/notifications"
import { logger } from "@/lib/logger"
import { errorResponse, supabaseErrorResponse } from "@/lib/api-errors"
import { adjustBartersForRemovedCard } from "@/lib/barter-cleanup"
import { marketplaceSchemas, parseBody } from "@/lib/api-schemas"
import { MARKETPLACE_FEE_RATE, REWARDS_FEE_SHARE } from "@/lib/utils"
import { mintCardToUser, getPublicClient } from "@/lib/chain"
import { CONTRACTS, areContractsDeployed } from "@/lib/contracts"
import { settleTradeOnChain, recordTradeOnChainResult, type OnChainSettleResult } from "./settlement"
import { grantAchievement } from "@/lib/achievements"
import { verifyMarketSale, verifyMarketListing, isMarketDeployed } from "@/lib/chain-market"
import { unitsToUsdg } from "@/lib/chain-payments"

// Allow up to 60s for on-chain operations (Vercel default is 10s)
export const maxDuration = 60

// Bounds for listing/offer expiry. The qty+unit picker on the client
// produces fractional days (1 hour = 1/24, 1 month = 30) so a range
// check is the right fit; out-of-range values get coerced to the
// default rather than rejected. 1 hour minimum keeps spam offers from
// burning into the index for too short a window; 365-day cap lets the
// "12 months" picker pick the upper end without clamping.
const MIN_DURATION_DAYS = 1 / 24
const MAX_DURATION_DAYS = 365
const DEFAULT_DURATION_DAYS = 7

function resolveExpiresAt(durationDays: unknown): string {
  const n = typeof durationDays === "number" ? durationDays : Number(durationDays)
  const d = Number.isFinite(n) && n >= MIN_DURATION_DAYS && n <= MAX_DURATION_DAYS
    ? n
    : DEFAULT_DURATION_DAYS
  return new Date(Date.now() + d * 24 * 60 * 60 * 1000).toISOString()
}

// On-chain settlement helpers (settleTradeOnChain + recordTradeOnChainResult,
// plus the private NFT/USDG helpers they wrap) live in ./settlement.ts so
// this file can stay focused on the dispatch + per-action handlers.

// GET /api/marketplace — fetch active listings (public)
export async function GET(_req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ listings: [], stats: {} })

  try {
    const now = new Date().toISOString()

    // Bot-owned listings are excluded from /marketplace browse. Bots
    // don't have real wallets, so on-chain settlement would fail mid-
    // trade if a user tried to buy one — surfacing them would just
    // produce ghost rows nobody can actually purchase. This filter is
    // defense in depth: the canonical answer is "don't seed bot
    // listings in the first place", but this guards against accidental
    // is_listed flips from older code paths or manual SQL.
    const { data: bots } = await db.from("users").select("id").eq("is_bot", true)
    const botIds = (bots ?? []).map((b) => b.id as string)

    let query = db
      .from("player_cards")
      .select("id, player_id, owner_id, list_price, mint_number, acquired_at, token_id, list_expires_at")
      .eq("is_listed", true)
      .not("list_price", "is", null)
      // Treat list_expires_at as "not set = no expiry"; drop only the ones
      // whose expiry is in the past.
      .or(`list_expires_at.is.null,list_expires_at.gt.${now}`)
    if (botIds.length > 0) {
      query = query.not("owner_id", "in", `(${botIds.join(",")})`)
    }
    const { data: cards } = await query
      .order("list_price", { ascending: false })
      .limit(100)

    if (!cards || cards.length === 0) {
      return NextResponse.json({ listings: [], stats: { totalListings: 0, totalVolume: 0, totalTrades: 0, prizePool: 0, platformRevenue: 0 } })
    }

    const ownerIds = [...new Set(cards.map((c) => c.owner_id))]
    const { data: users } = await db.from("users").select("id, display_name").in("id", ownerIds)
    const userMap = new Map(users?.map((u) => [u.id, u.display_name]) || [])

    // Aggregate top offer per PLAYER (offers are player-scoped now). One
    // query over open_offers covering every player with a live listing.
    const playerIds = [...new Set(cards.map((c) => c.player_id))]
    const { data: openOffersForListedPlayers } = playerIds.length > 0
      ? await db.from("open_offers")
          .select("player_id, price_per_card")
          .in("player_id", playerIds)
          .eq("status", "open")
          .or(`expires_at.is.null,expires_at.gt.${now}`)
      : { data: [] }

    const offersByPlayer = new Map<string, { count: number; highest: number }>()
    for (const o of openOffersForListedPlayers || []) {
      const amt = Number(o.price_per_card)
      const e = offersByPlayer.get(o.player_id)
      if (e) { e.count++; e.highest = Math.max(e.highest, amt) }
      else offersByPlayer.set(o.player_id, { count: 1, highest: amt })
    }

    const listings = cards.map((c) => {
      const player = getPlayerById(c.player_id)
      if (!player) return null
      const oi = offersByPlayer.get(c.player_id)
      return {
        cardId: c.id, playerId: c.player_id, sellerId: c.owner_id,
        sellerName: userMap.get(c.owner_id) || "Unknown",
        price: Number(c.list_price), mintNumber: c.mint_number,
        offerCount: oi?.count || 0, highestOffer: oi?.highest || null,
        listExpiresAt: c.list_expires_at ?? null,
        player: { name: player.name, shortName: player.shortName, nationality: player.nationality, nationalityCode: player.nationalityCode, position: player.position, rarity: player.rank, rating: player.rating, stats: player.stats },
      }
    }).filter(Boolean)

    // Sum trade volume + the 10% fee (90% of which accrues to the USDG
    // rewards pool). The `platform_fee` field on the
    // trades row is the historical name for the full fee — kept for
    // back-compat with existing reporting. Computing both here keeps
    // the GET handler self-contained even if the platform_revenue running-
    // total table hasn't been migrated in yet.
    const { data: tradeData } = await db.from("trades").select("price, platform_fee, prize_pool_contribution")
    const totalVolume = tradeData?.reduce((s, t) => s + Number(t.price), 0) || 0
    const prizePool = tradeData?.reduce((s, t) => s + Number(t.prize_pool_contribution), 0) || 0
    const platformRevenue = tradeData?.reduce(
      (s, t) => s + (Number(t.platform_fee) - Number(t.prize_pool_contribution)),
      0,
    ) || 0

    return NextResponse.json({
      listings,
      stats: {
        totalListings: listings.length,
        totalVolume: Math.round(totalVolume * 100) / 100,
        totalTrades: tradeData?.length || 0,
        prizePool: Math.round(prizePool * 100) / 100,
        platformRevenue: Math.round(platformRevenue * 100) / 100,
      },
    })
  } catch (err) {
    // Don't surface internal details to the public GET — clients just need
    // to know the fetch failed. Still structured-log it for debugging.
    const { message } = (() => {
      if (err instanceof Error) return { message: err.message }
      if (typeof err === "object" && err !== null) {
        const e = err as Record<string, unknown>
        return { message: typeof e.message === "string" ? e.message : JSON.stringify(err) }
      }
      return { message: String(err) }
    })()
    logger.error("Marketplace GET error", { error: message })
    return NextResponse.json({ listings: [], stats: {} }, { status: 500 })
  }
}

// Read-only actions that don't require authentication
const PUBLIC_POST_ACTIONS = new Set(["get-open-offers"])

// POST /api/marketplace — authenticated actions (+ public reads)
export async function POST(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "Database not configured" }, { status: 500 })

  try {
    const body = await req.json()
    const { action, userId } = body

    // Resolve identity for rate-limiting before applying the cap.
    // Authenticated actions get a per-user bucket (privyId). Public
    // actions fall back to IP. Done up-front so a CGNAT / office-wifi
    // crowd doesn't share one global trade-rate bucket — the old
    // ordering applied the limit before auth, which lumped every
    // signed-in user behind the same NAT into one rate-limit pool.
    let rateLimitIdentity: string | null = null
    let auth: Awaited<ReturnType<typeof verifyAuth>> | null = null
    if (!PUBLIC_POST_ACTIONS.has(action)) {
      auth = await verifyAuth(req)
      if (!auth.authenticated) {
        return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
      }
      rateLimitIdentity = auth.privyId ?? null
    }
    const rl = await enforceRateLimit(req, "trade", rateLimitIdentity)
    if (rl) return rl

    // Only require auth for non-public actions
    if (!PUBLIC_POST_ACTIONS.has(action)) {
      // auth resolved above; narrow non-null for the rest of this block.
      if (!auth) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
      }

      if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

      // Validate body shape. Every auth-required action MUST have a
      // schema in marketplaceSchemas — a missing entry used to silently
      // skip validation, which means a future action added to the
      // switch below without a corresponding schema would parse the
      // body un-validated. Force a 400 instead so the gap surfaces
      // immediately in dev.
      const schema = marketplaceSchemas[action as keyof typeof marketplaceSchemas]
      if (!schema) {
        return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 })
      }
      const v = parseBody(schema, body)
      if (v.error) return v.error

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
        const { cardId, price, durationDays } = body
        if (!cardId || !price || price < 0.01 || price > 99999.99) return NextResponse.json({ error: "cardId and price ($0.01 - $99,999.99) required" }, { status: 400 })
        const expiresAt = resolveExpiresAt(durationDays)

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

        await db.from("player_cards")
          .update({ is_listed: true, list_price: price, list_expires_at: expiresAt })
          .eq("id", cardId)

        // first_marketplace achievement — fires the first time a
        // user creates a listing. Idempotent ledger so subsequent
        // listings don't re-credit.
        await grantAchievement(userId, "first_marketplace").catch((err) => {
          logger.warn("first_marketplace achievement grant failed", { userId, error: String(err) })
        })

        return NextResponse.json({ success: true, expiresAt })
      }

      // ── On-chain listing and settlement ──
      //
      // Cards live in their holder's wallet and the server has no way
      // to move them: `adminTransfer` was removed from the cards
      // contract because it could seize anyone's card. So the chain
      // acts first and the database records what happened.
      //
      // `list` above still writes the app-side offer. `confirm-listing`
      // is what makes it real: the seller has approved the market and
      // called `list`, and this attaches the listing id the contract
      // returned. Until that id exists the offer cannot be bought,
      // which is honest — there is nothing on-chain to fill.

      case "confirm-listing": {
        const { cardId, listingId, txHash, price, durationDays } = body

        if (!isMarketDeployed()) {
          return NextResponse.json(
            { error: "The marketplace contract isn't configured on this deployment." },
            { status: 503 },
          )
        }

        const { data: card } = await db
          .from("player_cards")
          .select("owner_id, token_id")
          .eq("id", cardId)
          .single()
        if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 })
        if (card.owner_id !== userId) {
          return NextResponse.json({ error: "You don't own this card" }, { status: 403 })
        }

        const { data: seller } = await db
          .from("users")
          .select("wallet_address")
          .eq("id", userId)
          .single()

        const listed = await verifyMarketListing({
          txHash,
          listingId: BigInt(listingId),
          expectedSeller: seller?.wallet_address ?? "",
          expectedTokenId: card.token_id,
        })
        if (!listed.ok) {
          return NextResponse.json(
            { error: listed.message ?? "Couldn't verify that listing.", code: listed.reason },
            { status: listed.reason === "no_receipt" ? 202 : 400 },
          )
        }

        const expiresAt = resolveExpiresAt(durationDays)
        const { error: updateErr } = await db
          .from("player_cards")
          .update({
            is_listed: true,
            list_price: price,
            list_expires_at: expiresAt,
            chain_listing_id: Number(listingId),
          })
          .eq("id", cardId)
          .eq("owner_id", userId)

        if (updateErr) {
          // The unique index on chain_listing_id is doing its job:
          // a listing id already attached to another card means the
          // client is confused about which card it listed.
          return supabaseErrorResponse(updateErr, "Listing confirmation failed", { cardId, listingId })
        }

        await grantAchievement(userId, "first_marketplace").catch((err) => {
          logger.warn("first_marketplace achievement grant failed", { userId, error: String(err) })
        })

        return NextResponse.json({ success: true, listingId, expiresAt })
      }

      case "settle-purchase": {
        const { cardId, listingId, txHash } = body

        if (!isMarketDeployed()) {
          return NextResponse.json(
            { error: "The marketplace contract isn't configured on this deployment." },
            { status: 503 },
          )
        }

        const { data: card } = await db
          .from("player_cards")
          .select("owner_id, token_id, list_price, chain_listing_id, player_id")
          .eq("id", cardId)
          .single()
        if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 })

        // Wallets from the database on both sides. The buyer's is what
        // the `Sold` event has to name; the seller's is the cross-check
        // that our record and the chain's listing are the same thing.
        const { data: wallets } = await db
          .from("users")
          .select("id, wallet_address")
          .in("id", [userId, card.owner_id])
        const buyerWallet = wallets?.find((w) => w.id === userId)?.wallet_address
        const sellerWallet = wallets?.find((w) => w.id === card.owner_id)?.wallet_address

        if (!buyerWallet) {
          return NextResponse.json(
            { error: "Your wallet isn't ready yet. Try again in a moment." },
            { status: 409 },
          )
        }

        const sale = await verifyMarketSale({
          txHash,
          listingId: BigInt(listingId),
          expectedBuyer: buyerWallet,
          expectedSeller: sellerWallet ?? null,
          expectedTokenId: card.token_id,
        })
        if (!sale.ok) {
          logger.info("settle-purchase: sale rejected", {
            cardId, listingId, userId, reason: sale.reason,
          })
          return NextResponse.json(
            { error: sale.message ?? "Couldn't verify that purchase.", code: sale.reason },
            { status: sale.reason === "no_receipt" ? 202 : 400 },
          )
        }

        // The price recorded is the one the contract actually charged,
        // not the one in `list_price`. They should agree; if they have
        // drifted, the chain is the one that moved money.
        const paidUsdg = unitsToUsdg(sale.sale!.price)

        const { data: rpcResult, error: rpcErr } = await db.rpc("settle_onchain_purchase", {
          p_buyer_id: userId,
          p_card_id: cardId,
          p_listing_id: Number(listingId),
          p_price: paidUsdg,
          p_tx_hash: txHash.toLowerCase(),
        })
        if (rpcErr) {
          return supabaseErrorResponse(rpcErr, "settle_onchain_purchase RPC error", { cardId, userId })
        }

        const result = rpcResult as {
          success?: boolean
          code?: string
          already_settled?: boolean
          trade_id?: string
          seller_id?: string
          player_id?: string
        }

        if (!result?.success) {
          // The card moved on-chain regardless. Log loudly: this is a
          // state where the buyer holds the token and the database
          // disagrees, and it needs a human.
          logger.error("settle-purchase: chain succeeded but DB refused", {
            cardId, listingId, userId, txHash, code: result?.code,
          })
          return NextResponse.json(
            {
              error:
                "Your purchase went through on-chain but we couldn't record it. Your card is safe — contact support with this transaction.",
              code: result?.code,
              txHash,
            },
            { status: 409 },
          )
        }

        if (result.already_settled) {
          return NextResponse.json({ success: true, tradeId: result.trade_id, alreadySettled: true })
        }

        const playerName = getPlayerById(result.player_id || card.player_id || "")?.shortName || "card"
        adjustBartersForRemovedCard(db, cardId).catch((e) =>
          logger.warn("Post-buy barter cleanup failed", { cardId, error: String(e) }),
        )
        await notifyCardSold(result.seller_id || card.owner_id, playerName, paidUsdg, {
          cardId, playerId: result.player_id, playerName,
        }).catch((e) => logger.warn("Post-buy seller notification failed", { error: String(e) }))
        await notifyCardBought(userId, playerName, paidUsdg, {
          cardId, playerId: result.player_id, playerName,
        }).catch((e) => logger.warn("Post-buy buyer notification failed", { error: String(e) }))

        return NextResponse.json({
          success: true,
          tradeId: result.trade_id,
          price: paidUsdg,
          txHash,
        })
      }

      case "update-price": {
        const { cardId, price, durationDays } = body
        if (!cardId || !price || price < 0.01 || price > 99999.99) {
          return NextResponse.json({ error: "cardId and price ($0.01 - $99,999.99) required" }, { status: 400 })
        }
        const { data: card } = await db.from("player_cards").select("owner_id, is_listed").eq("id", cardId).single()
        if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 })
        if (card.owner_id !== userId) return NextResponse.json({ error: "You don't own this card" }, { status: 403 })
        if (!card.is_listed) return NextResponse.json({ error: "Card is not currently listed" }, { status: 400 })

        // durationDays is optional on update — if omitted, leave expiry alone
        const update: { list_price: number; list_expires_at?: string } = { list_price: price }
        if (durationDays !== undefined) update.list_expires_at = resolveExpiresAt(durationDays)
        await db.from("player_cards").update(update).eq("id", cardId)
        return NextResponse.json({ success: true, expiresAt: update.list_expires_at })
      }

      case "cancel": {
        const { cardId } = body
        // Verify ownership
        const { data: card } = await db.from("player_cards").select("owner_id").eq("id", cardId).single()
        if (!card || card.owner_id !== userId) return NextResponse.json({ error: "Not your card" }, { status: 403 })

        // Only clear the listing — offers are player-scoped (stored in
        // open_offers) and survive this card being un-listed. Buyers still
        // want the player regardless of whose listing they first saw.
        await db.from("player_cards")
          .update({ is_listed: false, list_price: null, list_expires_at: null })
          .eq("id", cardId)
        return NextResponse.json({ success: true })
      }

      // Retired. This is the database-first purchase: debit
      // `users.balance`, move the card, then make the chain agree
      // afterwards via owner-only `adminTransfer`.
      //
      // Both halves of that are gone. `adminTransfer` was removed from
      // the cards contract because it could move any holder's cards
      // without their approval, and `users.balance` is a faucet-funded
      // in-app number, not money — settlement is USDG now. Left
      // enabled, this action would hand out real cards for a balance
      // anyone can top up.
      //
      // Answered rather than deleted, so an old client gets an
      // explanation instead of "Unknown action".
      case "buy": {
        logger.warn("marketplace: legacy buy action called", { userId })
        return NextResponse.json(
          {
            error:
              "This version of the app can't buy cards. Refresh the page — purchases are settled on-chain now.",
            code: "LEGACY_BUY_RETIRED",
          },
          { status: 410 },
        )
      }

      // OFFERS (player-level)
      //
      // An "offer" is a buyer saying "I'll pay $X for any copy of player P,
      // expiring in N days." All offer actions operate on `open_offers`.
      // The card-specific `offers` table is legacy — new writes never touch
      // it, so cancelling/selling a specific listing never orphans an offer.
      // The frontend still passes cardId for discoverability (resolve the
      // player from the card you clicked), but the offer itself is
      // player-scoped.
      case "offer": {
        const { cardId, playerId: playerIdFromBody, amount, durationDays } = body
        if (!amount || amount < 0.01) return NextResponse.json({ error: "Amount too low" }, { status: 400 })
        if (!cardId && !playerIdFromBody) return NextResponse.json({ error: "cardId or playerId required" }, { status: 400 })

        // Resolve player id. If client sent a cardId (typical — user clicked a
        // specific listing), pull the player off that card.
        let resolvedPlayerId: string | null = typeof playerIdFromBody === "string" ? playerIdFromBody : null
        let targetCardOwnerId: string | null = null
        if (cardId) {
          const { data: card } = await db.from("player_cards").select("owner_id, player_id").eq("id", cardId).single()
          if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 })
          if (card.owner_id === userId) return NextResponse.json({ error: "Can't offer on your own card" }, { status: 400 })
          resolvedPlayerId = resolvedPlayerId || card.player_id
          targetCardOwnerId = card.owner_id
        }
        if (!resolvedPlayerId) return NextResponse.json({ error: "Could not resolve playerId" }, { status: 400 })

        // One open offer per (buyer, player). If the buyer already has one
        // active, tell them to use update-offer instead.
        const { data: existing } = await db.from("open_offers")
          .select("id").eq("buyer_id", userId).eq("player_id", resolvedPlayerId)
          .eq("status", "open").maybeSingle()
        if (existing) return NextResponse.json({ error: "You already have an active offer on this player — update or cancel it first" }, { status: 400 })

        const expiresAt = resolveExpiresAt(durationDays)
        const { error: insErr } = await db.from("open_offers").insert({
          buyer_id: userId,
          player_id: resolvedPlayerId,
          price_per_card: amount,
          quantity: 1,
          filled: 0,
          status: "open",
          expires_at: expiresAt,
        })
        if (insErr) return supabaseErrorResponse(insErr, "Marketplace offer insert failed", { userId, playerId: resolvedPlayerId })

        // Notify the seller who sparked this (if it was a listing-sourced offer).
        if (targetCardOwnerId) {
          const player = getPlayerById(resolvedPlayerId)
          await notifyOfferReceived(targetCardOwnerId, player?.shortName || "card", amount, {
            cardId: cardId || undefined,
            playerId: resolvedPlayerId,
            playerName: player?.shortName,
          }).catch((e) => logger.warn("Offer notification failed", { error: String(e) }))
        }
        return NextResponse.json({ success: true, expiresAt })
      }

      case "update-offer": {
        // Updates the buyer's open offer on a player. Accepts either cardId
        // (client resolves player from it) or playerId directly.
        const { cardId, playerId: playerIdFromBody, amount, durationDays } = body
        if (!amount || amount < 0.01) return NextResponse.json({ error: "Amount too low" }, { status: 400 })

        let resolvedPlayerId: string | null = typeof playerIdFromBody === "string" ? playerIdFromBody : null
        if (!resolvedPlayerId && cardId) {
          const { data: card } = await db.from("player_cards").select("player_id").eq("id", cardId).single()
          resolvedPlayerId = card?.player_id ?? null
        }
        if (!resolvedPlayerId) return NextResponse.json({ error: "Could not resolve playerId" }, { status: 400 })

        const { data: existing } = await db.from("open_offers")
          .select("id")
          .eq("buyer_id", userId).eq("player_id", resolvedPlayerId)
          .eq("status", "open").maybeSingle()
        if (!existing) return NextResponse.json({ error: "No active offer to update" }, { status: 404 })

        const update: { price_per_card: number; expires_at?: string } = { price_per_card: amount }
        if (durationDays !== undefined) update.expires_at = resolveExpiresAt(durationDays)
        await db.from("open_offers").update(update).eq("id", existing.id)
        return NextResponse.json({ success: true, expiresAt: update.expires_at })
      }

      case "cancel-offer": {
        // Cancels the buyer's active offer on a player.
        const { cardId, playerId: playerIdFromBody, offerId } = body
        if (!cardId && !playerIdFromBody && !offerId) {
          return NextResponse.json({ error: "cardId, playerId, or offerId required" }, { status: 400 })
        }

        let resolvedPlayerId: string | null = typeof playerIdFromBody === "string" ? playerIdFromBody : null
        if (!resolvedPlayerId && !offerId && cardId) {
          const { data: card } = await db.from("player_cards").select("player_id").eq("id", cardId).single()
          resolvedPlayerId = card?.player_id ?? null
        }

        let offerIdToCancel = offerId as string | undefined
        if (!offerIdToCancel) {
          if (!resolvedPlayerId) return NextResponse.json({ error: "Could not resolve playerId" }, { status: 400 })
          const { data: existing } = await db.from("open_offers")
            .select("id").eq("buyer_id", userId).eq("player_id", resolvedPlayerId)
            .eq("status", "open").maybeSingle()
          if (!existing) return NextResponse.json({ error: "No active offer to cancel" }, { status: 404 })
          offerIdToCancel = existing.id
        }

        await db.from("open_offers")
          .update({ status: "cancelled" })
          .eq("id", offerIdToCancel!)
          .eq("buyer_id", userId)
        return NextResponse.json({ success: true })
      }

      case "get-my-offer-for-card": {
        // Resolves card → player, then returns the caller's open offer on
        // that player (if any). Kept under this name for backward compat
        // with the card modal which passes cardId.
        const { cardId, playerId: playerIdFromBody } = body
        if (!cardId && !playerIdFromBody) return NextResponse.json({ error: "cardId or playerId required" }, { status: 400 })

        let resolvedPlayerId: string | null = typeof playerIdFromBody === "string" ? playerIdFromBody : null
        if (!resolvedPlayerId && cardId) {
          const { data: card } = await db.from("player_cards").select("player_id").eq("id", cardId).single()
          resolvedPlayerId = card?.player_id ?? null
        }
        if (!resolvedPlayerId) return NextResponse.json({ offer: null })

        const now = new Date().toISOString()
        const { data: offer } = await db.from("open_offers")
          .select("id, player_id, buyer_id, price_per_card, expires_at, created_at")
          .eq("player_id", resolvedPlayerId)
          .eq("buyer_id", userId)
          .eq("status", "open")
          .or(`expires_at.is.null,expires_at.gt.${now}`)
          .maybeSingle()

        if (!offer) return NextResponse.json({ offer: null })
        return NextResponse.json({
          offer: {
            id: offer.id,
            cardId: cardId ?? null,
            playerId: offer.player_id,
            buyerId: offer.buyer_id,
            amount: Number(offer.price_per_card),
            status: "pending",
            expiresAt: offer.expires_at,
            createdAt: offer.created_at,
          },
        })
      }

      case "get-my-outgoing-offers": {
        const now = new Date().toISOString()
        const { data: openOffers } = await db.from("open_offers")
          .select("id, player_id, price_per_card, quantity, filled, status, expires_at, created_at")
          .eq("buyer_id", userId)
          .eq("status", "open")
          .or(`expires_at.is.null,expires_at.gt.${now}`)
          .order("created_at", { ascending: false })

        const enrichedOpenOffers = (openOffers || []).map((o) => ({
          type: "open_offer" as const,
          id: o.id,
          playerId: o.player_id,
          pricePerCard: Number(o.price_per_card),
          quantity: o.quantity,
          filled: o.filled,
          remaining: o.quantity - o.filled,
          expiresAt: o.expires_at,
          createdAt: o.created_at,
        }))

        // cardOffers is kept in the response shape for the client's sake,
        // but it's always empty now — all offers are player-level.
        return NextResponse.json({ cardOffers: [], openOffers: enrichedOpenOffers })
      }

      case "get-my-incoming-offers": {
        const now = new Date().toISOString()

        const { data: myCards } = await db.from("player_cards")
          .select("id, player_id, is_listed, list_price")
          .eq("owner_id", userId)
        const myPlayerIds = [...new Set((myCards || []).map((c) => c.player_id))]

        const { data: openOffers } = myPlayerIds.length > 0
          ? await db.from("open_offers")
              .select("id, buyer_id, player_id, price_per_card, quantity, filled, status, expires_at, created_at")
              .in("player_id", myPlayerIds)
              .eq("status", "open")
              .or(`expires_at.is.null,expires_at.gt.${now}`)
              .order("price_per_card", { ascending: false })
          : { data: [] }

        const buyerIds = [...new Set((openOffers || []).map((o) => o.buyer_id))]
        const { data: buyers } = buyerIds.length > 0
          ? await db.from("users").select("id, display_name").in("id", buyerIds)
          : { data: [] }
        const buyerMap = new Map((buyers || []).map((b) => [b.id, b.display_name]))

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
          expiresAt: o.expires_at,
          createdAt: o.created_at,
        }))

        return NextResponse.json({ cardOffers: [], openOffers: shapedOpenOffers })
      }

      case "accept-offer": {
        // Seller accepts an open offer by filling it with their specific card.
        // Thin wrapper over the fill_open_offer RPC — kept under this name
        // because that's what the card modal's "Accept" button calls.
        const { offerId, cardId } = body
        if (!offerId || !cardId) return NextResponse.json({ error: "offerId and cardId required" }, { status: 400 })

        const { data: rpcResult, error: rpcErr } = await db.rpc("fill_open_offer", {
          p_seller_id: userId,
          p_offer_id: offerId,
          p_card_id: cardId,
          p_fee_rate: MARKETPLACE_FEE_RATE,
          p_prize_share: REWARDS_FEE_SHARE,
        })
        if (rpcErr) {
          return supabaseErrorResponse(rpcErr, "fill_open_offer RPC error (accept-offer path)", {
            offerId, cardId,
          })
        }

        const result = rpcResult as { success?: boolean; error?: string; code?: string; trade_id?: string; buyer_id?: string; player_id?: string; price?: number }
        if (!result?.success) {
          const statusMap: Record<string, number> = {
            NOT_FOUND: 404, NOT_OPEN: 400, ALREADY_FILLED: 400,
            CARD_NOT_FOUND: 404, NOT_OWNER: 403, CARD_LIMIT: 400,
            INSUFFICIENT_BALANCE: 400, EXPIRED: 400,
          }
          const status = statusMap[result?.code || ""] || 400
          return NextResponse.json({ error: result?.error || "Accept failed" }, { status })
        }

        const buyerId = result.buyer_id!
        const price = Number(result.price || 0)
        const playerName = getPlayerById(result.player_id || "")?.shortName || "card"
        const offerAcceptCtx = { cardId, playerId: result.player_id, playerName }
        await notifyOfferAccepted(buyerId, playerName, price, offerAcceptCtx).catch((e) => logger.warn("Offer-accept notification failed", { error: String(e) }))
        await notifyCardSold(userId, playerName, price, offerAcceptCtx).catch((e) => logger.warn("Offer-accept seller notification failed", { error: String(e) }))

        if (result.trade_id) {
          await db.from("trades").update({
            on_chain_status: "pending",
            on_chain_attempt_count: 1,
          }).eq("id", result.trade_id)
        }

        const onChain = await settleTradeOnChain(db, cardId, userId, buyerId, price)
        await recordTradeOnChainResult(db, result.trade_id, onChain)
        if (!onChain.success) {
          logger.error("Offer-accept DB committed but on-chain failed — retry pending", { tradeId: result.trade_id, errors: onChain.errors })
        }

        return NextResponse.json({ success: true, tradeId: result.trade_id, onChain })
      }

      // decline-offer kept as a no-op for old client builds — UI no longer
      // surfaces it, buyers can cancel their own offers and sellers just
      // ignore what they don't want.
      case "decline-offer": {
        return NextResponse.json({ success: true })
      }

      case "get-offers": {
        // Seller-side view: "what offers exist on the player of this card?"
        // All open offers for the player, sorted by price DESC. Includes my
        // own historical rows (e.g. my card's player happens to be offered
        // by someone). The modal uses this to let the seller pick whose
        // offer to fill.
        const { cardId } = body
        if (!cardId) return NextResponse.json({ error: "cardId required" }, { status: 400 })

        const { data: card } = await db.from("player_cards").select("player_id").eq("id", cardId).single()
        if (!card?.player_id) return NextResponse.json({ offers: [] })

        const now = new Date().toISOString()
        const { data } = await db.from("open_offers")
          .select("id, player_id, buyer_id, price_per_card, expires_at, created_at")
          .eq("player_id", card.player_id)
          .eq("status", "open")
          .or(`expires_at.is.null,expires_at.gt.${now}`)
          .order("price_per_card", { ascending: false })

        const buyerIds = [...new Set((data || []).map((o) => o.buyer_id))]
        const { data: buyers } = buyerIds.length > 0
          ? await db.from("users").select("id, display_name").in("id", buyerIds)
          : { data: [] }
        const buyerMap = new Map((buyers || []).map((b) => [b.id, b.display_name]))

        return NextResponse.json({
          offers: (data || []).map((o) => ({
            id: o.id,
            cardId, // client-provided context, not from the offer row
            playerId: o.player_id,
            buyerId: o.buyer_id,
            amount: Number(o.price_per_card),
            status: "pending",
            expiresAt: o.expires_at,
            createdAt: o.created_at,
            buyerName: buyerMap.get(o.buyer_id) || "Unknown",
          })),
        })
      }

      // OPEN OFFERS (player-level buy orders)
      // "I want to buy ANY Mbappé card for $5"

      case "create-open-offer": {
        const { playerId, pricePerCard, quantity } = body
        if (!playerId || !pricePerCard || pricePerCard < 0.01) return NextResponse.json({ error: "playerId and pricePerCard required" }, { status: 400 })
        const qty = quantity || 1

        // Per-user active-offer cap so a single user can't flood the
        // open-offers table / marketplace listings page. 10 simultaneous
        // open offers covers serious traders without enabling spam.
        const { count: activeOfferCount } = await db
          .from("open_offers")
          .select("id", { count: "exact", head: true })
          .eq("buyer_id", userId)
          .eq("status", "open")
        if ((activeOfferCount ?? 0) >= 10) {
          return NextResponse.json(
            {
              error: "Active open-offer limit reached (10). Cancel an existing offer before creating a new one.",
              code: "OFFER_LIMIT",
            },
            { status: 400 },
          )
        }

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
          p_prize_share: REWARDS_FEE_SHARE,
        })

        if (rpcErr) {
          return supabaseErrorResponse(rpcErr, "fill_open_offer RPC error (fill path)", {
            userId, offerId: fillId, cardId: fillCardId,
          })
        }

        const result = rpcResult as { success?: boolean; error?: string; code?: string; trade_id?: string; buyer_id?: string; player_id?: string; price?: number }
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
        const fillCtx = { cardId: fillCardId, playerId: result.player_id, playerName: fillPlayer?.shortName }
        await notifyCardSold(userId, fillPlayer?.shortName || "card", result.price || 0, fillCtx).catch((e) => logger.warn("Post-fill seller notification failed", { error: String(e) }))
        await notifyCardBought(result.buyer_id || "", fillPlayer?.shortName || "card", result.price || 0, fillCtx).catch((e) => logger.warn("Post-fill buyer notification failed", { error: String(e) }))

        if (result.trade_id) {
          await db.from("trades").update({
            on_chain_status: "pending",
            on_chain_attempt_count: 1,
          }).eq("id", result.trade_id)
        }

        let onChain: OnChainSettleResult = { success: true, txHashes: [], errors: [] }
        if (result.buyer_id && result.price) {
          onChain = await settleTradeOnChain(db, fillCardId, userId, result.buyer_id, result.price)
        }
        await recordTradeOnChainResult(db, result.trade_id, onChain)
        if (!onChain.success) {
          logger.error("Fill DB committed but on-chain failed — retry pending", { tradeId: result.trade_id, errors: onChain.errors })
        }

        return NextResponse.json({ success: true, tradeId: result.trade_id, onChain })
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

      // RETRY on-chain settlement for a trade whose DB swap committed but
      // whose NFT/USDG transfers failed. Callable by either buyer or seller.
      // Idempotent — already-settled trades return early with a flag.
      case "retry-on-chain-trade": {
        const { tradeId } = body
        if (!tradeId) return NextResponse.json({ error: "tradeId required" }, { status: 400 })

        const { data: trade } = await db.from("trades")
          .select("id, card_id, seller_id, buyer_id, price, on_chain_status, on_chain_attempt_count")
          .eq("id", tradeId).single()
        if (!trade) return NextResponse.json({ error: "Trade not found" }, { status: 404 })
        if (trade.on_chain_status === "settled") {
          return NextResponse.json({ success: true, alreadySettled: true })
        }
        if (trade.seller_id !== userId && trade.buyer_id !== userId) {
          return NextResponse.json({ error: "Not a participant in this trade" }, { status: 403 })
        }

        await db.from("trades").update({
          on_chain_status: "pending",
          on_chain_attempt_count: (trade.on_chain_attempt_count ?? 0) + 1,
        }).eq("id", tradeId)

        const onChain = await settleTradeOnChain(
          db, trade.card_id, trade.seller_id, trade.buyer_id, Number(trade.price),
        )
        await recordTradeOnChainResult(db, tradeId, onChain)

        return NextResponse.json({ success: onChain.success, onChain })
      }

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    }
  } catch (err) {
    return errorResponse(err, "Marketplace POST error")
  }
}
