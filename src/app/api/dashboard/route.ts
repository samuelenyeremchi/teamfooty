import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { logger } from "@/lib/logger"
import { enforceRateLimit } from "@/lib/rate-limit"

// GET /api/dashboard?userId=xxx — aggregated dashboard data
// Returns: top 10 leaderboard, recent sales, user rank
// Public data (no auth required) — userId is optional for personalized rank
export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "read")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ top10: [], recentSales: [], userRank: null })

  const userId = req.nextUrl.searchParams.get("userId")

  try {
    // Top 10 users by weighted score
    const { data: top10Raw } = await db
      .from("users")
      .select("id, display_name, weighted_score")
      .gt("weighted_score", 0)
      .order("weighted_score", { ascending: false })
      .limit(10)

    const top10 = (top10Raw || []).map((u, i) => ({
      rank: i + 1,
      name: u.display_name || `User-${u.id.slice(-4)}`,
      points: Math.round((Number(u.weighted_score) || 0) * 10) / 10,
    }))

    // Recent trades (last 20 — dashboard renders this as a vertical-
    // scroll list inside a fixed-height container). Column is
    // `traded_at` per migration 001; an earlier rev pointed at
    // `created_at` (which doesn't exist on this table) and silently
    // returned nothing — that's why the home "Recent sales" rail
    // was always empty even after real trades.
    const { data: tradesRaw } = await db
      .from("trades")
      .select("id, card_id, buyer_id, price, traded_at")
      .order("traded_at", { ascending: false })
      .limit(20)

    let recentSales: { cardId: string; playerId: string; playerName: string; rating: number; rank: string; price: number; buyer: string; timeAgo: string }[] = []

    if (tradesRaw && tradesRaw.length > 0) {
      // Get card details
      const cardIds = tradesRaw.map((t) => t.card_id)
      const { data: cards } = await db
        .from("player_cards")
        .select("id, player_id")
        .in("id", cardIds)

      const cardMap = new Map((cards || []).map((c) => [c.id, c.player_id]))

      // Get buyer names
      const buyerIds = [...new Set(tradesRaw.map((t) => t.buyer_id))]
      const { data: buyers } = await db
        .from("users")
        .select("id, display_name")
        .in("id", buyerIds)

      const buyerMap = new Map((buyers || []).map((b) => [b.id, b.display_name]))

      recentSales = tradesRaw.map((t) => {
        const playerId = cardMap.get(t.card_id)
        const player = playerId ? getPlayerById(playerId) : null
        const hoursAgo = Math.floor((Date.now() - new Date(t.traded_at).getTime()) / (1000 * 60 * 60))
        return {
          cardId: t.card_id,
          playerId: playerId || "",
          playerName: player?.shortName || "Unknown",
          rating: player?.rating || 0,
          rank: player?.rank || "squad-player",
          price: Number(t.price),
          buyer: buyerMap.get(t.buyer_id) || "Unknown",
          timeAgo: hoursAgo < 1 ? "just now" : hoursAgo < 24 ? `${hoursAgo}h ago` : `${Math.floor(hoursAgo / 24)}d ago`,
        }
      })
    }

    // User rank (optional)
    let userRank: number | null = null
    let userTotalCards = 0
    if (userId) {
      const { data: user } = await db
        .from("users")
        .select("weighted_score")
        .eq("id", userId)
        .single()

      if (user) {
        const { count } = await db
          .from("users")
          .select("id", { count: "exact", head: true })
          .gt("weighted_score", Number(user.weighted_score) || 0)

        userRank = (count || 0) + 1
      }

      const { count: cardCount } = await db
        .from("player_cards")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", userId)

      userTotalCards = cardCount || 0
    }

    // Total user count for rank context
    const { count: totalUsers } = await db
      .from("users")
      .select("id", { count: "exact", head: true })

    return NextResponse.json({
      top10,
      recentSales,
      userRank,
      userTotalCards,
      totalUsers: totalUsers || 0,
    })
  } catch (err) {
    logger.error("Dashboard API error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ top10: [], recentSales: [], userRank: null, totalUsers: 0 })
  }
}
