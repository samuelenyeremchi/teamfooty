// Scoring Pipeline
// Orchestrates: API-Football → Scoring Engine → Supabase
// This runs server-side (API route or cron job) after each match

import { calculateMatchPoints, applyCapitalMultiplier, calculateWeightedScore } from "./scoring"
import { getCompletedFixtures, getFixturePlayerStats, transformPlayerStats } from "./api-football"
import { supabase, isDemoMode } from "./supabase"

interface ScoredMatch {
  playerId: string
  matchId: string
  matchday: number
  totalPoints: number
  stats: Record<string, number | boolean>
}

// Process all unscored completed matches
export async function processNewMatches(): Promise<ScoredMatch[]> {
  if (isDemoMode() || !supabase) {
    console.log("Scoring pipeline: running in demo mode, skipping")
    return []
  }

  const fixtures = await getCompletedFixtures()
  const allScored: ScoredMatch[] = []

  for (const fixture of fixtures) {
    const matchId = fixture.fixture.id.toString()

    // Check if already scored
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: existing } = await (supabase.from("match_scores") as any)
      .select("id")
      .eq("match_id", matchId)
      .limit(1)

    if (existing && existing.length > 0) continue // Already processed

    // Determine matchday from round string
    const matchday = parseMatchday(fixture.league.round)

    // Get player stats
    const playerStats = await getFixturePlayerStats(fixture.fixture.id)

    for (const apiPlayer of playerStats) {
      const isHomeTeam = true // Simplified — in production, match player to team
      const rawStats = transformPlayerStats(
        apiPlayer,
        matchId,
        fixture.goals.home || 0,
        fixture.goals.away || 0,
        isHomeTeam
      )

      const points = calculateMatchPoints(rawStats)

      // Insert into Supabase
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase.from("match_scores") as any).insert({
        player_id: rawStats.playerId,
        match_id: matchId,
        matchday,
        minutes_played: rawStats.minutesPlayed,
        goals: rawStats.goals,
        assists: rawStats.assists,
        yellow_cards: rawStats.yellowCards,
        red_cards: rawStats.redCards,
        own_goals: rawStats.ownGoals,
        clean_sheet: rawStats.cleanSheet,
        saves: rawStats.saves,
        goals_conceded: rawStats.goalsConceded,
        penalty_saves: rawStats.penaltySaves,
        tackles_won: rawStats.tacklesWon,
        interceptions: rawStats.interceptions,
        blocks: rawStats.blocks,
        clearances: rawStats.clearances,
        chances_created: rawStats.chancesCreated,
        key_passes: rawStats.keyPasses,
        through_balls: rawStats.throughBalls,
        dribbles_completed: rawStats.dribblesCompleted,
        pass_completion_pct: rawStats.passCompletionPct,
        shots_on_target: rawStats.shotsOnTarget,
        big_chances_missed: rawStats.bigChancesMissed,
        dribbled_past: rawStats.dribbledPast,
        errors_leading_to_goal: rawStats.errorsLeadingToGoal,
        man_of_the_match: rawStats.manOfTheMatch,
        total_points: points,
      })

      allScored.push({
        playerId: rawStats.playerId,
        matchId,
        matchday,
        totalPoints: points,
        stats: rawStats as unknown as Record<string, number | boolean>,
      })
    }
  }

  // After scoring all matches, update user totals
  if (allScored.length > 0) {
    await updateUserScores()
  }

  return allScored
}

// Update all user scores based on their squad + match scores
async function updateUserScores() {
  if (!supabase) return

  // Get all squads with their card assignments
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: squads } = await (supabase.from("squads") as any)
    .select("*")

  if (!squads) return

  for (const squad of squads) {
    // Get all starter card IDs
    const starterCardIds = [
      squad.gk_card_id, squad.def1_card_id, squad.def2_card_id, squad.def3_card_id,
      squad.mid1_card_id, squad.mid2_card_id, squad.mid3_card_id, squad.fwd1_card_id,
    ].filter(Boolean)

    if (starterCardIds.length === 0) continue

    // Get player IDs from cards
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: cards } = await (supabase.from("player_cards") as any)
      .select("id, player_id")
      .in("id", starterCardIds)

    if (!cards) continue

    const playerIds = cards.map((c: { player_id: string }) => c.player_id)
    const captainCardId = squad.captain_card_id
    const captainCard = cards.find((c: { id: string }) => c.id === captainCardId)
    const captainPlayerId = captainCard?.player_id

    // Sum points from match_scores for these players
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: scores } = await (supabase.from("match_scores") as any)
      .select("player_id, matchday, total_points")
      .in("player_id", playerIds)

    if (!scores) continue

    let groupPoints = 0
    let knockoutPoints = 0

    for (const score of scores) {
      let pts = score.total_points
      if (score.player_id === captainPlayerId) {
        pts = applyCapitalMultiplier(pts, true)
      }
      // Group stage = matchdays 1-3, knockout = matchdays 4+
      if (score.matchday <= 3) {
        groupPoints += pts
      } else {
        knockoutPoints += pts
      }
    }

    const totalPoints = groupPoints + knockoutPoints
    const weightedScore = calculateWeightedScore(groupPoints, knockoutPoints)

    // Update user record
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabase.from("users") as any)
      .update({
        total_points: totalPoints,
        group_stage_points: groupPoints,
        knockout_points: knockoutPoints,
        weighted_score: weightedScore,
        updated_at: new Date().toISOString(),
      })
      .eq("id", squad.user_id)
  }
}

// Parse round string like "Group A - 1" → matchday 1, "Round of 32" → matchday 4
function parseMatchday(round: string): number {
  if (round.includes("Group")) {
    const match = round.match(/(\d+)$/)
    return match ? parseInt(match[1]) : 1
  }
  if (round.includes("32")) return 4
  if (round.includes("16")) return 5
  if (round.includes("Quarter")) return 6
  if (round.includes("Semi")) return 7
  if (round.includes("3rd") || round.includes("Third")) return 8
  if (round.includes("Final")) return 8
  return 1
}

export { updateUserScores }
