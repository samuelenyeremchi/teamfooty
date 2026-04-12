import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"

// GET /api/price-history?playerId=xxx — get trade history for a player
export async function GET(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ history: [] })

  const playerId = req.nextUrl.searchParams.get("playerId")
  if (!playerId) return NextResponse.json({ history: [] })

  try {
    // Get all trades for cards of this player
    const { data: trades } = await db
      .from("trades")
      .select("price, traded_at, player_cards!trades_card_id_fkey(player_id)")
      .order("traded_at", { ascending: true })
      .limit(50)

    if (!trades) return NextResponse.json({ history: [] })

    // Filter to matching player and format
    interface TradeRow { price: number; traded_at: string; player_cards?: { player_id: string } | { player_id: string }[] | null }
    const history = (trades as unknown as TradeRow[])
      .filter((t) => {
        const pc = t.player_cards
        if (!pc) return false
        // Supabase may return a single object or array depending on the join
        const pid = Array.isArray(pc) ? pc[0]?.player_id : pc.player_id
        return pid === playerId
      })
      .map((t) => ({
        price: Number(t.price),
        date: t.traded_at,
      }))

    // Also compute stats
    const prices = history.map((h: { price: number }) => h.price)
    const stats = prices.length > 0 ? {
      current: prices[prices.length - 1],
      low: Math.min(...prices),
      high: Math.max(...prices),
      avg: Math.round(prices.reduce((a: number, b: number) => a + b, 0) / prices.length * 100) / 100,
      trades: prices.length,
    } : null

    return NextResponse.json({ history, stats })
  } catch (err) {
    logger.error("Price history API error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ history: [] })
  }
}
