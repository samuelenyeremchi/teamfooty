// Per-competition score derivation.
//
// Given a freshly-scored fixture (or matchday), recomputes
// competition_scores rows for every user whose picks include a player
// in that fixture. Runs after match_scores rows have been written by
// the upstream pipeline.
//
// Logic per round:
//   1. For each active competition (Pep's + 5 stat comps),
//      the round is `<compId>-<roundLabelLower>` (e.g.
//      's2627-cristianos-md1') — same shape per comp, mirrors the
//      seed in migration 043.
//   2. For each user with picks in that (comp, round), sum the
//      comp-scorer output across their picked players' match_scores
//      rows from any fixtures of that matchday.
//   3. Pep's special case: lineup-based, not picks-based. Reads
//      the user's saved squad directly.
//
// The scoring is idempotent: re-running for the same matchday writes
// the same row to competition_scores via primary-key upsert. Safe to
// invoke after every fixture as well as on a per-matchday cron.

import { ALL_PLAYERS } from "@/data/players"
import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"
import type { RawMatchStats } from "./scoring"
import { getScorer, ACTIVE_SCORER_COMP_IDS, scoreLineup } from "./scoring/index"
import type { Position } from "@/types"

const PEPS_COMP_ID = "s2627-peps"
const STAT_COMP_IDS = ACTIVE_SCORER_COMP_IDS.filter((id) => id !== PEPS_COMP_ID)

// Resolving a round
//
// A round id used to be derivable from a number: matchday 5 was "r16",
// so the id was `<compId>-r16`. That stopped being true when the
// domestic competitions moved to equalized gameweeks (migration 075).
//
// Gameweek 7 is not "the seventh matchday" — it is the seventh week in
// which all five leagues happened to play, and which matchday each
// league contributed varies. The UCL keeps numbered league-phase
// matchdays but its knockout ids come from UEFA's own round strings
// ("round-of-16"), which no arithmetic produces either.
//
// So round ids are read from competition_rounds rather than computed.
// One query per scoring pass, and the seed script is the single source
// of truth for what a round is called. The old bracket table survives
// only for practice runs, which are on their way out.

export type ScoringMode = "real" | "practice"

/** Practice runs (migration 066 seed) still use the WC bracket shape:
 *  9 matchdays, 3rd-place its own round, Final at 9. */
function practiceRoundLabel(matchday: number): string | null {
  switch (matchday) {
    case 1: return "md1"
    case 2: return "md2"
    case 3: return "md3"
    case 4: return "r32"
    case 5: return "r16"
    case 6: return "qf"
    case 7: return "sf"
    case 8: return "3rd"
    case 9: return "f"
    default: return null
  }
}

/**
 * competition_id → round_id for a given round number.
 *
 * Every competition that has a round at this number appears; ones that
 * don't are simply absent, and the caller skips them. That absence is
 * meaningful rather than exceptional — the UCL has no round 25, and a
 * domestic gameweek 21 doesn't exist if only 20 weeks aligned.
 */
async function resolveRoundIds(
  db: NonNullable<ReturnType<typeof getServiceClient>>,
  roundNumber: number,
  mode: ScoringMode,
): Promise<Map<string, string>> {
  if (mode === "practice") {
    const label = practiceRoundLabel(roundNumber)
    if (!label) return new Map()
    return new Map(
      [PEPS_COMP_ID, ...STAT_COMP_IDS].map((id) => [id, `${id}-practice-${label}`]),
    )
  }

  const { data, error } = await db
    .from("competition_rounds")
    .select("id, competition_id")
    .eq("round_number", roundNumber)

  if (error) throw new Error(`competition_rounds lookup failed: ${error.message}`)
  return new Map((data ?? []).map((r) => [r.competition_id as string, r.id as string]))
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

// MAIN: recompute competition_scores for a matchday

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
 *  Pep's reads from the legacy `squads` table since lineup
 *  selection lives there. */
export async function recomputeCompetitionScoresForMatchday(
  matchday: number,
  opts: { mode?: ScoringMode } = {},
): Promise<CompetitionScoringResult> {
  const mode: ScoringMode = opts.mode ?? "real"
  const result: CompetitionScoringResult = { matchday, rowsWritten: 0, errors: [] }

  const db = getServiceClient()
  if (!db) {
    result.errors.push("DB not configured")
    return result
  }

  let roundIds: Map<string, string>
  try {
    roundIds = await resolveRoundIds(db, matchday, mode)
  } catch (err) {
    result.errors.push(String(err))
    return result
  }
  if (roundIds.size === 0) {
    // No competition has a round at this number. For a domestic
    // gameweek that means the fixture belongs to a week equalization
    // skipped — expected, not an error.
    return result
  }

  // Pull every match_scores row for this matchday once. Used by both
  // Pep's and stat-comp branches; saves a per-comp re-fetch.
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

  // Lineup comps: read squads table directly

  await scoreLineupForMatchday({
    db,
    matchday,
    rowsByPlayer,
    roundIds,
    result,
  })

  // Stat comps: read competition_picks

  for (const compId of STAT_COMP_IDS) {
    await scoreStatCompForMatchday({
      db,
      compId,
      matchday,
      rowsByPlayer,
      roundIds,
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

// Pep's branch

interface LineupContext {
  db: ReturnType<typeof getServiceClient>
  matchday: number
  rowsByPlayer: Map<string, MatchScoreRow[]>
  /** competition_id → round_id, from resolveRoundIds. */
  roundIds: Map<string, string>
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

async function scoreLineupForMatchday(ctx: LineupContext): Promise<void> {
  if (!ctx.db) return
  const compId = PEPS_COMP_ID
  const roundId = ctx.roundIds.get(compId)
  // No round for this number means this competition sat the week out.
  if (!roundId) return

  // Pull every Pep's squad. WC scale is bounded (50k users).
  // Post-WC at multi-comp scale, query by competition_id only.
  const { data: squadRows, error } = await ctx.db
    .from("squads")
    .select("user_id, competition_id, formation_id, gk_card_id, def1_card_id, def2_card_id, def3_card_id, def4_card_id, mid1_card_id, mid2_card_id, mid3_card_id, mid4_card_id, fwd1_card_id, fwd2_card_id, fwd3_card_id, captain_card_id")
    .eq("competition_id", "wc2026")  // legacy umbrella id (migration 027 seed)

  if (error) {
    ctx.result.errors.push(`Pep's squads fetch: ${error.message}`)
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
        playerTotal += scoreLineup(stats)
      }
      // Captain × 1.5 multiplier — Pep's-only by design.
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
    ctx.result.errors.push(`Pep's upsert: ${upsertErr.message}`)
    return
  }
  ctx.result.rowsWritten += upsertRows.length
}

// Stat-comp branch

interface StatCompContext {
  db: ReturnType<typeof getServiceClient>
  compId: string
  matchday: number
  rowsByPlayer: Map<string, MatchScoreRow[]>
  /** competition_id → round_id, from resolveRoundIds. */
  roundIds: Map<string, string>
  result: CompetitionScoringResult
}

interface PickRow {
  user_id: string
  card_id: string
  is_bench: boolean
}

async function scoreStatCompForMatchday(ctx: StatCompContext): Promise<void> {
  if (!ctx.db) return
  const roundId = ctx.roundIds.get(ctx.compId)
  if (!roundId) return
  const scorer = getScorer(ctx.compId)
  if (!scorer) return  // placeholder comp — skip

  // Pull every pick for this (comp, round). WC scale: ~5 picks/user
  // × 50k users = 250k rows max per stat comp. One query per comp
  // per matchday is fine.
  //
  // Bench rows are included so we can implement pre-match injury
  // sub at the next phase. For now: only starter (is_bench=false)
  // picks earn points.
  const { data: pickRows, error } = await ctx.db
    .from("competition_picks")
    .select("user_id, card_id, is_bench")
    .eq("competition_id", ctx.compId)
    .eq("round_id", roundId)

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
    round_id: roundId,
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
