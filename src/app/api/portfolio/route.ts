import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"

// GET /api/portfolio?userId=<id>
//
// Combined portfolio valuation for the profile's Portfolio | Cash
// block. Returns:
//   * cardsFloor — sum across the user's cards of each player's
//                  current marketplace floor price. Cards whose
//                  player has no active listings count as 0 — we
//                  don't fabricate a notional value.
//   * cash       — users.balance (USDG balance; see the transitional note in /api/balance)
//   * total      — cardsFloor + cash, the headline portfolio number
//
// Two batched queries (cards + listings) so the cost stays flat
// regardless of collection size. Public read-only against the
// service client — same scope as /api/collection's user lookup.

export async function GET(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ cardsFloor: 0, cash: 0, total: 0 })

  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ cardsFloor: 0, cash: 0, total: 0 })

  try {
    // 1. User cash balance + their cards (player_ids only — we just
    //    need the multiset to count "how many of each player they
    //    own, valued at that player's floor").
    const [{ data: user }, { data: cards }] = await Promise.all([
      db.from("users").select("balance").eq("id", userId).single(),
      db.from("player_cards").select("player_id").eq("owner_id", userId),
    ])

    const cash = Number(user?.balance || 0)
    const cardRows = cards ?? []
    if (cardRows.length === 0) {
      return NextResponse.json({ cardsFloor: 0, cash, total: cash })
    }

    // 2. Active listings for any player the user owns. We pull
    //    list_price + list_expires_at and filter expired entries
    //    in JS (matches the same filter used elsewhere — Supabase
    //    `or` syntax for "expires_at is null OR > now" is fragile
    //    so we simplify with client-side filtering).
    const uniquePlayerIds = Array.from(new Set(cardRows.map((c) => c.player_id)))
    const { data: listings } = await db
      .from("player_cards")
      .select("player_id, list_price, list_expires_at")
      .eq("is_listed", true)
      .in("player_id", uniquePlayerIds)

    const now = Date.now()
    const floorByPlayer = new Map<string, number>()
    for (const l of listings ?? []) {
      if (l.list_price == null) continue
      if (l.list_expires_at && new Date(l.list_expires_at).getTime() < now) continue
      const price = Number(l.list_price)
      const prev = floorByPlayer.get(l.player_id)
      if (prev == null || price < prev) floorByPlayer.set(l.player_id, price)
    }

    // 3. Each owned card values at its player's current floor.
    //    Cards whose player has no live listing count 0 — no
    //    notional pricing, just real market data.
    let cardsFloor = 0
    for (const c of cardRows) {
      const f = floorByPlayer.get(c.player_id)
      if (f != null) cardsFloor += f
    }
    cardsFloor = Math.round(cardsFloor * 100) / 100

    return NextResponse.json({
      cardsFloor,
      cash: Math.round(cash * 100) / 100,
      total: Math.round((cardsFloor + cash) * 100) / 100,
    })
  } catch (err) {
    logger.error("portfolio GET error", { userId, error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ cardsFloor: 0, cash: 0, total: 0 })
  }
}
