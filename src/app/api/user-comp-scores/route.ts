import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { listRounds, getLatestLockedPracticeRound } from "@/lib/competition-rounds"
import { logger } from "@/lib/logger"
import { WORLD_CUP_START } from "@/lib/utils"

// GET /api/user-comp-scores?compId=X&userId=Y
//
// Returns one row per round in the comp, with the user's points for
// that round (or 0 if no score row exists yet). Ordered by round
// number. Used by the team-page Logs section + the Profile per-comp
// table (Overall + Last Round cells).
//
// Public read (no auth) — leaderboards are public, so per-user
// per-round scores are too.
//
// Practice-round handling
// -----------------------
// listRounds() filters out is_practice=true so the 8-row WC schedule
// renders clean. But the user's competition_scores table DOES carry
// per-slot practice rows (round_id = "<comp>-practice-<N>") written
// by the practice cron. Without surfacing them here, the Profile
// per-comp Overall cell reads 0 even when bots/users have practice
// points sitting in the DB.
//
// Fix:
//   * totalPoints sums every competition_scores row for (user, comp)
//     — practice scores included.
//   * Pre-WC the series gets one extra row: the latest locked
//     practice round, surfaced as the "Last Round" cell on the
//     profile + team tables. Mirrors the leaderboard's Last Round
//     subtab so the two reads agree.
//   * Post-WC the practice row is dropped (anyRealLocked guard); the
//     8-round WC schedule carries all the signal.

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

    const allRows = (scoreRows ?? []) as ScoreRow[]
    const byRound = new Map<string, number>()
    for (const r of allRows) {
      byRound.set(r.round_id, Number(r.points) || 0)
    }

    const now = Date.now()
    const anyRealLocked = rounds.some((r) => r.lockAt.getTime() <= now)
    if (!anyRealLocked && now < WORLD_CUP_START.getTime()) {
      const latestPractice = await getLatestLockedPracticeRound(compId)
      if (latestPractice) {
        rounds.push({ ...latestPractice, roundLabel: "Latest practice" })
      }
    }

    const series = rounds.map((r) => ({
      roundId: r.id,
      roundLabel: r.roundLabel,
      roundNumber: r.roundNumber,
      stage: r.stage,
      lockAt: r.lockAt.toISOString(),
      points: byRound.get(r.id) ?? 0,
      // hasPlayed = lock has passed (so the round is in/post-play)
      hasPlayed: r.lockAt.getTime() < now,
    }))

    // Total: pre-WC includes practice scores so the profile cell
    // shows a non-zero number while bots are warming up. Post-WC
    // excludes practice rows (mirrors /api/leaderboard's Overall
    // post-kickoff filter) so this endpoint's totalPoints always
    // agrees with the user's rank in the leaderboard view.
    const wcLive = now >= WORLD_CUP_START.getTime()
    const total = allRows.reduce((s, r) => {
      if (wcLive && /-practice-/i.test(r.round_id)) return s
      return s + (Number(r.points) || 0)
    }, 0)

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
