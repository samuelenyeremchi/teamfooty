// Practice tournament advancement cron.
//
// Runs every 30 minutes during the practice window. Reads the active
// practice_runs row, compares the current wall-clock time against the
// `simulated_matchday_map`, and advances any matchdays whose scheduled
// time has passed. Each advancement triggers `processNewMatches(useMock=
// true)` for that matchday — generating synthetic match results via
// mock-tournament.ts → writing match_scores rows → recomputing
// competition_scores per matchday.
//
// Idempotent: writes upsert-style, so reruns within the same window
// don't double-score. Tracks `last_advanced_matchday` on the
// practice_runs row to avoid replaying older matchdays after a
// schedule edit.
//
// Auth: Vercel cron sends Authorization: Bearer <CRON_SECRET>. Also
// accepts ?secret= for manual runs.

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { generateMockTournament } from "@/lib/mock-tournament"
import { logger } from "@/lib/logger"

export const maxDuration = 60

function authorize(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) return false
  const authHeader = req.headers.get("authorization")
  if (authHeader === `Bearer ${cronSecret}`) return true
  const qs = req.nextUrl.searchParams.get("secret")
  if (qs && qs === cronSecret) return true
  return false
}

interface PracticeRunRow {
  id: string
  comp_id_prefix: string
  is_active: boolean
  started_at: string | null
  ends_at: string | null
  simulated_matchday_map: Record<string, string>
  last_advanced_matchday: number
}

export async function GET(req: NextRequest) {
  if (!authorize(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { data: runRow, error: runErr } = await db
    .from("practice_runs")
    .select("*")
    .eq("is_active", true)
    .maybeSingle()
  if (runErr) {
    logger.error("[practice-tournament] fetch active run failed", { error: runErr.message })
    return NextResponse.json({ error: "fetch failed" }, { status: 500 })
  }
  if (!runRow) {
    return NextResponse.json({ status: "idle", reason: "no active practice run" })
  }

  const run = runRow as PracticeRunRow
  const now = Date.now()

  // Walk the schedule in matchday order. Every matchday whose
  // wall-clock time has passed AND which is greater than the
  // `last_advanced_matchday` watermark gets advanced.
  const sortedMatchdays = Object.keys(run.simulated_matchday_map)
    .map((k) => Number(k))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b)

  const advanced: number[] = []
  for (const md of sortedMatchdays) {
    if (md <= run.last_advanced_matchday) continue
    const scheduledAt = new Date(run.simulated_matchday_map[String(md)]).getTime()
    if (Number.isNaN(scheduledAt)) {
      logger.warn(`[practice-tournament] invalid timestamp in schedule for md ${md}`)
      continue
    }
    if (scheduledAt > now) break    // future — wait

    const result = await advanceOneMatchday(md, run)
    advanced.push(md)
    if (!result.ok) {
      // Don't roll back; partial-advance is OK because the
      // pipeline is idempotent.
      logger.error(`[practice-tournament] advancement failed for md ${md}`, { error: result.error })
      break
    }
  }

  if (advanced.length > 0) {
    const newWatermark = Math.max(...advanced, run.last_advanced_matchday)
    const { error: updErr } = await db
      .from("practice_runs")
      .update({ last_advanced_matchday: newWatermark })
      .eq("id", run.id)
    if (updErr) {
      logger.error("[practice-tournament] watermark write failed", { error: updErr.message })
    }
  }

  return NextResponse.json({
    status: "ok",
    runId: run.id,
    advanced,
    lastAdvancedMatchday: advanced.length > 0
      ? Math.max(...advanced, run.last_advanced_matchday)
      : run.last_advanced_matchday,
  })
}

interface AdvanceResult {
  ok: boolean
  error?: string
  matchesScored?: number
}

/**
 * Advance one synthetic matchday: filter the mock tournament's
 * generated matches to that matchday, write per-player match_scores
 * rows, and trigger competition_scores recompute.
 *
 * Reuses the existing `generateMockTournament()` pipeline — that
 * function already returns matches keyed by matchday with full per-
 * player stat rows.
 */
async function advanceOneMatchday(matchday: number, run: PracticeRunRow): Promise<AdvanceResult> {
  const db = getServiceClient()
  if (!db) return { ok: false, error: "DB not configured" }

  // generateMockTournament returns ALL synthetic matches across the
  // whole tournament; filter to the matchday at hand. Practice runs
  // call this freshly each cron tick so the synthetic data is
  // deterministic per matchday.
  const allMatches = generateMockTournament()
  const matches = allMatches.filter((m) => m.matchday === matchday)
  if (matches.length === 0) {
    return { ok: false, error: `no synthetic matches for matchday ${matchday}` }
  }

  let matchesScored = 0
  for (const match of matches) {
    // Each `match` already contains per-player synthesised stats
    // (see src/lib/mock-tournament.ts). Upsert into match_scores so
    // the existing scoring pipeline can run identically to the live
    // path.
    const rows = match.playerStats.map((ps) => {
      const s = ps.stats
      return {
        player_id: ps.playerId,
        match_id: match.id,
        matchday,
        minutes_played: s.minutesPlayed,
        goals: s.goals,
        assists: s.assists,
        yellow_cards: s.yellowCards,
        red_cards: s.redCards,
        own_goals: s.ownGoals,
        clean_sheet: s.cleanSheet,
        saves: s.saves,
        goals_conceded: s.goalsConceded,
        penalty_saves: s.penaltySaves,
        tackles_won: s.tacklesWon,
        interceptions: s.interceptions,
        blocks: s.blocks,
        clearances: s.clearances,
        chances_created: s.chancesCreated,
        key_passes: s.keyPasses,
        through_balls: s.throughBalls,
        dribbles_completed: s.dribblesCompleted,
        pass_completion_pct: s.passCompletionPct,
        shots_on_target: s.shotsOnTarget,
        big_chances_missed: s.bigChancesMissed,
        dribbled_past: s.dribbledPast,
        errors_leading_to_goal: s.errorsLeadingToGoal,
        man_of_the_match: s.manOfTheMatch,
        total_points: ps.points,
        // Paid-API columns — mock data fills them with zeros via
        // RawMatchStats's defaults (see mock-tournament.ts).
        goals_in_box: s.goalsInBox,
        goals_outside_box: s.goalsOutsideBox,
        freekick_goals: s.freekickGoals,
        penalty_goals: s.penaltyGoals,
        big_chances_created: s.bigChancesCreated,
        goal_line_clearances: s.goalLineClearances,
      }
    })
    const { error } = await db.from("match_scores").upsert(rows, {
      onConflict: "player_id,match_id",
    })
    if (error) {
      logger.error("[practice-tournament] upsert match_scores failed", {
        matchId: match.id,
        error: error.message,
      })
      continue
    }
    matchesScored++
  }

  // Recompute per-comp scores for this matchday — pulls picks +
  // match_scores, runs each comp's scorer, upserts competition_scores.
  // Imports lazily so the route module doesn't pull the heavy
  // pipeline graph when the cron is idle.
  const { recomputeCompetitionScoresForMatchday } = await import("@/lib/competition-scoring")
  const recompResult = await recomputeCompetitionScoresForMatchday(matchday)
  logger.info("[practice-tournament] matchday advanced", {
    runId: run.id,
    matchday,
    matchesScored,
    competitionRowsWritten: recompResult.rowsWritten,
  })

  return { ok: true, matchesScored }
}
