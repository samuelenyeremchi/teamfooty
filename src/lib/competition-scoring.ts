// Per-competition score derivation.
//
// Given a freshly-scored fixture (or matchday), recomputes
// competition_scores rows for every user whose picks include a player
// in that fixture. Runs after match_scores rows have been written by
// the upstream pipeline.
//
// Logic per round:
//   1. For each active competition (Vicente's + 5 stat comps),
//      the round is `<compId>-<roundLabelLower>` (e.g.
//      'wc2026-cristianos-md1') — same shape per comp, mirrors the
//      seed in migration 043.
//   2. For each user with picks in that (comp, round), sum the
//      comp-scorer output across their picked players' match_scores
//      rows from any fixtures of that matchday.
//   3. Vicente's special case: lineup-based, not picks-based. Reads
//      the user's saved squad directly.
//
// The scoring is idempotent: re-running for the same matchday writes
// the same row to competition_scores via primary-key upsert. Safe to
// invoke after every fixture as well as on a per-matchday cron.

import { ALL_PLAYERS } from "@/data/players"
import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"
import type { RawMatchStats } from "./scoring"
import { getScorer, ACTIVE_SCORER_COMP_IDS, scoreVicentes } from "./scoring/index"
import type { Position } from "@/types"

const STAT_COMP_IDS = ACTIVE_SCORER_COMP_IDS.filter((id) => id !== "wc2026-vicentes")

// Maps a matchday (real WC) or slot (practice) to the round label
// suffix used in competition_rounds.id (`<compId>-<labelLower>`).
//
// Real mode (default): matchdays 1..8 map to md1..md3, r32..f, mirroring
// the seed in migration 043. Out-of-range returns null.
//
// Practice mode: any non-negative slot maps to `practice-<slot>` so the
// 94 slots of the cyclic round-robin each get their own round_id and
// per-slot scores accumulate in competition_scores instead of upserting
// over the same 8 buckets.
function matchdayToRoundLabelLower(matchday: number, mode: ScoringMode = "real"): string | null {
  if (mode === "practice") {
    if (matchday < 0) return null
    return `practice-${matchday}`
  }
  switch (matchday) {
    case 1: return "md1"
    case 2: return "md2"
    case 3: return "md3"
    case 4: return "r32"
    case 5: return "r16"
    case 6: return "qf"
    case 7: return "sf"
    case 8: return "f"
    default: return null
  }
}

export type ScoringMode = "real" | "practice"

// For practice mode the picks the bot/user staked live under a fixed
// "default" round per comp — re-staking every slot would mean 30 bots ×
// 5 stat comps × 94 slots = 14k rows for no game-design reason. So we
// resolve the picks-query round_id separately from the output round_id:
// picks come from <compId>-practice-default, scores get written to
// <compId>-practice-<slot> so leaderboards grow per slot.
function picksRoundIdFor(compId: string, outputLabelLower: string, mode: ScoringMode): string {
  if (mode === "practice") return `${compId}-practice-default`
  return `${compId}-${outputLabelLower}`
}

interface MatchScoreRow {
  player_id: string
  match_id: string
  matchday: number
  minutes_played: number
  goals: number
  assists: number
  yellow_cards: number
  red_cards: number
  own_goals: number
  clean_sheet: boolean
  saves: number
  goals_conceded: number
  penalty_saves: number
  tackles_won: number
  interceptions: number
  blocks: number
  clearances: number
  chances_created: number
  key_passes: number
  through_balls: number
  dribbles_completed: number
  pass_completion_pct: number
  shots_on_target: number
  big_chances_missed: number
  dribbled_past: number
  errors_leading_to_goal: number
  man_of_the_match: boolean
  // Paid-API columns (migration 049). Default 0 on free-tier matches.
  goals_in_box: number
  goals_outside_box: number
  freekick_goals: number
  penalty_goals: number
  big_chances_created: number
  goal_line_clearances: number
}

// Builds a RawMatchStats from a match_scores DB row + the player's
// position (looked up from ALL_PLAYERS). Required because scorers
// expect the typed RawMatchStats shape, not the snake_case DB row.
function rowToStats(row: MatchScoreRow, position: Position): RawMatchStats {
  return {
    playerId: row.player_id,
    matchId: row.match_id,
    position,
    minutesPlayed: row.minutes_played,
    goals: row.goals,
    assists: row.assists,
    yellowCards: row.yellow_cards,
    redCards: row.red_cards,
    ownGoals: row.own_goals,
    cleanSheet: row.clean_sheet,
    saves: row.saves,
    goalsConceded: row.goals_conceded,
    penaltySaves: row.penalty_saves,
    tacklesWon: row.tackles_won,
    interceptions: row.interceptions,
    blocks: row.blocks,
    clearances: row.clearances,
    chancesCreated: row.chances_created,
    keyPasses: row.key_passes,
    throughBalls: row.through_balls,
    dribblesCompleted: row.dribbles_completed,
    passCompletionPct: Number(row.pass_completion_pct) || 0,
    shotsOnTarget: row.shots_on_target,
    bigChancesMissed: row.big_chances_missed,
    dribbledPast: row.dribbled_past,
    errorsLeadingToGoal: row.errors_leading_to_goal,
    manOfTheMatch: row.man_of_the_match,
    goalsInBox: row.goals_in_box ?? 0,
    goalsOutsideBox: row.goals_outside_box ?? 0,
    freekickGoals: row.freekick_goals ?? 0,
    penaltyGoals: row.penalty_goals ?? 0,
    bigChancesCreated: row.big_chances_created ?? 0,
    goalLineClearances: row.goal_line_clearances ?? 0,
  }
}

interface PlayerInfo {
  position: Position
  id: string
}

const PLAYER_BY_ID = new Map<string, PlayerInfo>(
  ALL_PLAYERS.map((p) => [p.id, { id: p.id, position: p.position }]),
)

// ============================================================
// MAIN: recompute competition_scores for a matchday
// ============================================================

interface CompetitionScoringResult {
  matchday: number
  rowsWritten: number
  errors: string[]
}

/** Recomputes competition_scores for every (user, active comp, round)
 *  affected by `matchday`. Idempotent — safe to re-run after every
 *  fixture or on a per-matchday cron.
 *
 *  Reads from match_scores (per-fixture per-player stats) and
 *  competition_picks (per-user lineup), aggregates, and upserts.
 *  Vicente's reads from the legacy `squads` table since lineup
 *  selection lives there.
 *
 *  Pass mode: "practice" when invoked by the practice tournament cron
 *  so each slot writes to its own round_id and bot picks resolve from
 *  the "practice-default" round instead of demanding fresh picks per
 *  slot. */
export async function recomputeCompetitionScoresForMatchday(
  matchday: number,
  options: { mode?: ScoringMode } = {},
): Promise<CompetitionScoringResult> {
  const mode: ScoringMode = options.mode ?? "real"
  const result: CompetitionScoringResult = { matchday, rowsWritten: 0, errors: [] }

  const db = getServiceClient()
  if (!db) {
    result.errors.push("DB not configured")
    return result
  }

  const labelLower = matchdayToRoundLabelLower(matchday, mode)
  if (!labelLower) {
    result.errors.push(`Unknown matchday ${matchday} (mode ${mode})`)
    return result
  }

  // Pull every match_scores row for this matchday once. Used by both
  // Vicente's and stat-comp branches; saves a per-comp re-fetch.
  const { data: rawScoreRows, error: scoreErr } = await db
    .from("match_scores")
    .select("*")
    .eq("matchday", matchday)

  if (scoreErr) {
    result.errors.push(`match_scores fetch failed: ${scoreErr.message}`)
    return result
  }

  const scoreRows = (rawScoreRows ?? []) as MatchScoreRow[]
  if (scoreRows.length === 0) {
    // Pre-event matchday — nothing to score yet. Not an error.
    return result
  }

  // Index for fast lookup by player_id. A player typically has one
  // row per matchday (one fixture); multi-fixture matchdays are
  // possible at knockout stages but rare.
  const rowsByPlayer = new Map<string, MatchScoreRow[]>()
  for (const row of scoreRows) {
    const list = rowsByPlayer.get(row.player_id) ?? []
    list.push(row)
    rowsByPlayer.set(row.player_id, list)
  }

  // ---- Vicente's: read squads table directly --------------------

  await scoreVicentesForMatchday({
    db,
    matchday,
    rowsByPlayer,
    labelLower,
    mode,
    result,
  })

  // ---- Stat comps: read competition_picks ----------------------

  for (const compId of STAT_COMP_IDS) {
    await scoreStatCompForMatchday({
      db,
      compId,
      matchday,
      rowsByPlayer,
      labelLower,
      mode,
      result,
    })
  }

  logger.info("competition-scoring: matchday recomputed", {
    matchday,
    rowsWritten: result.rowsWritten,
    errors: result.errors.length,
  })

  return result
}

// ---- Vicente's branch -------------------------------------------------

interface VicentesContext {
  db: ReturnType<typeof getServiceClient>
  matchday: number
  rowsByPlayer: Map<string, MatchScoreRow[]>
  labelLower: string
  mode: ScoringMode
  result: CompetitionScoringResult
}

interface SquadRow {
  user_id: string
  competition_id: string
  formation_id: string
  gk_card_id: string | null
  def1_card_id: string | null
  def2_card_id: string | null
  def3_card_id: string | null
  def4_card_id: string | null
  mid1_card_id: string | null
  mid2_card_id: string | null
  mid3_card_id: string | null
  mid4_card_id: string | null
  fwd1_card_id: string | null
  fwd2_card_id: string | null
  fwd3_card_id: string | null
  captain_card_id: string | null
}

async function scoreVicentesForMatchday(ctx: VicentesContext): Promise<void> {
  if (!ctx.db) return
  const compId = "wc2026-vicentes"
  const roundId = `${compId}-${ctx.labelLower}`

  // Pull every Vicente's squad. WC scale is bounded (50k users).
  // Post-WC at multi-comp scale, query by competition_id only.
  const { data: squadRows, error } = await ctx.db
    .from("squads")
    .select("user_id, competition_id, formation_id, gk_card_id, def1_card_id, def2_card_id, def3_card_id, def4_card_id, mid1_card_id, mid2_card_id, mid3_card_id, mid4_card_id, fwd1_card_id, fwd2_card_id, fwd3_card_id, captain_card_id")
    .eq("competition_id", "wc2026")  // legacy umbrella id (migration 027 seed)

  if (error) {
    ctx.result.errors.push(`Vicente's squads fetch: ${error.message}`)
    return
  }
  if (!squadRows || squadRows.length === 0) return

  // Resolve all the card_ids in one round-trip.
  const allCardIds = new Set<string>()
  for (const sq of squadRows as SquadRow[]) {
    const ids = [sq.gk_card_id, sq.def1_card_id, sq.def2_card_id, sq.def3_card_id, sq.def4_card_id, sq.mid1_card_id, sq.mid2_card_id, sq.mid3_card_id, sq.mid4_card_id, sq.fwd1_card_id, sq.fwd2_card_id, sq.fwd3_card_id]
    for (const id of ids) if (id) allCardIds.add(id)
  }
  if (allCardIds.size === 0) return

  const { data: cardRows } = await ctx.db
    .from("player_cards")
    .select("id, player_id")
    .in("id", Array.from(allCardIds))

  const cardToPlayer = new Map((cardRows ?? []).map((c) => [c.id as string, c.player_id as string]))

  const upsertRows: { competition_id: string; user_id: string; round_id: string; points: number }[] = []

  for (const sq of squadRows as SquadRow[]) {
    const slotIds = [sq.gk_card_id, sq.def1_card_id, sq.def2_card_id, sq.def3_card_id, sq.def4_card_id, sq.mid1_card_id, sq.mid2_card_id, sq.mid3_card_id, sq.mid4_card_id, sq.fwd1_card_id, sq.fwd2_card_id, sq.fwd3_card_id]
    let total = 0
    for (const cardId of slotIds) {
      if (!cardId) continue
      const playerId = cardToPlayer.get(cardId)
      if (!playerId) continue
      const playerInfo = PLAYER_BY_ID.get(playerId)
      if (!playerInfo) continue
      const playerScores = ctx.rowsByPlayer.get(playerId)
      if (!playerScores || playerScores.length === 0) continue
      let playerTotal = 0
      for (const row of playerScores) {
        const stats = rowToStats(row, playerInfo.position)
        playerTotal += scoreVicentes(stats)
      }
      // Captain × 1.5 multiplier — Vicente's-only by design.
      if (sq.captain_card_id === cardId) {
        playerTotal *= 1.5
      }
      total += playerTotal
    }
    upsertRows.push({
      competition_id: compId,
      user_id: sq.user_id,
      round_id: roundId,
      points: Math.round(total * 10) / 10,
    })
  }

  if (upsertRows.length === 0) return

  // Upsert into competition_scores. PK is (comp, user, round) so a
  // re-run replaces the existing row.
  const { error: upsertErr } = await ctx.db
    .from("competition_scores")
    .upsert(upsertRows, { onConflict: "competition_id,user_id,round_id" })

  if (upsertErr) {
    ctx.result.errors.push(`Vicente's upsert: ${upsertErr.message}`)
    return
  }
  ctx.result.rowsWritten += upsertRows.length
}

// ---- Stat-comp branch -------------------------------------------------

interface StatCompContext {
  db: ReturnType<typeof getServiceClient>
  compId: string
  matchday: number
  rowsByPlayer: Map<string, MatchScoreRow[]>
  labelLower: string
  mode: ScoringMode
  result: CompetitionScoringResult
}

interface PickRow {
  user_id: string
  card_id: string
  is_bench: boolean
}

async function scoreStatCompForMatchday(ctx: StatCompContext): Promise<void> {
  if (!ctx.db) return
  const outputRoundId = `${ctx.compId}-${ctx.labelLower}`
  const picksRoundId = picksRoundIdFor(ctx.compId, ctx.labelLower, ctx.mode)
  const scorer = getScorer(ctx.compId)
  if (!scorer) return  // placeholder comp — skip

  // Pull every pick for this (comp, round). WC scale: ~5 picks/user
  // × 50k users = 250k rows max per stat comp. One query per comp
  // per matchday is fine.
  //
  // Bench rows are included so we can implement pre-match injury
  // sub at the next phase. For now: only starter (is_bench=false)
  // picks earn points.
  //
  // Practice mode reads from <compId>-practice-default (a fixed seed
  // bucket bots stake once) but writes scores under <compId>-practice-
  // <slot>, so leaderboards accumulate per slot.
  const { data: pickRows, error } = await ctx.db
    .from("competition_picks")
    .select("user_id, card_id, is_bench")
    .eq("competition_id", ctx.compId)
    .eq("round_id", picksRoundId)

  if (error) {
    ctx.result.errors.push(`${ctx.compId} picks fetch: ${error.message}`)
    return
  }
  if (!pickRows || pickRows.length === 0) return

  // Resolve card_id → player_id in one round-trip.
  const allCardIds = Array.from(new Set((pickRows as PickRow[]).map((p) => p.card_id)))
  const { data: cardRows } = await ctx.db
    .from("player_cards")
    .select("id, player_id")
    .in("id", allCardIds)

  const cardToPlayer = new Map((cardRows ?? []).map((c) => [c.id as string, c.player_id as string]))

  // Group picks by user, summing only starter contributions.
  const pointsByUser = new Map<string, number>()
  for (const pick of pickRows as PickRow[]) {
    if (pick.is_bench) continue
    const playerId = cardToPlayer.get(pick.card_id)
    if (!playerId) continue
    const playerInfo = PLAYER_BY_ID.get(playerId)
    if (!playerInfo) continue
    const playerScores = ctx.rowsByPlayer.get(playerId)
    if (!playerScores || playerScores.length === 0) continue
    let pickTotal = 0
    for (const row of playerScores) {
      const stats = rowToStats(row, playerInfo.position)
      pickTotal += scorer(stats)
    }
    pointsByUser.set(pick.user_id, (pointsByUser.get(pick.user_id) ?? 0) + pickTotal)
  }

  if (pointsByUser.size === 0) return

  const upsertRows = Array.from(pointsByUser.entries()).map(([userId, points]) => ({
    competition_id: ctx.compId,
    user_id: userId,
    round_id: outputRoundId,
    points: Math.round(points * 10) / 10,
  }))

  const { error: upsertErr } = await ctx.db
    .from("competition_scores")
    .upsert(upsertRows, { onConflict: "competition_id,user_id,round_id" })

  if (upsertErr) {
    ctx.result.errors.push(`${ctx.compId} upsert: ${upsertErr.message}`)
    return
  }
  ctx.result.rowsWritten += upsertRows.length
}
