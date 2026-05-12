// Mock Tournament Engine
// Simulates a mini World Cup tournament for end-to-end testing
// Generates fake match results, calculates scores, updates leaderboard

import { calculateMatchPoints, RawMatchStats } from "./scoring"
import { ALL_PLAYERS } from "@/data/players"
import { Position } from "@/types"

// 8-team mini tournament: 2 groups of 4, then knockout
const MOCK_GROUP_A = ["FR", "BR", "AR", "GB"]
const MOCK_GROUP_B = ["DE", "ES", "PT", "NL"]

interface MockMatch {
  id: string
  homeTeam: string
  awayTeam: string
  homeGoals: number
  awayGoals: number
  round: string
  matchday: number
  playerStats: MockPlayerMatchStats[]
}

interface MockPlayerMatchStats {
  playerId: string
  position: Position
  stats: RawMatchStats
  points: number
  /** Opposing nation TLA for this player in this match. Used for the
   *  card-as-ledger best_round_opponent stamp + the Match Log slide. */
  opponentTla: string
}

// Generate random match stats for a player based on position and match result
function generatePlayerStats(
  playerId: string,
  matchId: string,
  position: Position,
  teamGoals: number,
  teamConceded: number,
  isStarter: boolean
): RawMatchStats {
  const minutes = isStarter ? 90 : Math.random() > 0.7 ? Math.floor(Math.random() * 30) + 1 : 0
  if (minutes === 0) {
    return emptyStats(playerId, matchId, position)
  }

  const goalChance = position === "FWD" ? 0.3 : position === "MID" ? 0.15 : position === "DEF" ? 0.05 : 0.01
  const assistChance = position === "MID" ? 0.25 : position === "FWD" ? 0.15 : 0.05
  const cleanSheet = teamConceded === 0 && minutes >= 60

  let goals = 0
  for (let i = 0; i < teamGoals; i++) {
    if (Math.random() < goalChance) goals++
  }

  let assists = 0
  for (let i = 0; i < teamGoals; i++) {
    if (Math.random() < assistChance) assists++
  }

  return {
    playerId,
    matchId,
    position,
    minutesPlayed: minutes,
    goals,
    assists,
    yellowCards: Math.random() < 0.15 ? 1 : 0,
    redCards: Math.random() < 0.02 ? 1 : 0,
    ownGoals: Math.random() < 0.02 ? 1 : 0,
    cleanSheet,
    saves: position === "GK" ? Math.floor(Math.random() * 6) + 1 : 0,
    goalsConceded: position === "GK" ? teamConceded : 0,
    penaltySaves: position === "GK" && Math.random() < 0.1 ? 1 : 0,
    tacklesWon: position === "DEF" ? Math.floor(Math.random() * 5) : position === "MID" ? Math.floor(Math.random() * 3) : 0,
    interceptions: position === "DEF" ? Math.floor(Math.random() * 4) : position === "MID" ? Math.floor(Math.random() * 2) : 0,
    blocks: position === "DEF" ? Math.floor(Math.random() * 3) : 0,
    clearances: position === "DEF" ? Math.floor(Math.random() * 6) : 0,
    chancesCreated: position === "MID" ? Math.floor(Math.random() * 4) : position === "FWD" ? Math.floor(Math.random() * 2) : 0,
    keyPasses: position === "MID" ? Math.floor(Math.random() * 3) : 0,
    throughBalls: position === "MID" && Math.random() < 0.3 ? 1 : 0,
    dribblesCompleted: position === "FWD" ? Math.floor(Math.random() * 3) : position === "MID" ? Math.floor(Math.random() * 2) : 0,
    passCompletionPct: 70 + Math.floor(Math.random() * 25),
    shotsOnTarget: position === "FWD" ? Math.floor(Math.random() * 3) : position === "MID" ? Math.floor(Math.random() * 2) : 0,
    bigChancesMissed: position === "FWD" && Math.random() < 0.2 ? 1 : 0,
    dribbledPast: (position === "DEF" || position === "MID") && Math.random() < 0.3 ? 1 : 0,
    errorsLeadingToGoal: Math.random() < 0.03 ? 1 : 0,
    manOfTheMatch: Math.random() < 0.05,
    // Paid-API fields default to 0 in mock data. Cristiano's
    // penaltyGoals breakdown lights up once real data wires in; the
    // remaining fields (goalsInBox/etc, bigChancesCreated,
    // goalLineClearances) are defensive only — the active scorers
    // (Vicente's / Cristiano's / Lionel's / Sergio's / Ngolo's /
    // Thibaut's) don't consume them.
    goalsInBox: 0,
    goalsOutsideBox: 0,
    freekickGoals: 0,
    penaltyGoals: 0,
    bigChancesCreated: 0,
    goalLineClearances: 0,
  }
}

function emptyStats(playerId: string, matchId: string, position: Position): RawMatchStats {
  return {
    playerId, matchId, position,
    minutesPlayed: 0, goals: 0, assists: 0, yellowCards: 0, redCards: 0,
    ownGoals: 0, cleanSheet: false, saves: 0, goalsConceded: 0,
    penaltySaves: 0, tacklesWon: 0, interceptions: 0, blocks: 0,
    clearances: 0, chancesCreated: 0, keyPasses: 0, throughBalls: 0,
    dribblesCompleted: 0, passCompletionPct: 0, shotsOnTarget: 0,
    bigChancesMissed: 0, dribbledPast: 0, errorsLeadingToGoal: 0,
    manOfTheMatch: false,
    goalsInBox: 0, goalsOutsideBox: 0, freekickGoals: 0, penaltyGoals: 0,
    bigChancesCreated: 0, goalLineClearances: 0,
  }
}

function generateMatchScore(): [number, number] {
  const scores = [0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 3, 3, 4]
  return [
    scores[Math.floor(Math.random() * scores.length)],
    scores[Math.floor(Math.random() * scores.length)],
  ]
}

function getTeamPlayers(teamCode: string) {
  return ALL_PLAYERS.filter((p) => p.nationalityCode === teamCode).slice(0, 11)
}

// Generate a full match with player stats
function generateMatch(
  homeTeam: string,
  awayTeam: string,
  round: string,
  matchday: number
): MockMatch {
  const [homeGoals, awayGoals] = generateMatchScore()
  const matchId = `mock-${homeTeam}-${awayTeam}-md${matchday}`

  const homePlayers = getTeamPlayers(homeTeam)
  const awayPlayers = getTeamPlayers(awayTeam)

  const playerStats: MockPlayerMatchStats[] = []

  for (const player of homePlayers) {
    const stats = generatePlayerStats(player.id, matchId, player.position, homeGoals, awayGoals, true)
    const points = calculateMatchPoints(stats)
    playerStats.push({ playerId: player.id, position: player.position, stats, points, opponentTla: awayTeam })
  }

  for (const player of awayPlayers) {
    const stats = generatePlayerStats(player.id, matchId, player.position, awayGoals, homeGoals, true)
    const points = calculateMatchPoints(stats)
    playerStats.push({ playerId: player.id, position: player.position, stats, points, opponentTla: homeTeam })
  }

  return { id: matchId, homeTeam, awayTeam, homeGoals, awayGoals, round, matchday, playerStats }
}

// Generate full mock tournament
export function generateMockTournament(): MockMatch[] {
  const matches: MockMatch[] = []

  // Group A: 3 matchdays, each team plays each other once
  matches.push(generateMatch(MOCK_GROUP_A[0], MOCK_GROUP_A[1], "Group A - 1", 1))
  matches.push(generateMatch(MOCK_GROUP_A[2], MOCK_GROUP_A[3], "Group A - 1", 1))
  matches.push(generateMatch(MOCK_GROUP_A[0], MOCK_GROUP_A[2], "Group A - 2", 2))
  matches.push(generateMatch(MOCK_GROUP_A[1], MOCK_GROUP_A[3], "Group A - 2", 2))
  matches.push(generateMatch(MOCK_GROUP_A[0], MOCK_GROUP_A[3], "Group A - 3", 3))
  matches.push(generateMatch(MOCK_GROUP_A[1], MOCK_GROUP_A[2], "Group A - 3", 3))

  // Group B
  matches.push(generateMatch(MOCK_GROUP_B[0], MOCK_GROUP_B[1], "Group B - 1", 1))
  matches.push(generateMatch(MOCK_GROUP_B[2], MOCK_GROUP_B[3], "Group B - 1", 1))
  matches.push(generateMatch(MOCK_GROUP_B[0], MOCK_GROUP_B[2], "Group B - 2", 2))
  matches.push(generateMatch(MOCK_GROUP_B[1], MOCK_GROUP_B[3], "Group B - 2", 2))
  matches.push(generateMatch(MOCK_GROUP_B[0], MOCK_GROUP_B[3], "Group B - 3", 3))
  matches.push(generateMatch(MOCK_GROUP_B[1], MOCK_GROUP_B[2], "Group B - 3", 3))

  // Semi-finals (simplified: 1st Group A vs 2nd Group B, etc.)
  matches.push(generateMatch(MOCK_GROUP_A[0], MOCK_GROUP_B[1], "Semi-final", 4))
  matches.push(generateMatch(MOCK_GROUP_B[0], MOCK_GROUP_A[1], "Semi-final", 4))

  // Final
  matches.push(generateMatch(MOCK_GROUP_A[0], MOCK_GROUP_B[0], "Final", 5))

  return matches
}

// Calculate total points for a user's squad across all matches
export function calculateUserTournamentPoints(
  squadPlayerIds: string[],
  captainPlayerId: string | null,
  matches: MockMatch[]
): { groupPoints: number; knockoutPoints: number; totalPoints: number; weightedScore: number } {
  let groupPoints = 0
  let knockoutPoints = 0

  for (const match of matches) {
    for (const stat of match.playerStats) {
      if (!squadPlayerIds.includes(stat.playerId)) continue

      let pts = stat.points
      if (stat.playerId === captainPlayerId) {
        pts = pts * 1.5
      }

      if (match.matchday <= 3) {
        groupPoints += pts
      } else {
        knockoutPoints += pts
      }
    }
  }

  const totalPoints = Math.round((groupPoints + knockoutPoints) * 10) / 10
  const weightedScore = Math.round((groupPoints * 0.35 + knockoutPoints * 0.65) * 10) / 10

  return { groupPoints: Math.round(groupPoints * 10) / 10, knockoutPoints: Math.round(knockoutPoints * 10) / 10, totalPoints, weightedScore }
}

export { type MockMatch }
