import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { enforceRateLimit } from "@/lib/rate-limit"
import { WORLD_CUP_START } from "@/lib/utils"

// GET /api/leaderboard?compId=X&roundId=Y&userId=Z&limit=N
//
// Returns leaderboard for a (competition, round). When roundId is
// omitted (or "total"), aggregates SUM(points) across all rounds for
// the comp.
//
// Public read (no auth required) — leaderboards render for anon users
// too. userId is optional; when supplied, the response includes the
// user's row (and rank) regardless of whether they're in the top N.
//
// Pre-tournament: returns empty entries[] + 0 totalActive — UI shows
// the existing pre-tournament empty state.

interface ScoreRow {
  user_id: string
  points: number | string  // numeric serializes as string in some clients
}

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "read")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const url = new URL(req.url)
  const compId = url.searchParams.get("compId")
  const roundId = url.searchParams.get("roundId")
  const userId = url.searchParams.get("userId")
  const limit = Math.min(Number(url.searchParams.get("limit") ?? "100"), 500)

  if (!compId) {
    return NextResponse.json({ error: "compId required" }, { status: 400 })
  }

  // ---- Aggregate scores per user ----
  //
  // When roundId is provided, fetch that round's rows directly. When
  // omitted (Total tab), aggregate SUM(points) across all rounds for
  // the comp. We do the SUM client-side because Supabase's PostgREST
  // doesn't expose GROUP BY without an RPC; for WC's 8 rounds × ~50k
  // users that's ~400k rows max — well within memory and faster than
  // a round-trip per user.
  //
  // Practice-round handling: pre-WC the practice scoring cron writes
  // competition_scores rows under "<comp>-practice-<slot>". Pre-WC we
  // INCLUDE them in the Overall sum so the leaderboard isn't all
  // zeros before kickoff. Post-WC we EXCLUDE them via
  // `not_ilike(%practice%)` so practice points don't inflate real
  // tournament rank — the real WC starts everyone on a level field.
  //
  // Once active-user counts approach hundreds of thousands, replace
  // with a Postgres view + materialized refresh on round close.

  const totalMode = !roundId || roundId === "total"
  const wcLive = Date.now() >= WORLD_CUP_START.getTime()

  let query = db.from("competition_scores").select("user_id, points").eq("competition_id", compId)
  if (!totalMode) {
    query = query.eq("round_id", roundId)
  } else if (wcLive) {
    // Filter out practice rounds from the Overall total post-kickoff.
    // PostgREST's `not.ilike` accepts a SQL LIKE pattern.
    query = query.not("round_id", "ilike", "%-practice-%")
  }

  const { data: scoreRows, error } = await query
  if (error) {
    logger.error("leaderboard fetch failed", { error: error.message, compId, roundId })
    return NextResponse.json({ error: "Failed to load scores" }, { status: 500 })
  }

  // Aggregate (defensive: sum even when roundId is set so duplicate
  // rows for the same (comp, round, user) — shouldn't exist per the
  // PK in migration 045 — sum cleanly).
  const aggregated = new Map<string, number>()
  for (const row of (scoreRows as ScoreRow[]) ?? []) {
    const pts = Number(row.points) || 0
    aggregated.set(row.user_id, (aggregated.get(row.user_id) ?? 0) + pts)
  }

  if (aggregated.size === 0) {
    return NextResponse.json({
      compId,
      roundId: totalMode ? null : roundId,
      entries: [],
      totalActive: 0,
      userEntry: null,
    })
  }

  // Resolve display names for the leaderboard rows in one query.
  const allUserIds = Array.from(aggregated.keys())
  const { data: userRows } = await db
    .from("users")
    .select("id, display_name")
    .in("id", allUserIds)

  const displayName = new Map((userRows ?? []).map((u) => [u.id as string, (u.display_name as string) || ""]))

  // Sort by points DESC then by userId ASC for stable tiebreak.
  const sorted = Array.from(aggregated.entries())
    .map(([uid, pts]) => ({
      userId: uid,
      displayName: displayName.get(uid) || "Player",
      points: Math.round(pts * 10) / 10,
    }))
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points
      return a.userId.localeCompare(b.userId)
    })

  const totalActive = sorted.filter((r) => r.points > 0).length
  const top = sorted.slice(0, limit).map((entry, idx) => ({
    rank: idx + 1,
    ...entry,
  }))

  // userEntry — surfaces the requester's row if they're outside the
  // top N. Lets the UI render a sticky "Your position" card without
  // a second fetch. Skipped when userId not provided or absent.
  let userEntry = null
  if (userId) {
    const idx = sorted.findIndex((r) => r.userId === userId)
    if (idx >= 0) {
      userEntry = {
        rank: idx + 1,
        userId,
        displayName: sorted[idx].displayName,
        points: sorted[idx].points,
      }
    }
  }

  return NextResponse.json({
    compId,
    roundId: totalMode ? null : roundId,
    entries: top,
    totalActive,
    userEntry,
  })
}
