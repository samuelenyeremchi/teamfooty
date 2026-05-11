// Practice tournament advancement cron.
//
// Runs every 30 minutes during the practice window (pre-WC). Reads
// the active practice_runs row, computes the wall-clock schedule
// implied by `started_at` (each slot is 12 matches; slots are 6h
// apart within a day, days are 24h apart), and advances any slots
// whose scheduled time has passed. Each advancement generates 12
// fresh practice matches with full per-player stats via
// generatePracticeSlot → writes match_scores rows → triggers
// recomputeCompetitionScoresForMatchday so leaderboards + In Form
// + Top Rated + Wunderkinds dashboards refresh.
//
// Idempotent: writes upsert-style on match_scores, so reruns within
// the same window don't double-score. Tracks `last_advanced_matchday`
// on practice_runs as the slot watermark (the column predates the
// slot-vs-matchday distinction; we reuse it).
//
// Auth: Vercel cron sends Authorization: Bearer <CRON_SECRET>. Also
// accepts ?secret= for manual runs.

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import {
  generatePracticeSlot,
  scheduledTimeForSlot,
  TOTAL_PRACTICE_SLOTS,
  type PracticeMatch,
} from "@/lib/practice-engine"
import { logger } from "@/lib/logger"
import { WORLD_CUP_START } from "@/lib/utils"

export const maxDuration = 60

// Cap on slots advanced per cron tick. Each advancement runs the full
// scoring recompute over every active comp, which at WC scale costs
// roughly 2-4s on Supabase free tier. With maxDuration=60s and a
// safety margin for network + cold-start overhead, six slots is
// comfortably under the cliff. The remainder gets picked up by the
// next scheduled tick (every 30 min), so a 24-slot backlog drains in
// at most 4 ticks (~2h) — fine for a backfill scenario, and at steady
// state only one or two slots are due per tick.
const MAX_SLOTS_PER_TICK = 6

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

  // Hard date-gate: once WC '26 kicks off, the practice cron stops
  // advancing slots. Real WC fixtures will write match_scores rows
  // under matchday 1..8, and the dashboards switch to those (see the
  // in-form / top-stats endpoints). Without this gate the cron would
  // keep writing slot-94+ rows that mix with real matchday data.
  //
  // The practice_runs row remains is_active=true; we just refuse to
  // advance. This is safer than auto-flipping is_active because an
  // operator can still inspect the run for forensic purposes.
  if (Date.now() >= WORLD_CUP_START.getTime()) {
    return NextResponse.json({
      status: "halted",
      reason: "WC '26 has started — practice cron is date-gated",
      wcStartIso: WORLD_CUP_START.toISOString(),
    })
  }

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
  const startTime = run.started_at ? new Date(run.started_at).getTime() : now

  // Walk slots in order. Advance any whose scheduled time is in the
  // past AND which is greater than the watermark. The schedule is
  // computed from started_at — no need to populate a per-slot map.
  const advanced: number[] = []
  for (let slot = run.last_advanced_matchday + 1; slot < TOTAL_PRACTICE_SLOTS; slot++) {
    if (advanced.length >= MAX_SLOTS_PER_TICK) {
      logger.info("[practice-tournament] tick cap reached — remaining slots defer to next run", {
        advancedCount: advanced.length,
        nextSlot: slot,
      })
      break
    }
    const scheduledAt = scheduledTimeForSlot(startTime, slot)
    if (scheduledAt > now) break    // future — wait

    const result = await advancePracticeSlot(slot, scheduledAt)
    advanced.push(slot)
    if (!result.ok) {
      // Don't roll back; partial-advance is OK because the
      // pipeline is idempotent.
      logger.error(`[practice-tournament] advancement failed for slot ${slot}`, { error: result.error })
      break
    }
  }

  if (advanced.length > 0) {
    // Guarded write: only update the watermark when our new value is
    // strictly greater than what's already on disk. Prevents a slower
    // concurrent run from rolling the watermark backwards if a faster
    // run wrote ahead of us. (The .lt filter is applied server-side
    // by Supabase, so the WHERE clause runs in the same statement as
    // the UPDATE — no read-modify-write race.)
    const newWatermark = Math.max(...advanced, run.last_advanced_matchday)
    const { error: updErr } = await db
      .from("practice_runs")
      .update({ last_advanced_matchday: newWatermark })
      .eq("id", run.id)
      .lt("last_advanced_matchday", newWatermark)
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
 * Advance one practice slot: generate 12 fresh matches with random
 * scores + per-player stats via the practice engine, upsert into
 * match_scores AND practice_matches (match-level metadata for the
 * Fixtures > Matches tab), then trigger competition_scores recompute.
 *
 * Match IDs are deterministic on (slot, home, away), so re-running
 * the cron for the same slot replaces rather than duplicates rows.
 */
async function advancePracticeSlot(slot: number, scheduledAt: number): Promise<AdvanceResult> {
  const db = getServiceClient()
  if (!db) return { ok: false, error: "DB not configured" }

  const matches: PracticeMatch[] = generatePracticeSlot(slot)
  if (matches.length === 0) {
    return { ok: false, error: `practice schedule exhausted (slot ${slot})` }
  }

  // Persist match-level metadata so the Fixtures > Matches tab can
  // render the slot's 12 games. Date is the UTC calendar day of
  // kickoff — used by the matches list to group by day.
  const kickoffIso = new Date(scheduledAt).toISOString()
  const matchDateIso = kickoffIso.slice(0, 10)
  const practiceMatchRows = matches.map((m) => ({
    id: m.id,
    slot: m.slot,
    round: m.round,
    home_code: m.homeTeam,
    away_code: m.awayTeam,
    home_goals: m.homeGoals,
    away_goals: m.awayGoals,
    kickoff_utc: kickoffIso,
    match_date: matchDateIso,
  }))
  const { error: pmErr } = await db.from("practice_matches").upsert(practiceMatchRows, { onConflict: "id" })
  if (pmErr) {
    logger.error("[practice-tournament] practice_matches upsert failed", { slot, error: pmErr.message })
    // Don't abort — match_scores write is the primary goal; metadata
    // is recoverable on a re-run.
  }

  let matchesScored = 0
  for (const match of matches) {
    const rows = match.playerStats.map((ps) => {
      const s = ps.stats
      return {
        player_id: ps.playerId,
        match_id: match.id,
        matchday: slot,   // re-use the matchday column as slot index for practice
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
        goals_in_box: s.goalsInBox,
        goals_outside_box: s.goalsOutsideBox,
        freekick_goals: s.freekickGoals,
        penalty_goals: s.penaltyGoals,
        big_chances_created: s.bigChancesCreated,
        goal_line_clearances: s.goalLineClearances,
      }
    })
    if (rows.length === 0) continue   // teams without seeded players: skip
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

  // Recompute per-comp scores for this slot — pulls picks +
  // match_scores, runs each comp's scorer, upserts competition_scores.
  // Practice mode resolves picks from the per-comp practice-default
  // bucket and writes scores per slot so leaderboards accumulate.
  const { recomputeCompetitionScoresForMatchday } = await import("@/lib/competition-scoring")
  const recompResult = await recomputeCompetitionScoresForMatchday(slot, { mode: "practice" })
  logger.info("[practice-tournament] slot advanced", {
    slot,
    matchesScored,
    competitionRowsWritten: recompResult.rowsWritten,
  })

  return { ok: true, matchesScored }
}
