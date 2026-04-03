// API-Football integration for real match data
// Docs: https://www.api-football.com/documentation-v3
// Endpoint: https://v3.football.api-sports.io

import { RawMatchStats } from "./scoring"
import { Position } from "@/types"

const API_BASE = "https://v3.football.api-sports.io"
const API_KEY = process.env.API_FOOTBALL_KEY || ""

// World Cup 2026 league ID (TBD — will be assigned by API-Football)
// Use 2022 WC ID (1) for testing against historical data
const WORLD_CUP_LEAGUE_ID = 1
const WORLD_CUP_SEASON = 2026

function headers() {
  return {
    "x-apisports-key": API_KEY,
    "Content-Type": "application/json",
  }
}

// ============================================
// TYPES
// ============================================

interface APIFixture {
  fixture: {
    id: number
    date: string
    status: { short: string; long: string; elapsed: number | null }
  }
  league: { id: number; season: number; round: string }
  teams: {
    home: { id: number; name: string }
    away: { id: number; name: string }
  }
  goals: { home: number | null; away: number | null }
}

interface APIPlayerStats {
  player: { id: number; name: string }
  statistics: Array<{
    games: {
      minutes: number | null
      position: string
      rating: string | null
      captain: boolean
    }
    shots: { total: number | null; on: number | null }
    goals: { total: number | null; conceded: number | null; assists: number | null; saves: number | null }
    passes: { total: number | null; key: number | null; accuracy: string | null }
    tackles: { total: number | null; blocks: number | null; interceptions: number | null }
    duels: { total: number | null; won: number | null }
    dribbles: { attempts: number | null; success: number | null; past: number | null }
    fouls: { drawn: number | null; committed: number | null }
    cards: { yellow: number; red: number }
    penalty: { won: number | null; saved: number | null; missed: number | null }
  }>
}

// ============================================
// API CALLS
// ============================================

// Get all fixtures (matches) for the World Cup
export async function getWorldCupFixtures(): Promise<APIFixture[]> {
  if (!API_KEY) return []

  try {
    const res = await fetch(
      `${API_BASE}/fixtures?league=${WORLD_CUP_LEAGUE_ID}&season=${WORLD_CUP_SEASON}`,
      { headers: headers() }
    )
    const data = await res.json()
    return data.response || []
  } catch (err) {
    console.error("API-Football fixtures error:", err)
    return []
  }
}

// Get fixtures for a specific matchday/round
export async function getFixturesByRound(round: string): Promise<APIFixture[]> {
  if (!API_KEY) return []

  try {
    const res = await fetch(
      `${API_BASE}/fixtures?league=${WORLD_CUP_LEAGUE_ID}&season=${WORLD_CUP_SEASON}&round=${encodeURIComponent(round)}`,
      { headers: headers() }
    )
    const data = await res.json()
    return data.response || []
  } catch {
    return []
  }
}

// Get completed fixtures (for scoring)
export async function getCompletedFixtures(): Promise<APIFixture[]> {
  const fixtures = await getWorldCupFixtures()
  return fixtures.filter((f) => f.fixture.status.short === "FT") // Full Time
}

// Get player statistics for a specific fixture
export async function getFixturePlayerStats(fixtureId: number): Promise<APIPlayerStats[]> {
  if (!API_KEY) return []

  try {
    const res = await fetch(
      `${API_BASE}/fixtures/players?fixture=${fixtureId}`,
      { headers: headers() }
    )
    const data = await res.json()

    // Flatten team arrays into single player list
    const players: APIPlayerStats[] = []
    for (const team of data.response || []) {
      players.push(...(team.players || []))
    }
    return players
  } catch {
    return []
  }
}

// ============================================
// TRANSFORM: API data → our scoring format
// ============================================

function mapPosition(apiPosition: string): Position {
  switch (apiPosition) {
    case "G": return "GK"
    case "D": return "DEF"
    case "M": return "MID"
    case "F": return "FWD"
    default: return "MID"
  }
}

export function transformPlayerStats(
  apiPlayer: APIPlayerStats,
  matchId: string,
  homeGoals: number,
  awayGoals: number,
  isHomeTeam: boolean
): RawMatchStats {
  const s = apiPlayer.statistics[0]
  if (!s) {
    return emptyStats(apiPlayer.player.id.toString(), matchId)
  }

  const position = mapPosition(s.games.position)
  const minutesPlayed = s.games.minutes || 0
  const goalsConc = s.goals.conceded || 0
  const teamGoalsConceded = isHomeTeam ? (awayGoals || 0) : (homeGoals || 0)
  const cleanSheet = position === "GK" || position === "DEF"
    ? teamGoalsConceded === 0 && minutesPlayed >= 60
    : false

  // Parse pass accuracy "85%" → 85
  const passAcc = s.passes.accuracy ? parseFloat(s.passes.accuracy.replace("%", "")) : 0

  return {
    playerId: apiPlayer.player.id.toString(),
    matchId,
    position,
    minutesPlayed,
    goals: s.goals.total || 0,
    assists: s.goals.assists || 0,
    yellowCards: s.cards.yellow || 0,
    redCards: s.cards.red || 0,
    ownGoals: 0, // API doesn't separate own goals clearly — would need additional logic
    cleanSheet,
    saves: s.goals.saves || 0,
    goalsConceded: position === "GK" ? goalsConc : 0,
    penaltySaves: s.penalty.saved || 0,
    tacklesWon: s.tackles.total || 0,
    interceptions: s.tackles.interceptions || 0,
    blocks: s.tackles.blocks || 0,
    clearances: 0, // Not directly available in API-Football
    chancesCreated: s.passes.key || 0,
    keyPasses: s.passes.key || 0,
    throughBalls: 0, // Not directly available
    dribblesCompleted: s.dribbles.success || 0,
    passCompletionPct: passAcc,
    shotsOnTarget: s.shots.on || 0,
    bigChancesMissed: 0, // Not directly available
    dribbledPast: s.dribbles.past || 0,
    errorsLeadingToGoal: 0, // Not directly available
    manOfTheMatch: false, // Would need separate MOTM endpoint or check rating
  }
}

function emptyStats(playerId: string, matchId: string): RawMatchStats {
  return {
    playerId, matchId, position: "MID",
    minutesPlayed: 0, goals: 0, assists: 0, yellowCards: 0, redCards: 0,
    ownGoals: 0, cleanSheet: false, saves: 0, goalsConceded: 0,
    penaltySaves: 0, tacklesWon: 0, interceptions: 0, blocks: 0,
    clearances: 0, chancesCreated: 0, keyPasses: 0, throughBalls: 0,
    dribblesCompleted: 0, passCompletionPct: 0, shotsOnTarget: 0,
    bigChancesMissed: 0, dribbledPast: 0, errorsLeadingToGoal: 0,
    manOfTheMatch: false,
  }
}

// ============================================
// MAIN: Process a completed fixture
// ============================================

export async function processFixtureScoring(fixtureId: number): Promise<RawMatchStats[]> {
  const playerStats = await getFixturePlayerStats(fixtureId)
  if (playerStats.length === 0) return []

  const matchId = fixtureId.toString()

  // We need fixture details for clean sheet calculation
  // For now, pass 0s — caller should provide actual scores
  return playerStats.map((p) =>
    transformPlayerStats(p, matchId, 0, 0, true)
  )
}

// Check if API is configured
export function isAPIFootballConfigured(): boolean {
  return API_KEY !== ""
}
