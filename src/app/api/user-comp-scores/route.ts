import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { listRounds } from "@/lib/competition-rounds"
import { logger } from "@/lib/logger"

// GET /api/user-comp-scores?compId=X&userId=Y
//
// Returns one row per round in the comp, with the user's points for
// that round (or 0 if no score row exists yet). Ordered by round
// number. Used by the team-page Logs section + the Profile Earnings
// breakdown.
//
// Public read (no auth) — leaderboards are public, so per-user
// per-round scores are too.

interface ScoreRow {
  round_id: string
  points: number | string
}

export async function GET(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const url = new URL(req.url)
  const compId = url.searchParams.get("compId")
  const userId = url.searchParams.get("userId")
  if (!compId || !userId) {
    return NextResponse.json({ error: "compId + userId required" }, { status: 400 })
  }

  try {
    const rounds = await listRounds(compId)
    const { data: scoreRows, error } = await db
      .from("competition_scores")
      .select("round_id, points")
      .eq("competition_id", compId)
      .eq("user_id", userId)

    if (error) {
      logger.error("user-comp-scores fetch", { error: error.message, compId, userId })
      return NextResponse.json({ error: "Failed to load scores" }, { status: 500 })
    }

    const byRound = new Map<string, number>()
    for (const r of (scoreRows ?? []) as ScoreRow[]) {
      byRound.set(r.round_id, Number(r.points) || 0)
    }

    const series = rounds.map((r) => ({
      roundId: r.id,
      roundLabel: r.roundLabel,
      roundNumber: r.roundNumber,
      stage: r.stage,
      lockAt: r.lockAt.toISOString(),
      points: byRound.get(r.id) ?? 0,
      // hasPlayed = lock has passed (so the round is in/post-play)
      hasPlayed: r.lockAt.getTime() < Date.now(),
    }))

    const total = series.reduce((s, r) => s + r.points, 0)
    return NextResponse.json({
      compId,
      userId,
      series,
      totalPoints: Math.round(total * 10) / 10,
    })
  } catch (err) {
    logger.error("user-comp-scores error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: "Failed" }, { status: 500 })
  }
}
