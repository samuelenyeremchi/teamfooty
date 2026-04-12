import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { verifyAuth, checkRateLimit } from "@/lib/api-auth"
import { notifyCardSold, notifyCardBought, notifyOfferReceived, notifyOfferAccepted } from "@/lib/notifications"
import { logger } from "@/lib/logger"
import { adjustBartersForRemovedCard } from "@/lib/barter-cleanup"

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

// ============================================
// POST /api/marketplace — authenticated actions
// ============================================
export async function POST(req: NextRequest) {
  // Rate limit
  const rateCheck = checkRateLimit(req)
  if (!rateCheck.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded. Try again in a minute." }, { status: 429 })
  }

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "Database not configured" }, { status: 500 })

  // Verify auth token
  const auth = await verifyAuth(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await req.json()
    const { action, userId } = body

    if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

    // If Privy verification returned a real privyId, verify the userId belongs to that Privy user
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: user } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!user || user.id !== userId) {
        return NextResponse.json({ error: "User ID mismatch — you can only act on your own behalf" }, { status: 403 })
      }
    }

    switch (action) {
      case "list": {
        const { cardId, price } = body
        if (!cardId || !price || price < 0.01 || price > 99999.99) return NextResponse.json({ error: "cardId and price ($0.01 - $99,999.99) required" }, { status: 400 })

        // Verify caller owns this card + check lockout
        const { data: card } = await db.from("player_cards").select("owner_id, is_listed, listable_after").eq("id", cardId).single()
        if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 })
        if (card.owner_id !== userId) return NextResponse.json({ error: "You don't own this card" }, { status: 403 })
        if (card.is_listed) return NextResponse.json({ error: "Card already listed" }, { status: 400 })

        // 48-hour marketplace lockout for newly claimed cards
        if (card.listable_after && new Date(card.listable_after) > new Date()) {
          const hoursLeft = Math.ceil((new Date(card.listable_after).getTime() - Date.now()) / (1000 * 60 * 60))
          return NextResponse.json({ error: `Card is locked for ${hoursLeft} more hour${hoursLeft === 1 ? "" : "s"} after claiming` }, { status: 400 })
        }

        await db.from("player_cards").update({ is_listed: true, list_price: price }).eq("id", cardId)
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

        // Can't buy your own card
        if (sellerId === userId) return NextResponse.json({ error: "Can't buy your own card" }, { status: 400 })

        // Verify card exists, is listed, at the right price, by the right seller
        const { data: card } = await db.from("player_cards")
          .select("id, player_id, owner_id, is_listed, list_price")
          .eq("id", cardId)
          .single()

        if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 })
        if (!card.is_listed) return NextResponse.json({ error: "Card not listed" }, { status: 400 })
        if (card.owner_id !== sellerId) return NextResponse.json({ error: "Seller mismatch" }, { status: 400 })
        if (Number(card.list_price) !== price) return NextResponse.json({ error: "Price has changed" }, { status: 409 })

        // Check buyer card limit (max 30)
        const { count: buyerCardCount } = await db.from("player_cards")
          .select("id", { count: "exact", head: true })
          .eq("owner_id", userId)
        if ((buyerCardCount || 0) >= 30) return NextResponse.json({ error: "Max 30 cards per user" }, { status: 400 })

        // Check buyer has enough balance
        const { data: buyer } = await db.from("users").select("balance").eq("id", userId).single()
        const buyerBalance = Number(buyer?.balance || 0)
        if (buyerBalance < price) {
          return NextResponse.json({ error: `Insufficient balance. You have $${buyerBalance.toFixed(2)} but need $${price.toFixed(2)}. Claim from faucet on your profile.` }, { status: 400 })
        }

        const platformFee = Math.round(price * 0.05 * 100) / 100
        const prizeContribution = Math.round(platformFee * 0.5 * 100) / 100

        // Deduct from buyer
        await db.from("users").update({ balance: buyerBalance - price }).eq("id", userId)
        await db.from("balance_transactions").insert({ user_id: userId, type: "trade_buy", amount: -price, description: `Bought card` })

        // Credit seller (minus fee)
        const sellerCredit = price - platformFee
        const { data: seller } = await db.from("users").select("balance").eq("id", sellerId).single()
        const sellerBalance = Number(seller?.balance || 0)
        await db.from("users").update({ balance: sellerBalance + sellerCredit }).eq("id", sellerId)
        await db.from("balance_transactions").insert({ user_id: sellerId, type: "trade_sell", amount: sellerCredit, description: `Sold card` })

        // Execute trade atomically via RPC or sequential with checks
        // Record trade
        const { error: tradeErr } = await db.from("trades").insert({
          card_id: cardId, seller_id: sellerId, buyer_id: userId,
          price, platform_fee: platformFee, prize_pool_contribution: prizeContribution,
        })
        if (tradeErr) return NextResponse.json({ error: `Trade recording failed: ${tradeErr.message}` }, { status: 500 })

        // Transfer ownership + delist
        const { error: transferErr } = await db.from("player_cards").update({
          owner_id: userId, is_listed: false, list_price: null,
          acquired_at: new Date().toISOString(),
        }).eq("id", cardId)
        if (transferErr) {
          return NextResponse.json({ error: `Card transfer failed: ${transferErr.message}` }, { status: 500 })
        }

        // Expire pending offers (ignore errors — table might not exist yet)
        try { await db.from("offers").update({ status: "expired" }).eq("card_id", cardId).eq("status", "pending") } catch {}

        // Adjust any barter offers that referenced this card (seller lost it)
        adjustBartersForRemovedCard(db, cardId).catch(() => {})

        // Notify both parties
        const boughtPlayer = getPlayerById(card.player_id || "")
        const playerName = boughtPlayer?.shortName || "card"
        notifyCardSold(sellerId, playerName, price).catch(() => {})
        notifyCardBought(userId, playerName, price).catch(() => {})

        return NextResponse.json({ success: true })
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
        notifyOfferReceived(card.owner_id, offeredPlayer?.shortName || "card", amount).catch(() => {})

        return NextResponse.json({ success: true })
      }

      case "accept-offer": {
        const { offerId, cardId, buyerId, amount } = body
        if (!offerId || !cardId || !buyerId || !amount) return NextResponse.json({ error: "Missing fields" }, { status: 400 })

        // Verify caller owns the card
        const { data: card } = await db.from("player_cards").select("player_id, owner_id").eq("id", cardId).single()
        if (!card || card.owner_id !== userId) return NextResponse.json({ error: "Not your card" }, { status: 403 })

        // Verify offer is still pending
        const { data: offer } = await db.from("offers").select("status, amount").eq("id", offerId).single()
        if (!offer || offer.status !== "pending") return NextResponse.json({ error: "Offer no longer valid" }, { status: 400 })
        if (Number(offer.amount) !== amount) return NextResponse.json({ error: "Offer amount mismatch" }, { status: 409 })

        // Check buyer card limit
        const { count: buyerCards } = await db.from("player_cards")
          .select("id", { count: "exact", head: true })
          .eq("owner_id", buyerId)
        if ((buyerCards || 0) >= 30) return NextResponse.json({ error: "Buyer at max cards" }, { status: 400 })

        const platformFee = Math.round(amount * 0.05 * 100) / 100
        const prizeContribution = Math.round(platformFee * 0.5 * 100) / 100

        // Record trade
        await db.from("trades").insert({
          card_id: cardId, seller_id: userId, buyer_id: buyerId,
          price: amount, platform_fee: platformFee, prize_pool_contribution: prizeContribution,
        })

        // Transfer ownership
        await db.from("player_cards").update({
          owner_id: buyerId, is_listed: false, list_price: null,
          acquired_at: new Date().toISOString(),
        }).eq("id", cardId)

        // Mark this offer accepted, expire others
        await db.from("offers").update({ status: "accepted" }).eq("id", offerId)
        await db.from("offers").update({ status: "expired" }).eq("card_id", cardId).eq("status", "pending").neq("id", offerId)

        // Notify buyer their offer was accepted
        const acceptedPlayer = getPlayerById(card.player_id || "")
        notifyOfferAccepted(buyerId, acceptedPlayer?.shortName || "card", amount).catch(() => {})
        notifyCardSold(userId, acceptedPlayer?.shortName || "card", amount).catch(() => {})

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
            ...o, buyerName: buyerMap.get(o.buyer_id) || "Unknown",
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

        const totalCost = pricePerCard * qty
        const { data: buyerU } = await db.from("users").select("balance").eq("id", userId).single()
        const buyerBal = Number(buyerU?.balance || 0)
        if (buyerBal < totalCost) {
          return NextResponse.json({ error: `Insufficient balance. Need $${totalCost.toFixed(2)}, have $${buyerBal.toFixed(2)}` }, { status: 400 })
        }

        const { data: existingOO } = await db.from("open_offers")
          .select("id").eq("buyer_id", userId).eq("player_id", playerId).eq("status", "open").maybeSingle()
        if (existingOO) return NextResponse.json({ error: "You already have an open offer on this player" }, { status: 400 })

        await db.from("users").update({ balance: buyerBal - totalCost }).eq("id", userId)
        await db.from("balance_transactions").insert({
          user_id: userId, type: "trade_buy", amount: -totalCost,
          description: `Reserved for open offer: ${qty}x ${playerId} @ $${pricePerCard}`,
        })

        await db.from("open_offers").insert({
          buyer_id: userId, player_id: playerId, price_per_card: pricePerCard, quantity: qty,
        })
        return NextResponse.json({ success: true })
      }

      case "cancel-open-offer": {
        const { offerId: ooId } = body
        const { data: oo } = await db.from("open_offers").select("*").eq("id", ooId).single()
        if (!oo) return NextResponse.json({ error: "Offer not found" }, { status: 404 })
        if (oo.buyer_id !== userId) return NextResponse.json({ error: "Not your offer" }, { status: 403 })
        if (oo.status !== "open") return NextResponse.json({ error: "Offer already closed" }, { status: 400 })

        const refund = (oo.quantity - oo.filled) * Number(oo.price_per_card)
        const { data: buyerRefund } = await db.from("users").select("balance").eq("id", userId).single()
        await db.from("users").update({ balance: Number(buyerRefund?.balance || 0) + refund }).eq("id", userId)
        await db.from("balance_transactions").insert({
          user_id: userId, type: "trade_buy", amount: refund, description: `Refund: cancelled open offer`,
        })
        await db.from("open_offers").update({ status: "cancelled" }).eq("id", ooId)
        return NextResponse.json({ success: true })
      }

      case "fill-open-offer": {
        const { offerId: fillId, cardId: fillCardId } = body
        const { data: oo } = await db.from("open_offers").select("*").eq("id", fillId).single()
        if (!oo || oo.status !== "open" || oo.filled >= oo.quantity) return NextResponse.json({ error: "Offer not available" }, { status: 400 })

        const { data: fillCard } = await db.from("player_cards").select("id, player_id, owner_id").eq("id", fillCardId).single()
        if (!fillCard || fillCard.owner_id !== userId) return NextResponse.json({ error: "Not your card" }, { status: 403 })
        if (fillCard.player_id !== oo.player_id) return NextResponse.json({ error: "Card doesn't match offer player" }, { status: 400 })

        const fillPrice = Number(oo.price_per_card)
        const fillFee = Math.round(fillPrice * 0.05 * 100) / 100
        const fillPrize = Math.round(fillFee * 0.5 * 100) / 100
        const fillSellerCredit = fillPrice - fillFee

        await db.from("trades").insert({
          card_id: fillCardId, seller_id: userId, buyer_id: oo.buyer_id,
          price: fillPrice, platform_fee: fillFee, prize_pool_contribution: fillPrize,
        })
        await db.from("player_cards").update({
          owner_id: oo.buyer_id, is_listed: false, list_price: null, acquired_at: new Date().toISOString(),
        }).eq("id", fillCardId)

        const { data: fillSeller } = await db.from("users").select("balance").eq("id", userId).single()
        await db.from("users").update({ balance: Number(fillSeller?.balance || 0) + fillSellerCredit }).eq("id", userId)
        await db.from("balance_transactions").insert({
          user_id: userId, type: "trade_sell", amount: fillSellerCredit, description: `Sold card via open offer`,
        })

        const newFilled = oo.filled + 1
        await db.from("open_offers").update({ filled: newFilled, status: newFilled >= oo.quantity ? "filled" : "open" }).eq("id", fillId)

        // Adjust barter offers that referenced this card (seller lost it)
        adjustBartersForRemovedCard(db, fillCardId).catch(() => {})

        const fillPlayer = getPlayerById(oo.player_id)
        notifyCardSold(userId, fillPlayer?.shortName || "card", fillPrice).catch(() => {})
        notifyCardBought(oo.buyer_id, fillPlayer?.shortName || "card", fillPrice).catch(() => {})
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
