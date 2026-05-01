// Scoring Pipeline
// Orchestrates: match-data provider → Scoring Engine → Supabase → Leaderboard
// Can run in two modes:
// 1. LIVE: Fetches real match data via the configured provider (api-football
//         if paid key is set, otherwise free football-data.org)
// 2. MOCK: Uses mock tournament data for testing

import { ALL_PLAYERS } from "@/data/players"
import { calculateMatchPoints, applyCaptainMultiplier, calculateWeightedScore, classifyMatchday } from "./scoring"
import {
  getFinishedMatches,
  buildMatchStatsFromBasicData,
  stageToMatchday,
  getMatchEvents,
  tallyPlayerEvents,
} from "./football-data"
import { getMatchDataProvider } from "./match-data"
import { generateMockTournament, MockMatch } from "./mock-tournament"
import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"
import { recomputeCompetitionScoresForMatchday } from "./competition-scoring"

// Set of TLAs we've already warned about, so a single mismatch doesn't
// spam the log on every cron tick.
const WARNED_TLA_MISMATCHES = new Set<string>()

// Get DB client — scoring runs server-side via API route
function getDB() { return getServiceClient() }

interface ScoredMatch {
  playerId: string
  matchId: string
  matchday: number
  totalPoints: number
}

// ============================================
// MAIN: Process new matches (live or mock)
// ============================================

export async function processNewMatches(useMock = false): Promise<{ matchesScored: number; playersScored: number; failedRows: number }> {
  if (!getDB()) {
    return { matchesScored: 0, playersScored: 0, failedRows: 0 }
  }

  if (useMock) {
    return processMockTournament()
  }

  // Pick whichever match-data provider is configured. Returns null if
  // neither API-Football nor football-data is set up — in which case
  // scoring is a no-op (rather than a hard fail).
  const provider = getMatchDataProvider()
  if (!provider) {
    logger.info("Scoring: no match-data provider configured, skipping")
    return { matchesScored: 0, playersScored: 0, failedRows: 0 }
  }

  // For this sprint the live pipeline still calls football-data helpers
  // directly inside the loop. Full provider-based implementation activates
  // when the paid API lands — swap happens in processLiveMatches, no
  // caller-side changes needed.
  logger.info("Scoring: running live pipeline", { provider: provider.name })
  return processLiveMatches()
}

// ============================================
// LIVE: Process real matches from football-data.org
// ============================================

async function processLiveMatches(): Promise<{ matchesScored: number; playersScored: number; failedRows: number }> {
  if (!getDB()) return { matchesScored: 0, playersScored: 0, failedRows: 0 }

  const matches = await getFinishedMatches()
  let matchesScored = 0
  let playersScored = 0
  let failedRows = 0
  // Track unique matchdays touched in this pass so we can recompute
  // competition_scores once per matchday rather than once per fixture.
  const touchedMatchdays = new Set<number>()

  for (const match of matches) {
    const matchId = match.id.toString()

    // Check if already scored
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: existing } = await (getDB()!.from("match_scores") as any)
      .select("id")
      .eq("match_id", matchId)
      .limit(1)

    if (existing && existing.length > 0) continue

    const matchday = stageToMatchday(match.stage, match.matchday)
    const homeGoals = match.score.fullTime.home || 0
    const awayGoals = match.score.fullTime.away || 0

    const homeTla = match.homeTeam.tla
    const awayTla = match.awayTeam.tla

    // Find our players that match these teams. If both sides come up empty,
    // it's almost certainly a TLA-vs-nationalityCode mismatch — log once
    // per offending TLA so the operator notices.
    const homePlayers = ALL_PLAYERS.filter((p) => p.nationalityCode === homeTla).slice(0, 11)
    const awayPlayers = ALL_PLAYERS.filter((p) => p.nationalityCode === awayTla).slice(0, 11)

    if (homePlayers.length === 0 && !WARNED_TLA_MISMATCHES.has(homeTla)) {
      WARNED_TLA_MISMATCHES.add(homeTla)
      logger.warn("Scoring: no players match TLA — likely nationalityCode mismatch", {
        tla: homeTla,
        teamName: match.homeTeam.name,
        hint: "Verify ALL_PLAYERS nationalityCode values match football-data.org TLAs",
      })
    }
    if (awayPlayers.length === 0 && !WARNED_TLA_MISMATCHES.has(awayTla)) {
      WARNED_TLA_MISMATCHES.add(awayTla)
      logger.warn("Scoring: no players match TLA — likely nationalityCode mismatch", {
        tla: awayTla,
        teamName: match.awayTeam.name,
        hint: "Verify ALL_PLAYERS nationalityCode values match football-data.org TLAs",
      })
    }

    // Pull real per-event data: goals, assists, own goals, cards. One extra
    // API call per match against /matches/{id}. Worth it — without this
    // every player would score 0 goals / 0 assists, which is useless. If
    // the call fails (rate limit, transient), fall back to zeros.
    const events = await getMatchEvents(match.id)

    // Score home players with real per-player tallies.
    for (const player of homePlayers) {
      const tally = events
        ? tallyPlayerEvents(player.name, events)
        : { goals: 0, assists: 0, ownGoals: 0, yellowCards: 0, redCards: 0 }
      const stats = buildMatchStatsFromBasicData(
        player.id, matchId, player.position, 90,
        tally.goals, tally.assists, tally.yellowCards, tally.redCards,
        awayGoals,
      )
      stats.ownGoals = tally.ownGoals
      const points = calculateMatchPoints(stats)
      await insertMatchScore(matchId, player.id, matchday, stats, points, awayTla, match.awayTeam.name)
        .then((ok) => { if (ok) playersScored++; else failedRows++ })
      await updateLedgerForMatch(player.id, matchId, points, stats.manOfTheMatch, stats.minutesPlayed, awayTla, matchday)
    }

    // Score away players.
    for (const player of awayPlayers) {
      const tally = events
        ? tallyPlayerEvents(player.name, events)
        : { goals: 0, assists: 0, ownGoals: 0, yellowCards: 0, redCards: 0 }
      const stats = buildMatchStatsFromBasicData(
        player.id, matchId, player.position, 90,
        tally.goals, tally.assists, tally.yellowCards, tally.redCards,
        homeGoals,
      )
      stats.ownGoals = tally.ownGoals
      const points = calculateMatchPoints(stats)
      await insertMatchScore(matchId, player.id, matchday, stats, points, homeTla, match.homeTeam.name)
        .then((ok) => { if (ok) playersScored++; else failedRows++ })
      await updateLedgerForMatch(player.id, matchId, points, stats.manOfTheMatch, stats.minutesPlayed, homeTla, matchday)
    }

    matchesScored++
    touchedMatchdays.add(matchday)
  }

  if (matchesScored > 0) {
    await updateAllUserScores()
    // Recompute per-comp leaderboard scores for every matchday touched
    // in this pass. Idempotent — safe even if a matchday is re-scored.
    // Errors are logged but don't fail the pipeline.
    for (const md of touchedMatchdays) {
      const result = await recomputeCompetitionScoresForMatchday(md)
      if (result.errors.length > 0) {
        logger.warn("Scoring: competition_scores recompute had errors", {
          matchday: md,
          rowsWritten: result.rowsWritten,
          errors: result.errors,
        })
      }
    }
  }

  return { matchesScored, playersScored, failedRows }
}

// ============================================
// MOCK: Process simulated tournament
// ============================================

async function processMockTournament(): Promise<{ matchesScored: number; playersScored: number; failedRows: number }> {
  if (!getDB()) return { matchesScored: 0, playersScored: 0, failedRows: 0 }

  const matches = generateMockTournament()
  let matchesScored = 0
  let playersScored = 0
  let failedRows = 0

  // Track unique matchdays touched so competition_scores recomputes
  // once per matchday after the loop, not per fixture.
  const touchedMatchdays = new Set<number>()

  for (const match of matches) {
    // Check if already scored
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: existing } = await (getDB()!.from("match_scores") as any)
      .select("id")
      .eq("match_id", match.id)
      .limit(1)

    if (existing && existing.length > 0) continue

    for (const playerStat of match.playerStats) {
      const ok = await insertMatchScore(
        match.id,
        playerStat.playerId,
        match.matchday,
        playerStat.stats,
        playerStat.points,
        playerStat.opponentTla,
        null,
      )
      if (ok) playersScored++
      else failedRows++
      await updateLedgerForMatch(
        playerStat.playerId,
        match.id,
        playerStat.points,
        playerStat.stats.manOfTheMatch,
        playerStat.stats.minutesPlayed,
        playerStat.opponentTla,
        match.matchday,
      )
    }
    matchesScored++
    touchedMatchdays.add(match.matchday)
  }

  if (matchesScored > 0) {
    await updateAllUserScores()
    for (const md of touchedMatchdays) {
      const result = await recomputeCompetitionScoresForMatchday(md)
      if (result.errors.length > 0) {
        logger.warn("Scoring: competition_scores recompute had errors (mock)", {
          matchday: md,
          rowsWritten: result.rowsWritten,
          errors: result.errors,
        })
      }
    }
  }

  return { matchesScored, playersScored, failedRows }
}

// ============================================
// DB: Insert score + Update user totals
// ============================================

async function insertMatchScore(
  matchId: string,
  playerId: string,
  matchday: number,
  stats: { minutesPlayed: number; goals: number; assists: number; yellowCards: number; redCards: number; ownGoals: number; cleanSheet: boolean; saves: number; goalsConceded: number; penaltySaves: number; tacklesWon: number; interceptions: number; blocks: number; clearances: number; chancesCreated: number; keyPasses: number; throughBalls: number; dribblesCompleted: number; passCompletionPct: number; shotsOnTarget: number; bigChancesMissed: number; dribbledPast: number; errorsLeadingToGoal: number; manOfTheMatch: boolean },
  totalPoints: number,
  opponentTla: string | null,
  opponentName: string | null,
): Promise<boolean> {
  if (!getDB()) return false

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (getDB()!.from("match_scores") as any).upsert({
    player_id: playerId,
    match_id: matchId,
    matchday,
    minutes_played: stats.minutesPlayed,
    goals: stats.goals,
    assists: stats.assists,
    yellow_cards: stats.yellowCards,
    red_cards: stats.redCards,
    own_goals: stats.ownGoals,
    clean_sheet: stats.cleanSheet,
    saves: stats.saves,
    goals_conceded: stats.goalsConceded,
    penalty_saves: stats.penaltySaves,
    tackles_won: stats.tacklesWon,
    interceptions: stats.interceptions,
    blocks: stats.blocks,
    clearances: stats.clearances,
    chances_created: stats.chancesCreated,
    key_passes: stats.keyPasses,
    through_balls: stats.throughBalls,
    dribbles_completed: stats.dribblesCompleted,
    pass_completion_pct: stats.passCompletionPct,
    shots_on_target: stats.shotsOnTarget,
    big_chances_missed: stats.bigChancesMissed,
    dribbled_past: stats.dribbledPast,
    errors_leading_to_goal: stats.errorsLeadingToGoal,
    man_of_the_match: stats.manOfTheMatch,
    total_points: totalPoints,
    opponent_tla: opponentTla,
    opponent_name: opponentName,
  }, { onConflict: "player_id,match_id" })

  if (error) {
    // Surface the failure — previously we discarded `error` from the
    // awaited promise, which let migration drift (e.g. opponent_tla
    // column missing) silently no-op every upsert while the caller
    // happily incremented playersScored. Loud failure is the right
    // shape for a scoring pass; the cron pipeline summarises into
    // its response payload.
    logger.error("Scoring: match_score upsert failed", {
      playerId, matchId, matchday,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      code: (error as any).code,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      message: (error as any).message,
      hint: "Check that all match_scores columns from migrations 038 onward are applied.",
    })
    return false
  }
  return true
}

// ============================================
// LEDGER: per-card-instance stamp updates
// ============================================
//
// Called once per (player, match) right after a fresh match_score row is
// written. Fans ledger updates out to every player_cards row of that
// player. Idempotent: the `existing` check above ensures we only enter
// this branch on the first time a match is scored, so increments are
// counted exactly once.
//
// Updates issued:
//   * motm_count        — +1 if MOTM
//   * best_round_*      — overwritten if this fixture's points beat the
//                         card-instance's prior best (read-modify-write
//                         per instance)
//   * qualified_to_knockouts_at — stamped once on knockout-stage matches
//                                 if the card-instance hadn't qualified
//                                 yet (only cards that existed at this
//                                 moment get the stamp; cards minted
//                                 later don't)
//   * captained_count + captain_bonus_points — +1 + (points * 0.5) on
//                         every squad whose current captain card belongs
//                         to this player. Uses the SIMPLE captain-attr
//                         route (current captain at scoring time, not a
//                         per-match captain history).
//
// Captain attribution + best_round only count when the player actually
// played (minutes_played > 0). MOTM and knockout-stamp don't gate on
// minutes since a benched MOTM is impossible and the qualification
// stamp is squad-team-level, not minutes-level.
async function updateLedgerForMatch(
  playerId: string,
  matchId: string,
  points: number,
  isMotm: boolean,
  minutesPlayed: number,
  opponentTla: string | null,
  matchday: number,
): Promise<void> {
  const db = getDB()
  if (!db) return

  const stage = classifyMatchday(matchday)
  const isKnockout = stage === "knockout"
  const playedMinutes = minutesPlayed > 0

  // Surface any ledger-write failure with enough context to point at
  // the bad column / row. Previously these awaits discarded `.error`,
  // which let migration drift silently no-op every ledger update.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const flagLedgerError = (op: string, err: any) => {
    if (!err) return
    logger.error("Scoring ledger update failed", {
      op, playerId, matchId, matchday,
      code: err.code, message: err.message,
      hint: "Check that all player_cards ledger columns from migrations 038 onward are applied.",
    })
  }

  // 1. MOTM increment on every instance of this player. Read-modify-write
  //    is fine — the cardinality is small (a player has at most a few
  //    hundred outstanding card-instances) and ledger writes only happen
  //    once per match thanks to the `existing` check upstream.
  if (isMotm) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: cards, error: motmReadErr } = await (db.from("player_cards") as any)
      .select("id, motm_count")
      .eq("player_id", playerId)
    flagLedgerError("motm_read", motmReadErr)
    for (const c of cards ?? []) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: motmWriteErr } = await (db.from("player_cards") as any)
        .update({ motm_count: (c.motm_count ?? 0) + 1 })
        .eq("id", c.id)
      flagLedgerError("motm_write", motmWriteErr)
    }
  }

  if (playedMinutes && Number.isFinite(points)) {
    // best_round: read-modify-write per instance. We only flip when the
    // new fixture beats the existing best (or the card has no best yet).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: cards, error: bestReadErr } = await (db.from("player_cards") as any)
      .select("id, best_round_points")
      .eq("player_id", playerId)
    flagLedgerError("best_round_read", bestReadErr)
    for (const c of cards ?? []) {
      const prior = c.best_round_points == null ? null : Number(c.best_round_points)
      if (prior == null || points > prior) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error: bestWriteErr } = await (db.from("player_cards") as any)
          .update({
            best_round_points: points,
            best_round_opponent: opponentTla,
          })
          .eq("id", c.id)
        flagLedgerError("best_round_write", bestWriteErr)
      }
    }
  }

  if (isKnockout) {
    // Stamp every existing card-instance that hasn't qualified yet.
    // Cards minted AFTER this moment won't have the column set — this
    // is the "held through qualification" semantic from the roadmap.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: knockoutErr } = await (db.from("player_cards") as any)
      .update({ qualified_to_knockouts_at: new Date().toISOString() })
      .eq("player_id", playerId)
      .is("qualified_to_knockouts_at", null)
    flagLedgerError("knockout_stamp", knockoutErr)
  }

  // 2. Captain stamp — only if the player actually played and there were
  //    points on the board. Two-step lookup keeps the query shape simple
  //    without relying on Supabase embed naming.
  if (playedMinutes && points !== 0) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: captainCards, error: capReadErr } = await (db.from("player_cards") as any)
      .select("id, captained_count, captain_bonus_points")
      .eq("player_id", playerId)
    flagLedgerError("captain_read_cards", capReadErr)
    if (captainCards && Array.isArray(captainCards) && captainCards.length > 0) {
      const captainCardIds = captainCards.map((c: { id: string }) => c.id)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: squadsUsingThemAsCaptain, error: capSquadErr } = await (db.from("squads") as any)
        .select("captain_card_id")
        .eq("competition_id", "wc2026")
        .in("captain_card_id", captainCardIds)
      flagLedgerError("captain_read_squads", capSquadErr)
      const usedCaptainCardIds = new Set<string>(
        (squadsUsingThemAsCaptain ?? []).map((s: { captain_card_id: string }) => s.captain_card_id),
      )
      for (const cap of captainCards as Array<{ id: string; captained_count: number | null; captain_bonus_points: string | number | null }>) {
        if (!usedCaptainCardIds.has(cap.id)) continue
        const priorCount = cap.captained_count ?? 0
        const priorBonus = Number(cap.captain_bonus_points ?? 0)
        const bonusGained = points * 0.5
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error: capWriteErr } = await (db.from("player_cards") as any)
          .update({
            captained_count: priorCount + 1,
            captain_bonus_points: Math.round((priorBonus + bonusGained) * 100) / 100,
          })
          .eq("id", cap.id)
        flagLedgerError("captain_write", capWriteErr)
      }
    }
  }

  // matchId is reserved for future captain-history / per-match audit.
  void matchId
}

// Update ALL user scores based on their squad + match_scores.
// Scoped to the WC 2026 competition — S26/27 will iterate per competition
// and call this per scope instead of a single flat sweep.
async function updateAllUserScores() {
  if (!getDB()) return

  // Only squads in the WC 2026 competition score against WC match data.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: squads } = await (getDB()!.from("squads") as any)
    .select("*")
    .eq("competition_id", "wc2026")
  if (!squads || squads.length === 0) return

  for (const squad of squads) {
    await updateSingleUserScore(squad)
  }
}

async function updateSingleUserScore(squad: {
  user_id: string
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
}) {
  if (!getDB()) return

  // Read every possible starter slot column. The squad API nulls out any
  // slot not used by the chosen formation, so filtering Boolean correctly
  // yields exactly the 8 active starters regardless of formation.
  const starterCardIds = [
    squad.gk_card_id,
    squad.def1_card_id, squad.def2_card_id, squad.def3_card_id, squad.def4_card_id,
    squad.mid1_card_id, squad.mid2_card_id, squad.mid3_card_id, squad.mid4_card_id,
    squad.fwd1_card_id, squad.fwd2_card_id, squad.fwd3_card_id,
  ].filter(Boolean)

  if (starterCardIds.length === 0) return

  // Get player IDs from card IDs
  const { data: cards } = await getDB()!.from("player_cards")
    .select("id, player_id")
    .in("id", starterCardIds) as { data: { id: string; player_id: string }[] | null }

  if (!cards || cards.length === 0) {
    logger.warn("Scoring: No cards found for user", { userId: squad.user_id, hint: "Squad may reference invalid card IDs" })
    return
  }

  if (cards.length < starterCardIds.length) {
    logger.warn("Scoring: User has fewer valid cards than starter slots", { userId: squad.user_id, starters: starterCardIds.length, validCards: cards.length })
  }

  const playerIds = cards.map((c) => c.player_id)
  const captainCard = cards.find((c) => c.id === squad.captain_card_id)
  const captainPlayerId = captainCard?.player_id

  // Get all scores for these players
  interface MatchScore { player_id: string; matchday: number; total_points: number }
  const { data: scores } = await getDB()!.from("match_scores")
    .select("player_id, matchday, total_points")
    .in("player_id", playerIds) as { data: MatchScore[] | null }

  if (!scores) return

  let groupPoints = 0
  let knockoutPoints = 0

  for (const score of scores) {
    let pts = Number(score.total_points)
    if (score.player_id === captainPlayerId) {
      pts = applyCaptainMultiplier(pts, true)
    }
    const stage = classifyMatchday(score.matchday)
    if (stage === "group") groupPoints += pts
    else if (stage === "knockout") knockoutPoints += pts
    else logger.warn("Scoring: ignoring score with unknown matchday", { matchday: score.matchday, playerId: score.player_id })
  }

  const totalPoints = Math.round((groupPoints + knockoutPoints) * 10) / 10
  const weightedScore = calculateWeightedScore(groupPoints, knockoutPoints)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (getDB()!.from("users") as any)
    .update({
      total_points: totalPoints,
      group_stage_points: Math.round(groupPoints * 10) / 10,
      knockout_points: Math.round(knockoutPoints * 10) / 10,
      weighted_score: weightedScore,
      has_played_matchday: totalPoints > 0, // V2: unlock marketplace selling
      updated_at: new Date().toISOString(),
    })
    .eq("id", squad.user_id)
}

export { updateAllUserScores, updateSingleUserScore }
