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

export async function processNewMatches(useMock = false): Promise<{ matchesScored: number; playersScored: number }> {
  if (!getDB()) {
    return { matchesScored: 0, playersScored: 0 }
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
    return { matchesScored: 0, playersScored: 0 }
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

async function processLiveMatches(): Promise<{ matchesScored: number; playersScored: number }> {
  if (!getDB()) return { matchesScored: 0, playersScored: 0 }

  const matches = await getFinishedMatches()
  let matchesScored = 0
  let playersScored = 0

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
      await insertMatchScore(matchId, player.id, matchday, stats, points)
      playersScored++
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
      await insertMatchScore(matchId, player.id, matchday, stats, points)
      playersScored++
    }

    matchesScored++
  }

  if (matchesScored > 0) {
    await updateAllUserScores()
  }

  return { matchesScored, playersScored }
}

// ============================================
// MOCK: Process simulated tournament
// ============================================

async function processMockTournament(): Promise<{ matchesScored: number; playersScored: number }> {
  if (!getDB()) return { matchesScored: 0, playersScored: 0 }

  const matches = generateMockTournament()
  let matchesScored = 0
  let playersScored = 0

  for (const match of matches) {
    // Check if already scored
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: existing } = await (getDB()!.from("match_scores") as any)
      .select("id")
      .eq("match_id", match.id)
      .limit(1)

    if (existing && existing.length > 0) continue

    for (const playerStat of match.playerStats) {
      await insertMatchScore(
        match.id,
        playerStat.playerId,
        match.matchday,
        playerStat.stats,
        playerStat.points
      )
      playersScored++
    }
    matchesScored++
  }

  if (matchesScored > 0) {
    await updateAllUserScores()
  }

  return { matchesScored, playersScored }
}

// ============================================
// DB: Insert score + Update user totals
// ============================================

async function insertMatchScore(
  matchId: string,
  playerId: string,
  matchday: number,
  stats: { minutesPlayed: number; goals: number; assists: number; yellowCards: number; redCards: number; ownGoals: number; cleanSheet: boolean; saves: number; goalsConceded: number; penaltySaves: number; tacklesWon: number; interceptions: number; blocks: number; clearances: number; chancesCreated: number; keyPasses: number; throughBalls: number; dribblesCompleted: number; passCompletionPct: number; shotsOnTarget: number; bigChancesMissed: number; dribbledPast: number; errorsLeadingToGoal: number; manOfTheMatch: boolean },
  totalPoints: number
) {
  if (!getDB()) return

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (getDB()!.from("match_scores") as any).upsert({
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
  }, { onConflict: "player_id,match_id" })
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
