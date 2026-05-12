// Practice tournament advancement cron.
//
// Runs every 30 minutes during the pre-WC window. Drives a 9-matchday
// schedule (MD1-MD3 group stage, R32, R16, QF, SF, 3rd-place, Final)
// off `practice_runs.started_at`: matchday N kicks off N-1 days
// after started_at, with 4 windows (12 / 15 / 18 / 21 UTC) for the
// busy matchdays and fewer for SF / 3rd / Final.
//
// On each tick:
//   1. Read the active practice_runs row + its watermark.
//   2. For each matchday whose first-kickoff window has passed and
//      isn't yet advanced:
//        - Generate pairings (group from real draw; knockouts from
//          standings + bracket advancement).
//        - Generate per-player stats via the practice engine.
//        - Upsert practice_matches + match_scores rows.
//        - Recompute competition_scores for that matchday.
//   3. After MD3: write tournament_state.eliminated_teams +
//      advancing_teams for the practice tournament row, flipping
//      phase from 'group' to 'ro32'.
//   4. After each knockout matchday: append new losers to
//      eliminated_teams and step phase forward.
//   5. Advance the watermark.
//
// Hard date-gate: stops advancing once WC '26 kicks off. The
// practice_runs row stays is_active=true (operator may inspect),
// but the cron refuses to write past that wall clock.
//
// Auth: Authorization: Bearer <CRON_SECRET> or ?secret= for manual.

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import {
  generateGroupMatchday,
  generateKnockoutMatchday,
  buildR32Pairings,
  buildNextRoundPairings,
  build3rdPlacePairing,
  computeGroupStandings,
  getEliminatedAfterGroupStage,
  type PracticeMatchData,
  type KnockoutPairing,
  type KnockoutStageLabel,
} from "@/lib/practice-engine"
import { PRACTICE_T1_SCHEDULE, fifaToDisplayName, type MatchdayConfig } from "@/data/wc26-real-draw"
import { fifaToIso } from "@/lib/fifa-codes"
import { applyPracticeInjuries } from "@/lib/practice-injuries"
import { logger } from "@/lib/logger"
import { WORLD_CUP_START } from "@/lib/utils"

export const maxDuration = 60

// At most two matchdays advance per tick. Each matchday touches up
// to 24 fixtures × ~22 players = ~530 match_scores rows + a full
// scoring recompute over 6 active comps. The 60s ceiling is plenty
// for one matchday; two is the backfill ceiling.
const MAX_MATCHDAYS_PER_TICK = 2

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
  last_advanced_matchday: number
}

// ============================================================
// Schedule resolution
// ============================================================
//
// PRACTICE_T1_SCHEDULE is a template — the windowsUtc + matchCount
// for each matchday are stable across runs; only the date shifts.
// We use practice_runs.started_at as the "MD1 date anchor" and
// derive each matchday's date by adding (matchday - 1) days.

function matchdayDate(startedAt: Date, matchday: number): string {
  const d = new Date(startedAt.getTime())
  d.setUTCDate(d.getUTCDate() + (matchday - 1))
  return d.toISOString().slice(0, 10)
}

function kickoffsForMatchday(template: MatchdayConfig, date: string): Date[] {
  // Distribute matchCount across windows in equal blocks. With 24
  // matches and 4 windows, matches 0-5 fire at window 0, 6-11 at
  // window 1, etc. With 2 matches and 2 windows: 1 per window.
  const out: Date[] = []
  const matchesPerWindow = Math.ceil(template.matchCount / template.windowsUtc.length)
  for (let i = 0; i < template.matchCount; i++) {
    const windowIdx = Math.min(
      Math.floor(i / matchesPerWindow),
      template.windowsUtc.length - 1,
    )
    const hour = template.windowsUtc[windowIdx]
    out.push(new Date(`${date}T${String(hour).padStart(2, "0")}:00:00Z`))
  }
  return out
}

function firstKickoffTime(template: MatchdayConfig, date: string): Date {
  const hour = template.windowsUtc[0]
  return new Date(`${date}T${String(hour).padStart(2, "0")}:00:00Z`)
}

/** A matchday is "due" once its FIRST kickoff window has passed
 *  (matches in later windows are simulated together with the first
 *  on the same tick). Picks lock at firstKickoff - 1h, so the lock
 *  is always done by the time the cron fires. */
function matchdayIsDue(template: MatchdayConfig, date: string, now: Date): boolean {
  return firstKickoffTime(template, date).getTime() <= now.getTime()
}

/** ISO of the next matchday's first kickoff, or null if `current` is
 *  the Final. Used as the returns_at anchor for 1-match suspensions
 *  written by the injury generator after each advance. */
function nextMatchdayFirstKickoffIso(currentMatchday: number, currentDate: string): string | null {
  if (currentMatchday >= 9) return null
  const nextTemplate = PRACTICE_T1_SCHEDULE[currentMatchday]
  if (!nextTemplate) return null
  const nextDateObj = new Date(`${currentDate}T00:00:00Z`)
  nextDateObj.setUTCDate(nextDateObj.getUTCDate() + 1)
  const nextDateStr = nextDateObj.toISOString().slice(0, 10)
  return firstKickoffTime(nextTemplate, nextDateStr).toISOString()
}

// ============================================================
// Phase transitions
// ============================================================

/** Phase the tournament ENTERS after matchday N just finished —
 *  i.e. the next stage about to be played. After MD3 (group done)
 *  the tournament is in R32. After MD4 (R32 done) it's in R16. And
 *  so on. The 3rd-place playoff (MD8) and Final (MD9) both live in
 *  the 'final' phase per the tournament_state CHECK constraint. */
function phaseAfterMatchday(matchday: number): string {
  if (matchday < 3) return "group"      // MD1, MD2 — still in group stage
  if (matchday === 3) return "ro32"     // group done → R32 next
  if (matchday === 4) return "ro16"     // R32 done → R16 next
  if (matchday === 5) return "qf"       // R16 done → QF next
  if (matchday === 6) return "sf"       // QF done → SF next
  if (matchday === 7) return "final"    // SF done → 3rd + Final next
  if (matchday === 8) return "final"    // 3rd done → Final next (still 'final' phase)
  return "complete"                     // matchday >= 9 → tournament over
}

// ============================================================
// Main entry
// ============================================================

export async function GET(req: NextRequest) {
  if (!authorize(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  // Hard date-gate at real WC kickoff. Once the real WC starts the
  // live API-Football provider takes over; practice cron must not
  // continue writing synthetic rows under matchday 1-9 that would
  // collide with real matchday 1-9 fixtures.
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
    .select("id, comp_id_prefix, is_active, started_at, ends_at, last_advanced_matchday")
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
  if (!run.started_at) {
    return NextResponse.json({ status: "idle", reason: "practice_run has no started_at" })
  }
  const startedAt = new Date(run.started_at)
  const now = new Date()
  const lastAdvanced = run.last_advanced_matchday ?? 0

  const advanced: number[] = []
  const errors: Array<{ matchday: number; error: string }> = []

  for (let md = lastAdvanced + 1; md <= 9; md++) {
    if (advanced.length >= MAX_MATCHDAYS_PER_TICK) {
      logger.info("[practice-tournament] tick cap reached — remaining matchdays defer", {
        advancedCount: advanced.length, nextMatchday: md,
      })
      break
    }
    const template = PRACTICE_T1_SCHEDULE[md - 1]
    const date = matchdayDate(startedAt, md)
    if (!matchdayIsDue(template, date, now)) break   // future MD — wait

    const result = await advanceMatchday(md, template, date)
    if (result.ok) {
      advanced.push(md)
    } else {
      errors.push({ matchday: md, error: result.error ?? "unknown" })
      logger.error("[practice-tournament] advancement failed", { matchday: md, error: result.error })
      break
    }
  }

  // Persist the new watermark with a guard against concurrent runs
  // rolling it backwards. The .lt server-side filter folds the
  // condition into the UPDATE so there's no read-modify-write race.
  if (advanced.length > 0) {
    const newWatermark = Math.max(...advanced, lastAdvanced)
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
    errors,
    lastAdvancedMatchday: advanced.length > 0
      ? Math.max(...advanced, lastAdvanced)
      : lastAdvanced,
  })
}

// ============================================================
// Matchday advancement
// ============================================================

interface AdvanceResult {
  ok: boolean
  error?: string
  matchesWritten?: number
}

async function advanceMatchday(
  matchday: number,
  template: MatchdayConfig,
  date: string,
): Promise<AdvanceResult> {
  const db = getServiceClient()
  if (!db) return { ok: false, error: "DB not configured" }

  // 1. Determine pairings + generate match data.
  const kickoffs = kickoffsForMatchday(template, date)
  let matches: PracticeMatchData[]

  try {
    if (matchday <= 3) {
      matches = generateGroupMatchday(matchday as 1 | 2 | 3, kickoffs)
    } else {
      const pairings = await pairingsForKnockoutMatchday(matchday)
      if (!pairings) {
        return { ok: false, error: `couldn't resolve pairings for MD${matchday}` }
      }
      matches = generateKnockoutMatchday(matchday, pairings, kickoffs)
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }

  // 2. Upsert practice_matches metadata.
  const practiceMatchRows = matches.map((m) => ({
    id: m.id,
    matchday: m.matchday,
    stage: m.stage,
    knockout_stage: m.knockoutStage,
    group_letter: m.groupLetter,
    home_code: m.home,
    away_code: m.away,
    home_goals: m.homeGoals,
    away_goals: m.awayGoals,
    home_shootout_score: m.homeShootoutScore,
    away_shootout_score: m.awayShootoutScore,
    status: "ft",
    kickoff_utc: m.kickoffUtc.toISOString(),
    match_date: m.kickoffUtc.toISOString().slice(0, 10),
  }))
  const { error: pmErr } = await db.from("practice_matches").upsert(practiceMatchRows, { onConflict: "id" })
  if (pmErr) {
    logger.error("[practice-tournament] practice_matches upsert failed", { matchday, error: pmErr.message })
    // Don't abort — match_scores is the primary persistence target;
    // metadata loss is recoverable on a re-run.
  }

  // 3. Upsert match_scores per-player stats.
  let matchesWritten = 0
  for (const m of matches) {
    const rows = m.playerStats.map((ps) => {
      const s = ps.stats
      return {
        player_id: ps.playerId,
        match_id: m.id,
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
        goals_in_box: s.goalsInBox,
        goals_outside_box: s.goalsOutsideBox,
        freekick_goals: s.freekickGoals,
        penalty_goals: s.penaltyGoals,
        big_chances_created: s.bigChancesCreated,
        goal_line_clearances: s.goalLineClearances,
        opponent_tla: ps.opponentTla,
        opponent_name: fifaToDisplayName(ps.opponentTla),
      }
    })
    if (rows.length === 0) continue
    const { error } = await db.from("match_scores").upsert(rows, {
      onConflict: "player_id,match_id",
    })
    if (error) {
      logger.error("[practice-tournament] upsert match_scores failed", {
        matchId: m.id, error: error.message,
      })
      continue
    }
    matchesWritten++
  }

  // 4. Per-(player, match) ledger stamps — best_round_points,
  //    motm_count, captain_bonus_points, qualified_to_knockouts_at.
  //    These power the news strip personal-best events + composite
  //    card best-round highlights + captain history.
  const { updateLedgerForMatch, updateAllUserScores } = await import("@/lib/scoring-pipeline")
  for (const m of matches) {
    for (const ps of m.playerStats) {
      // Only stamp the ledger when the player actually took the field.
      // Bench/non-selected players have minutesPlayed=0 and no row;
      // but generatePlayerStats writes minutes 45-90 for every starter,
      // so this almost always runs. Defensive in case minutesPlayed=0
      // sneaks through.
      if (ps.stats.minutesPlayed <= 0) continue
      await updateLedgerForMatch(
        ps.playerId,
        m.id,
        ps.points,
        ps.stats.manOfTheMatch,
        ps.stats.minutesPlayed,
        ps.opponentTla,
        matchday,
      )
    }
  }

  // 5. Per-comp score recompute (writes competition_scores at the
  //    practice round_ids).
  const { recomputeCompetitionScoresForMatchday } = await import("@/lib/competition-scoring")
  const recomp = await recomputeCompetitionScoresForMatchday(matchday, { mode: "practice" })

  // 6. Roll the per-user aggregates (users.weighted_score +
  //    users.total_points + group/knockout splits) so the home
  //    Wunderkinds rail, the marketplace "manager" badge, the
  //    profile total-points chip + the prize-distribution ranking
  //    all reflect the new matchday data. updateAllUserScores
  //    scans every squad in competition_id='wc2026' (bots + real
  //    users) and rebuilds their totals from match_scores.
  await updateAllUserScores()

  // 7. Update tournament_state for downstream gates (burn flow,
  //    UI phase chips, eliminated/advancing lists).
  await updateTournamentStateAfter(matchday, matches)

  // 8. Synthetic injuries + suspensions — populates player_status
  //    so the news strip / fixtures news tab / card status chips
  //    surface "INJURED" / "SUSPENDED" events during practice.
  const nextMatchdayKickoff = nextMatchdayFirstKickoffIso(matchday, date)
  await applyPracticeInjuries(matchday, matches, nextMatchdayKickoff)

  logger.info("[practice-tournament] matchday advanced", {
    matchday, matchesWritten, recompRowsWritten: recomp.rowsWritten,
  })

  return { ok: true, matchesWritten }
}

// ============================================================
// Knockout pairings — read prior matchday's results from DB
// ============================================================

async function pairingsForKnockoutMatchday(matchday: number): Promise<KnockoutPairing[] | null> {
  const db = getServiceClient()
  if (!db) return null

  if (matchday === 4) {
    // R32 = top 2 per group + 8 best 3rds. Pull all group-stage
    // fixtures from practice_matches and recompute standings.
    const groupMatches = await fetchPracticeMatches(db, { stage: "group" })
    if (groupMatches.length === 0) {
      logger.warn("[practice-tournament] R32 pairings requested but no group matches found")
      return null
    }
    return buildR32Pairings(computeGroupStandings(groupMatches))
  }

  if (matchday === 8) {
    // 3rd-place playoff = SF losers
    const sfMatches = await fetchPracticeMatches(db, { matchday: 7 })
    if (sfMatches.length !== 2) {
      logger.warn("[practice-tournament] 3rd-place pairing needs 2 SF matches", { found: sfMatches.length })
      return null
    }
    return [build3rdPlacePairing(sfMatches)]
  }

  // Standard advancement: MD5/6/7/9 pair winners from prior MD.
  const stageMap: Record<number, { prior: number; next: "R16" | "QF" | "SF" | "F" }> = {
    5: { prior: 4, next: "R16" },
    6: { prior: 5, next: "QF"  },
    7: { prior: 6, next: "SF"  },
    9: { prior: 7, next: "F"   },  // Final draws from SF winners (skipping MD8 3rd-place)
  }
  const cfg = stageMap[matchday]
  if (!cfg) return null
  const prior = await fetchPracticeMatches(db, { matchday: cfg.prior })
  if (prior.length === 0) {
    logger.warn(`[practice-tournament] no matches for prior matchday ${cfg.prior}`)
    return null
  }
  return buildNextRoundPairings(prior, cfg.next)
}

interface FetchOpts {
  matchday?: number
  stage?: "group" | "knockout"
}

async function fetchPracticeMatches(
  db: NonNullable<ReturnType<typeof getServiceClient>>,
  opts: FetchOpts,
): Promise<PracticeMatchData[]> {
  let q = db.from("practice_matches")
    .select("id, matchday, stage, knockout_stage, group_letter, home_code, away_code, home_goals, away_goals, home_shootout_score, away_shootout_score, kickoff_utc")
  if (opts.matchday !== undefined) q = q.eq("matchday", opts.matchday)
  if (opts.stage !== undefined) q = q.eq("stage", opts.stage)
  const { data, error } = await q
  if (error || !data) {
    logger.error("[practice-tournament] fetchPracticeMatches failed", { error: error?.message })
    return []
  }
  // playerStats not needed for pairing/standings — leave empty.
  return data.map((r) => ({
    id: r.id as string,
    matchday: r.matchday as number,
    stage: r.stage as "group" | "knockout",
    groupLetter: r.group_letter,
    knockoutStage: r.knockout_stage as KnockoutStageLabel | null,
    home: r.home_code as string,
    away: r.away_code as string,
    homeGoals: (r.home_goals as number | null) ?? 0,
    awayGoals: (r.away_goals as number | null) ?? 0,
    homeShootoutScore: r.home_shootout_score as number | null,
    awayShootoutScore: r.away_shootout_score as number | null,
    kickoffUtc: new Date(r.kickoff_utc as string),
    playerStats: [],
  }))
}

// ============================================================
// tournament_state writes
// ============================================================
//
// The burn flow (src/lib/burn.ts) consumes tournament_state to
// decide when burn is unlocked + which teams are advancing /
// eliminated. We use a separate row id='wc2026-practice' so the
// real WC row stays untouched.
//
// Team codes are stored as ISO alpha-2 to match the seed's
// player.nationalityCode (which the helpers compare against
// directly). FIFA TLA → ISO conversion via fifa-codes.ts.

async function updateTournamentStateAfter(
  matchday: number,
  matches: PracticeMatchData[],
): Promise<void> {
  const db = getServiceClient()
  if (!db) return
  const phase = phaseAfterMatchday(matchday)

  if (matchday < 3) {
    // Still in group stage — only update phase. No eliminations yet.
    await db.from("tournament_state")
      .update({ phase, updated_at: new Date().toISOString(), updated_by: "practice-tournament-cron" })
      .eq("id", "wc2026-practice")
    return
  }

  if (matchday === 3) {
    // Group stage complete — compute eliminated + advancing,
    // translate FIFA → ISO, write to tournament_state.
    const groupMatches = await fetchPracticeMatches(db, { stage: "group" })
    const { advancing, eliminated } = getEliminatedAfterGroupStage(groupMatches)
    const advancingIso = advancing.map((f) => fifaToIso(f) ?? f)
    const eliminatedIso = eliminated.map((f) => fifaToIso(f) ?? f)
    await db.from("tournament_state")
      .update({
        phase: "ro32",
        advancing_teams: advancingIso,
        eliminated_teams: eliminatedIso,
        updated_at: new Date().toISOString(),
        updated_by: "practice-tournament-cron",
      })
      .eq("id", "wc2026-practice")
    return
  }

  // Knockout matchday — accumulate losers into eliminated_teams and
  // advance phase. Fetch the current row to merge with prior lists.
  const { data: prior } = await db.from("tournament_state")
    .select("eliminated_teams, advancing_teams")
    .eq("id", "wc2026-practice")
    .maybeSingle()
  const priorElim = new Set<string>(Array.isArray(prior?.eliminated_teams) ? (prior.eliminated_teams as string[]) : [])
  const priorAdv  = new Set<string>(Array.isArray(prior?.advancing_teams)  ? (prior.advancing_teams as string[])  : [])

  // Identify losers in this matchday. The 3rd-place playoff loser
  // is technically not "eliminated" any more meaningfully than
  // they were after the SF, but flagging them keeps the column
  // consistent.
  const losers: string[] = []
  for (const m of matches) {
    const winnerFifa = matchWinnerFromRow(m)
    const loserFifa = winnerFifa === m.home ? m.away : m.home
    losers.push(loserFifa)
  }
  for (const fifa of losers) {
    const iso = fifaToIso(fifa) ?? fifa
    priorElim.add(iso)
    priorAdv.delete(iso)
  }

  await db.from("tournament_state")
    .update({
      phase: matchday === 9 ? "complete" : phase,
      eliminated_teams: Array.from(priorElim),
      advancing_teams: Array.from(priorAdv),
      updated_at: new Date().toISOString(),
      updated_by: "practice-tournament-cron",
    })
    .eq("id", "wc2026-practice")
}

function matchWinnerFromRow(m: PracticeMatchData): string {
  if (m.homeGoals > m.awayGoals) return m.home
  if (m.awayGoals > m.homeGoals) return m.away
  if (m.homeShootoutScore !== null && m.awayShootoutScore !== null) {
    return m.homeShootoutScore > m.awayShootoutScore ? m.home : m.away
  }
  return m.home   // defensive fallback
}
