import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { WORLD_CUP_START } from "@/lib/utils"

// Real WC matchdays live in [1, 8]. Practice slots use [0, 93]. Once
// the WC kicks off, exclude practice rows so the avg-points metric
// reflects real performance only.
const WC_MATCHDAY_MAX = 8

// GET /api/avg-points?ids=playerId1,playerId2,...
//
// Returns the per-player average fantasy points across all fixtures
// the player actually appeared in (minutes_played > 0). Powers the
// Team builder's pitch metric toggle: users can switch the giant
// number on each lineup card from rating → avg points so they can
// optimise their squad based on real performance, not just FIFA-card
// rating.
//
// Pre-tournament every player returns null (they haven't played
// anything yet); UI shows "—" for those slots.
//
// Public read-only — same scope as /api/match-log and /api/news.

export async function GET(req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ averages: {} })

  const idsParam = req.nextUrl.searchParams.get("ids")
  if (!idsParam) return NextResponse.json({ averages: {} })

  // Cap input list size — defensive against abuse / runaway queries.
  // 50 covers any reasonable squad + bench + spillover; the current
  // squad is 8 starters + 3 bench so we have headroom.
  const ids = idsParam.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 50)
  if (ids.length === 0) return NextResponse.json({ averages: {} })

  try {
    const wcLive = Date.now() >= WORLD_CUP_START.getTime()
    let query = db
      .from("match_scores")
      .select("player_id, minutes_played, total_points")
      .in("player_id", ids)
      .gt("minutes_played", 0)
    if (wcLive) {
      query = query.gte("matchday", 1).lte("matchday", WC_MATCHDAY_MAX)
    }
    const { data: rows } = await query

    const sums = new Map<string, { total: number; count: number }>()
    for (const r of rows ?? []) {
      const pid = r.player_id as string
      const pts = Number(r.total_points ?? 0)
      const acc = sums.get(pid) ?? { total: 0, count: 0 }
      acc.total += pts
      acc.count += 1
      sums.set(pid, acc)
    }

    const averages: Record<string, number | null> = {}
    for (const id of ids) {
      const acc = sums.get(id)
      averages[id] = acc && acc.count > 0
        ? Math.round((acc.total / acc.count) * 10) / 10
        : null
    }

    return NextResponse.json({ averages })
  } catch (err) {
    logger.error("avg-points GET error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ averages: {} })
  }
}
