import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"

// GET /api/marketplace — fetch active listings
export async function GET(req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ listings: [], stats: {} })

  try {
    // Fetch listed cards with seller info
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

    // Get seller names
    const ownerIds = [...new Set(cards.map((c) => c.owner_id))]
    const { data: users } = await db
      .from("users")
      .select("id, display_name")
      .in("id", ownerIds)

    const userMap = new Map(users?.map((u) => [u.id, u.display_name]) || [])

    // Get offer counts per card
    const cardIds = cards.map((c) => c.id)
    const { data: offers } = await db
      .from("offers")
      .select("card_id, amount")
      .in("card_id", cardIds)
      .eq("status", "pending")

    const offersByCard = new Map<string, { count: number; highest: number }>()
    for (const o of offers || []) {
      const existing = offersByCard.get(o.card_id)
      if (existing) {
        existing.count++
        existing.highest = Math.max(existing.highest, Number(o.amount))
      } else {
        offersByCard.set(o.card_id, { count: 1, highest: Number(o.amount) })
      }
    }

    const listings = cards.map((c) => {
      const player = getPlayerById(c.player_id)
      if (!player) return null
      const offerInfo = offersByCard.get(c.id)
      return {
        cardId: c.id,
        playerId: c.player_id,
        sellerId: c.owner_id,
        sellerName: userMap.get(c.owner_id) || "Unknown",
        price: Number(c.list_price),
        mintNumber: c.mint_number,
        offerCount: offerInfo?.count || 0,
        highestOffer: offerInfo?.highest || null,
        player: {
          name: player.name,
          shortName: player.shortName,
          nationality: player.nationality,
          nationalityCode: player.nationalityCode,
          position: player.position,
          rarity: player.rarity,
          rating: player.rating,
          maxSupply: player.maxSupply,
          stats: player.stats,
        },
      }
    }).filter(Boolean)

    // Stats
    const { data: tradeData } = await db
      .from("trades")
      .select("price, prize_pool_contribution")

    const totalVolume = tradeData?.reduce((s, t) => s + Number(t.price), 0) || 0
    const prizePool = tradeData?.reduce((s, t) => s + Number(t.prize_pool_contribution), 0) || 0

    return NextResponse.json({
      listings,
      stats: {
        totalListings: listings.length,
        totalVolume: Math.round(totalVolume * 100) / 100,
        totalTrades: tradeData?.length || 0,
        prizePool: Math.round(prizePool * 100) / 100,
      },
    })
  } catch (err) {
    console.error("Marketplace GET error:", err)
    return NextResponse.json({ listings: [], stats: {} }, { status: 500 })
  }
}

// POST /api/marketplace — list, buy, offer, cancel
export async function POST(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "Database not configured" }, { status: 500 })

  try {
    const body = await req.json()
    const { action, userId } = body

    if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

    switch (action) {
      case "list": {
        const { cardId, price } = body
        if (!cardId || !price) return NextResponse.json({ error: "cardId and price required" }, { status: 400 })

        // Verify ownership
        const { data: card } = await db.from("player_cards").select("owner_id").eq("id", cardId).single()
        if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 })

        // Update listing
        await db.from("player_cards")
          .update({ is_listed: true, list_price: price })
          .eq("id", cardId)

        return NextResponse.json({ success: true })
      }

      case "cancel": {
        const { cardId } = body
        await db.from("player_cards")
          .update({ is_listed: false, list_price: null })
          .eq("id", cardId)

        return NextResponse.json({ success: true })
      }

      case "buy": {
        const { cardId, sellerId, price } = body
        if (!cardId || !sellerId || !price) return NextResponse.json({ error: "Missing fields" }, { status: 400 })

        const platformFee = price * 0.05
        const prizeContribution = platformFee * 0.5

        // Record trade
        await db.from("trades").insert({
          card_id: cardId,
          seller_id: sellerId,
          buyer_id: userId,
          price,
          platform_fee: platformFee,
          prize_pool_contribution: prizeContribution,
        })

        // Transfer ownership
        await db.from("player_cards").update({
          owner_id: userId,
          is_listed: false,
          list_price: null,
          acquired_at: new Date().toISOString(),
        }).eq("id", cardId)

        // Expire pending offers
        await db.from("offers").update({ status: "expired" }).eq("card_id", cardId).eq("status", "pending")

        return NextResponse.json({ success: true })
      }

      case "offer": {
        const { cardId, playerId, amount } = body
        if (!cardId || !amount) return NextResponse.json({ error: "Missing fields" }, { status: 400 })

        await db.from("offers").insert({
          card_id: cardId,
          player_id: playerId || "",
          buyer_id: userId,
          amount,
        })

        return NextResponse.json({ success: true })
      }

      case "accept-offer": {
        const { offerId, cardId, buyerId, amount } = body
        if (!offerId || !cardId || !buyerId || !amount) return NextResponse.json({ error: "Missing fields" }, { status: 400 })

        const platformFee = amount * 0.05
        const prizeContribution = platformFee * 0.5

        // Record trade
        await db.from("trades").insert({
          card_id: cardId,
          seller_id: userId,
          buyer_id: buyerId,
          price: amount,
          platform_fee: platformFee,
          prize_pool_contribution: prizeContribution,
        })

        // Transfer ownership
        await db.from("player_cards").update({
          owner_id: buyerId,
          is_listed: false,
          list_price: null,
          acquired_at: new Date().toISOString(),
        }).eq("id", cardId)

        // Mark offer accepted, expire others
        await db.from("offers").update({ status: "accepted" }).eq("id", offerId)
        await db.from("offers").update({ status: "expired" }).eq("card_id", cardId).eq("status", "pending")

        return NextResponse.json({ success: true })
      }

      case "decline-offer": {
        const { offerId } = body
        await db.from("offers").update({ status: "declined" }).eq("id", offerId)
        return NextResponse.json({ success: true })
      }

      case "get-offers": {
        const { cardId } = body
        const { data } = await db.from("offers")
          .select("id, card_id, player_id, buyer_id, amount, status, expires_at, created_at")
          .eq("card_id", cardId)
          .eq("status", "pending")
          .order("amount", { ascending: false })

        return NextResponse.json({ offers: data || [] })
      }

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    }
  } catch (err) {
    console.error("Marketplace POST error:", err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
