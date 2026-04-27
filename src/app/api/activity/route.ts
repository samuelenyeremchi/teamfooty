import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { verifyAuth } from "@/lib/api-auth"
import { logger } from "@/lib/logger"
import { errorResponse } from "@/lib/api-errors"

// GET /api/activity — marketplace trade activity feed.
//
// Query params:
//   scope    "all" | "mine"           (default: "all"; "mine" requires auth)
//   since    "24h" | "7d" | "all"     (default: "all")
//   playerId optional uuid             — filter to a single player's history
//   limit    1..100                    (default: 50)
//   offset   number                    (default: 0)
//
// Returns:
//   { trades: ActivityRow[], total: number, hasMore: boolean }
//
// Powers the marketplace "Activity" tab. Single endpoint instead of
// extending /api/marketplace because the GET-with-filters semantics
// were starting to bend the marketplace route's POST-action shape.

const SINCE_HOURS: Record<string, number | null> = {
  "24h": 24,
  "7d":  24 * 7,
  "all": null,
}

export async function GET(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ trades: [], total: 0, hasMore: false })

  try {
    const url = req.nextUrl
    const scope    = (url.searchParams.get("scope") || "all").toLowerCase()
    const since    = (url.searchParams.get("since") || "all").toLowerCase()
    const playerId = url.searchParams.get("playerId")
    const limit    = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || "50")))
    const offset   = Math.max(0, Number(url.searchParams.get("offset") || "0"))

    if (scope !== "all" && scope !== "mine") {
      return NextResponse.json({ error: "scope must be 'all' or 'mine'" }, { status: 400 })
    }
    if (!(since in SINCE_HOURS)) {
      return NextResponse.json({ error: "since must be '24h', '7d', or 'all'" }, { status: 400 })
    }

    let userId: string | null = null
    if (scope === "mine") {
      const auth = await verifyAuth(req)
      if (!auth.authenticated || !auth.privyId) {
        return NextResponse.json({ error: "Auth required for scope=mine" }, { status: 401 })
      }
      const { data: u } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!u) return NextResponse.json({ trades: [], total: 0, hasMore: false })
      userId = u.id
    }

    // Build the trades query. Filtering on `mine` requires an OR over
    // buyer_id + seller_id (a user can be either side of a trade).
    // We need to join card → player_id, and buyer + seller users for
    // display names. Two-step: pull trades, then resolve.
    let q = db
      .from("trades")
      .select("id, card_id, buyer_id, seller_id, price, traded_at", { count: "exact" })
      .order("traded_at", { ascending: false })

    const sinceHours = SINCE_HOURS[since]
    if (sinceHours != null) {
      const cutoff = new Date(Date.now() - sinceHours * 3600 * 1000).toISOString()
      q = q.gte("traded_at", cutoff)
    }

    if (scope === "mine" && userId) {
      q = q.or(`buyer_id.eq.${userId},seller_id.eq.${userId}`)
    }

    if (playerId) {
      // Trades don't store playerId directly — resolve via player_cards.
      // Pull the matching card ids first, then filter.
      const { data: cardsForPlayer } = await db
        .from("player_cards")
        .select("id")
        .eq("player_id", playerId)
      const cardIds = (cardsForPlayer || []).map((c) => c.id)
      if (cardIds.length === 0) {
        return NextResponse.json({ trades: [], total: 0, hasMore: false })
      }
      q = q.in("card_id", cardIds)
    }

    const { data: tradesRaw, count } = await q.range(offset, offset + limit - 1)
    if (!tradesRaw || tradesRaw.length === 0) {
      return NextResponse.json({ trades: [], total: count || 0, hasMore: false })
    }

    // Resolve cards (for player_id + mint_number) and user display names.
    const cardIds = tradesRaw.map((t) => t.card_id)
    const userIds = [...new Set(tradesRaw.flatMap((t) => [t.buyer_id, t.seller_id]))]

    const [{ data: cards }, { data: users }] = await Promise.all([
      db.from("player_cards").select("id, player_id, mint_number").in("id", cardIds),
      db.from("users").select("id, display_name").in("id", userIds),
    ])

    const cardMap = new Map((cards || []).map((c) => [c.id, c]))
    const userMap = new Map((users || []).map((u) => [u.id, u.display_name as string | null]))
    const displayName = (id: string) => userMap.get(id) || `User-${id.slice(-4)}`

    const trades = tradesRaw.map((t) => {
      const card = cardMap.get(t.card_id)
      const player = card?.player_id ? getPlayerById(card.player_id) : null
      return {
        id: t.id,
        cardId: t.card_id,
        playerId: card?.player_id || null,
        playerName: player?.shortName || "Unknown",
        rating: player?.rating || 0,
        rank: player?.rank || "squad-player",
        position: player?.position || null,
        nationalityCode: player?.nationalityCode || null,
        price: Number(t.price),
        buyerId: t.buyer_id,
        buyerName: displayName(t.buyer_id),
        sellerId: t.seller_id,
        sellerName: displayName(t.seller_id),
        tradedAt: t.traded_at,
        mintNumber: card?.mint_number ?? null,
      }
    })

    return NextResponse.json({
      trades,
      total: count || trades.length,
      hasMore: (count || trades.length) > offset + trades.length,
    })
  } catch (err) {
    logger.error("Activity API error", { error: err instanceof Error ? err.message : String(err) })
    return errorResponse(err, "Activity GET error")
  }
}
