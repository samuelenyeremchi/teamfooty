import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"

// GET /api/floor-stats?playerId=<id>
//
// Returns current floor + a 24-hour trade-avg comparison so the Bio
// slide can render a price-direction indicator next to the floor:
//   Floor $30  +12%   (floor 12% above where the market just cleared)
//
// Floor history isn't snapshotted in the schema; the cleanest signal
// we can produce today is current floor (from active listings) vs.
// the average price of trades that cleared in the last 24h. If
// nothing's traded in the last 24h, we return delta_pct: null and
// the UI hides the indicator (showing 0% would be wrong — no signal
// is different from no change).
//
// Public read-only — no sensitive data; the marketplace already
// surfaces individual listings + trades to anyone who looks.
export async function GET(req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ floor: null, listingCount: 0, h24: null })

  const playerId = req.nextUrl.searchParams.get("playerId")
  if (!playerId) return NextResponse.json({ floor: null, listingCount: 0, h24: null })

  try {
    // Active listings → current floor + count.
    const { data: listings } = await db
      .from("player_cards")
      .select("list_price, list_expires_at")
      .eq("player_id", playerId)
      .eq("is_listed", true)

    const validListings = (listings ?? []).filter((l) => {
      if (l.list_price == null) return false
      if (l.list_expires_at && new Date(l.list_expires_at).getTime() < Date.now()) return false
      return true
    })
    const floor = validListings.length > 0
      ? Math.min(...validListings.map((l) => Number(l.list_price)))
      : null

    // Trades in the last 24h for this player → average sale price.
    // We pull a wider window (50 most-recent) and filter in JS to dodge
    // the embed-relationship complexity of joining player_cards through
    // trades.card_id at the SQL layer with a clean WHERE on player_id.
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { data: trades } = await db
      .from("trades")
      .select("price, traded_at, player_cards!trades_card_id_fkey(player_id)")
      .gte("traded_at", since)
      .order("traded_at", { ascending: false })
      .limit(100)

    interface TradeRow { price: number | string; traded_at: string; player_cards?: { player_id: string } | { player_id: string }[] | null }
    const matching = ((trades ?? []) as unknown as TradeRow[])
      .map((t) => {
        const pc = t.player_cards
        const pid = Array.isArray(pc) ? pc[0]?.player_id : pc?.player_id
        return { price: Number(t.price), pid }
      })
      .filter((t) => t.pid === playerId)
      .map((t) => t.price)

    const h24Avg = matching.length > 0
      ? matching.reduce((s, p) => s + p, 0) / matching.length
      : null

    // Delta: floor vs. the 24h average. Positive = floor above where
    // the market cleared (sellers asking more than recent buyers paid);
    // negative = floor below.
    const deltaPct = (floor != null && h24Avg != null && h24Avg > 0)
      ? Math.round(((floor - h24Avg) / h24Avg) * 100)
      : null

    return NextResponse.json({
      floor,
      listingCount: validListings.length,
      h24: matching.length > 0
        ? {
          trades: matching.length,
          avgPrice: Math.round(h24Avg! * 100) / 100,
          deltaPct,
        }
        : null,
    })
  } catch (err) {
    logger.error("floor-stats GET error", { playerId, error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ floor: null, listingCount: 0, h24: null })
  }
}
