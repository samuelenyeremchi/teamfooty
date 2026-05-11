// Practice tournament engine — continuous WC '26 warmup matches that
// run from May until June 11 kickoff. Generates 24 matches per day in
// two 12-match slots 6 hours apart, with all 48 qualified nations
// playing each other exactly once across the full 47-round schedule
// (cyclic round-robin pairing).
//
// Outputs match-shaped data identical to mock-tournament.ts so the
// existing /api/cron/practice-tournament writer + scoring pipeline
// run unchanged — match_scores rows, per-player stats, total_points,
// then the recompute kicks competition_scores and dashboards update.
//
// Slot indexing (used by the cron as the "matchday" watermark since
// the practice tournament has no formal matchdays):
//   slot 0: startTime + 0 days, slot-A (12 matches)
//   slot 1: startTime + 0 days, slot-B (next 12 matches, 6h later)
//   slot 2: startTime + 1 day,  slot-A
//   slot 3: startTime + 1 day,  slot-B
//   ...
//   slot 93: startTime + 46 days, slot-B  (round-robin complete)

import { calculateMatchPoints, type RawMatchStats } from "./scoring"
import { ALL_PLAYERS } from "@/data/players"
import type { Position } from "@/types"

const TOTAL_TEAMS = 48
const MATCHES_PER_SLOT = 12
const SLOTS_PER_ROUND = 2
const TOTAL_ROUNDS = TOTAL_TEAMS - 1     // 47 — each team plays everyone else once
export const TOTAL_PRACTICE_SLOTS = TOTAL_ROUNDS * SLOTS_PER_ROUND  // 94
const SLOT_INTERVAL_MS = 6 * 60 * 60 * 1000   // 6h between same-day slots
const ROUND_INTERVAL_MS = 24 * 60 * 60 * 1000 // 24h between rounds

export interface PracticeMatch {
  id: string
  slot: number
  round: number
  homeTeam: string        // FIFA TLA (BRA, ARG, etc.)
  awayTeam: string
  homeGoals: number
  awayGoals: number
  playerStats: PracticePlayerStats[]
}

export interface PracticePlayerStats {
  playerId: string
  position: Position
  stats: RawMatchStats
  points: number
  opponentTla: string
}

/** Deterministic team-code order — same FIFA TLAs we use everywhere
 *  else. Pulled from ALL_PLAYERS' distinct nationalityCodes so the
 *  practice schedule stays in sync with whatever roster is loaded.
 *  Falls back to a stable hardcoded list if the seed is empty. */
function getTeamCodes(): string[] {
  const fromSeed = Array.from(new Set(ALL_PLAYERS.map((p) => p.nationalityCode))).sort()
  if (fromSeed.length === TOTAL_TEAMS) return fromSeed
  // Fallback: hardcoded TLAs of the 48 confirmed qualifiers, alphabetical.
  return [
    "ALG", "ARG", "AUS", "AUT", "BEL", "BIH", "BRA", "CAN", "CIV", "COD",
    "COL", "CPV", "CRO", "CUW", "CZE", "ECU", "EGY", "ENG", "ESP", "FRA",
    "GER", "GHA", "HAI", "IRN", "IRQ", "JOR", "JPN", "KOR", "KSA", "MAR",
    "MEX", "NED", "NOR", "NZL", "PAN", "PAR", "POR", "QAT", "RSA", "SCO",
    "SEN", "SUI", "SWE", "TUN", "TUR", "URU", "USA", "UZB",
  ]
}

/** Cyclic round-robin pairing. With 48 teams (even count), fix team
 *  0 and rotate the others. 47 rounds total, 24 pairings per round.
 *  Returns the 24 pairings for the given round (0-indexed). */
function pairingsForRound(teams: string[], round: number): Array<[string, string]> {
  const n = teams.length
  const half = n / 2
  // Build the rotated arrangement: position 0 stays fixed; positions
  // 1..n-1 rotate by `round`.
  const arrangement = [teams[0]]
  for (let i = 0; i < n - 1; i++) {
    const src = ((i + round) % (n - 1)) + 1
    arrangement.push(teams[src])
  }
  const pairs: Array<[string, string]> = []
  for (let i = 0; i < half; i++) {
    pairs.push([arrangement[i], arrangement[n - 1 - i]])
  }
  return pairs
}

/** Pairings for one 12-match slot. slotInRound is 0 (first half) or
 *  1 (second half) — we split the 24 pairings of a round across the
 *  two daily slots. */
function pairingsForSlot(slotIndex: number): Array<[string, string]> {
  const round = Math.floor(slotIndex / SLOTS_PER_ROUND)
  const slotInRound = slotIndex % SLOTS_PER_ROUND
  const teams = getTeamCodes()
  const allPairs = pairingsForRound(teams, round)
  const start = slotInRound * MATCHES_PER_SLOT
  return allPairs.slice(start, start + MATCHES_PER_SLOT)
}

/** Scheduled wall-clock timestamp for a slot index. Used by the cron
 *  to decide which slots have come due. startTime is the moment the
 *  practice run was initialised. */
export function scheduledTimeForSlot(startTime: number, slotIndex: number): number {
  const round = Math.floor(slotIndex / SLOTS_PER_ROUND)
  const slotInRound = slotIndex % SLOTS_PER_ROUND
  return startTime + round * ROUND_INTERVAL_MS + slotInRound * SLOT_INTERVAL_MS
}

function getTeamPlayers(teamCode: string): Array<{ id: string; position: Position }> {
  // nationalityCode is ISO alpha-2 in our seed; TLAs are FIFA
  // 3-letter codes. Need to map. Pull from ALL_PLAYERS where
  // nationalityCode = TLA. If our seed uses TLAs directly, this
  // also works.
  const matches = ALL_PLAYERS.filter((p) => p.nationalityCode === teamCode)
  return matches.map((p) => ({ id: p.id, position: p.position }))
}

function randomScore(): number {
  const r = Math.random()
  if (r < 0.18) return 0
  if (r < 0.50) return 1
  if (r < 0.78) return 2
  if (r < 0.92) return 3
  return Math.floor(Math.random() * 3) + 4
}

function generatePlayerStats(
  playerId: string,
  matchId: string,
  position: Position,
  teamGoals: number,
  teamConceded: number,
): RawMatchStats {
  const minutes = Math.random() > 0.75 ? Math.floor(Math.random() * 30) + 30 : 90
  if (minutes === 0) {
    return emptyStats(playerId, matchId, position)
  }
  const goalChance = position === "FWD" ? 0.3 : position === "MID" ? 0.15 : position === "DEF" ? 0.05 : 0.01
  const assistChance = position === "MID" ? 0.25 : position === "FWD" ? 0.15 : 0.05
  const cleanSheet = teamConceded === 0 && minutes >= 60
  let goals = 0
  for (let i = 0; i < teamGoals; i++) if (Math.random() < goalChance) goals++
  let assists = 0
  for (let i = 0; i < teamGoals; i++) if (Math.random() < assistChance) assists++

  // Distribute each scored goal across the four subtype buckets so
  // Cristiano's scorer (which ONLY reads these fields, not `goals`)
  // has something to consume. Distribution roughly mirrors real top-
  // flight data: ~75% in-box open play, ~12% outside-box, ~10% pens,
  // ~3% direct free-kicks.
  const goalSubtypes = splitGoals(goals)

  // Free-tier-only stats. Derive from headline columns so the paid-API
  // dependent scorers (Lukas / Ngolo's) still pick up signal in the
  // pre-WC practice window.
  const chancesCreated =
    position === "MID" ? Math.floor(Math.random() * 4)
    : position === "FWD" ? Math.floor(Math.random() * 2)
    : 0
  // ~25% of chances created are tagged "big" by Opta-style providers.
  const bigChancesCreated =
    chancesCreated > 0 ? Math.floor(chancesCreated * (0.15 + Math.random() * 0.25)) : 0
  const clearances = position === "DEF" ? Math.floor(Math.random() * 6) : 0
  // Goal-line clearances are rare event. Roughly 1 per 25 DEF matches.
  const goalLineClearances =
    position === "DEF" && clearances > 0 && Math.random() < 0.04 ? 1 : 0

  return {
    playerId, matchId, position,
    minutesPlayed: minutes,
    goals, assists,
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
    clearances,
    chancesCreated,
    keyPasses: position === "MID" ? Math.floor(Math.random() * 3) : 0,
    throughBalls: position === "MID" ? Math.floor(Math.random() * 2) : 0,
    dribblesCompleted: position === "FWD" ? Math.floor(Math.random() * 4) : position === "MID" ? Math.floor(Math.random() * 3) : 0,
    passCompletionPct: 70 + Math.floor(Math.random() * 25),
    shotsOnTarget: position === "FWD" ? Math.floor(Math.random() * 4) : position === "MID" ? Math.floor(Math.random() * 2) : 0,
    bigChancesMissed: position === "FWD" ? (Math.random() < 0.2 ? 1 : 0) : 0,
    dribbledPast: position === "DEF" ? Math.floor(Math.random() * 3) : 0,
    errorsLeadingToGoal: Math.random() < 0.03 ? 1 : 0,
    manOfTheMatch: false,
    goalsInBox: goalSubtypes.inBox,
    goalsOutsideBox: goalSubtypes.outBox,
    freekickGoals: goalSubtypes.fk,
    penaltyGoals: goalSubtypes.pen,
    bigChancesCreated,
    goalLineClearances,
  }
}

// Distribute N scored goals across in-box / outside-box / freekick /
// penalty buckets. Each goal is rolled independently against weights
// calibrated to real top-flight data:
//   in-box   ~75%  (open play, headers, tap-ins)
//   outside  ~12%
//   freekick ~ 3%  (direct only — knock-downs count as in-box)
//   penalty  ~10%
// Sum of returned values equals `total`.
function splitGoals(total: number): {
  inBox: number; outBox: number; fk: number; pen: number
} {
  let inBox = 0, outBox = 0, fk = 0, pen = 0
  for (let i = 0; i < total; i++) {
    const r = Math.random()
    if (r < 0.75) inBox++
    else if (r < 0.87) outBox++
    else if (r < 0.90) fk++
    else pen++
  }
  return { inBox, outBox, fk, pen }
}

function emptyStats(playerId: string, matchId: string, position: Position): RawMatchStats {
  return {
    playerId, matchId, position,
    minutesPlayed: 0,
    goals: 0, assists: 0, yellowCards: 0, redCards: 0, ownGoals: 0,
    cleanSheet: false, saves: 0, goalsConceded: 0, penaltySaves: 0,
    tacklesWon: 0, interceptions: 0, blocks: 0, clearances: 0,
    chancesCreated: 0, keyPasses: 0, throughBalls: 0, dribblesCompleted: 0,
    passCompletionPct: 0, shotsOnTarget: 0, bigChancesMissed: 0,
    dribbledPast: 0, errorsLeadingToGoal: 0, manOfTheMatch: false,
    goalsInBox: 0, goalsOutsideBox: 0, freekickGoals: 0, penaltyGoals: 0,
    bigChancesCreated: 0, goalLineClearances: 0,
  }
}

/** Generate one practice match between two teams. Picks the actual
 *  player roster for each team from ALL_PLAYERS (so practice scores
 *  flow back to user-owned cards) and synthesises per-player stats. */
function generatePracticeMatch(home: string, away: string, slot: number, round: number): PracticeMatch {
  const homeGoals = randomScore()
  const awayGoals = randomScore()
  const matchId = `practice-s${slot}-${home}-${away}`
  const homePlayers = getTeamPlayers(home)
  const awayPlayers = getTeamPlayers(away)
  const playerStats: PracticePlayerStats[] = []
  for (const p of homePlayers) {
    const stats = generatePlayerStats(p.id, matchId, p.position, homeGoals, awayGoals)
    playerStats.push({ playerId: p.id, position: p.position, stats, points: calculateMatchPoints(stats), opponentTla: away })
  }
  for (const p of awayPlayers) {
    const stats = generatePlayerStats(p.id, matchId, p.position, awayGoals, homeGoals)
    playerStats.push({ playerId: p.id, position: p.position, stats, points: calculateMatchPoints(stats), opponentTla: home })
  }
  // Assign MOTM to the highest-points outfield player in the match.
  if (playerStats.length > 0) {
    let topIdx = 0
    let topPts = -Infinity
    for (let i = 0; i < playerStats.length; i++) {
      if (playerStats[i].points > topPts) { topPts = playerStats[i].points; topIdx = i }
    }
    playerStats[topIdx].stats.manOfTheMatch = true
    playerStats[topIdx].points = calculateMatchPoints(playerStats[topIdx].stats)
  }
  return { id: matchId, slot, round, homeTeam: home, awayTeam: away, homeGoals, awayGoals, playerStats }
}

/** Generate the 12 matches for a given slot. Stable pairings (cyclic
 *  round-robin) but random per-match scores + per-player stats — so
 *  each cron tick produces different content even if the slot index
 *  is the same. (Idempotency at the cron level is enforced via the
 *  `last_advanced_matchday` watermark, so this is only called once
 *  per slot in practice.) */
export function generatePracticeSlot(slotIndex: number): PracticeMatch[] {
  if (slotIndex < 0 || slotIndex >= TOTAL_PRACTICE_SLOTS) return []
  const round = Math.floor(slotIndex / SLOTS_PER_ROUND)
  const pairs = pairingsForSlot(slotIndex)
  return pairs.map(([home, away]) => generatePracticeMatch(home, away, slotIndex, round))
}
