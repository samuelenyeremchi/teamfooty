// football-data.org API integration
// Free tier: 10 requests/min, covers World Cup
// Docs: https://www.football-data.org/documentation/api

import { RawMatchStats } from "./scoring"
import { Position } from "@/types"
import { logger } from "./logger"

const API_BASE = "https://api.football-data.org/v4"
const API_KEY = process.env.FOOTBALL_DATA_API_KEY || ""

// World Cup 2026 competition code (use WC for World Cup)
const COMPETITION = "WC"

function headers(): Record<string, string> {
  return { "X-Auth-Token": API_KEY }
}

// Types matching football-data.org response format
interface FDMatch {
  id: number
  utcDate: string
  status: "FINISHED" | "IN_PLAY" | "PAUSED" | "SCHEDULED" | "TIMED"
  matchday: number
  stage: string // GROUP_STAGE, LAST_16, QUARTER_FINALS, SEMI_FINALS, FINAL, etc.
  homeTeam: { id: number; name: string; shortName: string; tla: string }
  awayTeam: { id: number; name: string; shortName: string; tla: string }
  score: {
    fullTime: { home: number | null; away: number | null }
  }
}

interface FDPlayer {
  id: number
  name: string
  position: string // "Goalkeeper" | "Defence" | "Midfield" | "Offence"
  nationality: string
}

// ============================================
// API CALLS
// ============================================

export async function getMatches(status?: "FINISHED" | "SCHEDULED"): Promise<FDMatch[]> {
  if (!API_KEY) return []
  try {
    const url = status
      ? `${API_BASE}/competitions/${COMPETITION}/matches?status=${status}`
      : `${API_BASE}/competitions/${COMPETITION}/matches`
    const res = await fetch(url, { headers: headers(), next: { revalidate: 300 } })
    if (!res.ok) { logger.error("football-data.org error", { status: res.status }); return [] }
    const data = await res.json()
    return data.matches || []
  } catch (err) {
    logger.error("football-data.org fetch error", { error: err instanceof Error ? err.message : String(err) })
    return []
  }
}

export async function getFinishedMatches(): Promise<FDMatch[]> {
  return getMatches("FINISHED")
}

export async function getMatchById(matchId: number): Promise<FDMatch | null> {
  if (!API_KEY) return null
  try {
    const res = await fetch(`${API_BASE}/matches/${matchId}`, { headers: headers() })
    if (!res.ok) return null
    return await res.json()
  } catch { return null }
}

// ============================================
// Match events: real goals + assists + cards
// ============================================
//
// /matches/{id} returns goals[] and bookings[] with player names attached.
// We use these to drive REAL goal/assist/card counts per player into the
// scoring pipeline (instead of zeros, which was the previous behavior).

export interface FDPlayerRef {
  id: number
  name: string
}

export interface FDGoalEvent {
  minute: number
  type: "REGULAR" | "OWN" | "PENALTY"
  team: { id: number; name: string; tla?: string }
  scorer: FDPlayerRef
  assist: FDPlayerRef | null
}

export interface FDBookingEvent {
  minute: number
  team: { id: number; name: string; tla?: string }
  player: FDPlayerRef
  card: "YELLOW" | "RED" | "YELLOW_RED"
}

export interface FDMatchDetail {
  id: number
  status: string
  homeTeam: { id: number; tla?: string; name?: string }
  awayTeam: { id: number; tla?: string; name?: string }
  goals?: FDGoalEvent[]
  bookings?: FDBookingEvent[]
}

export async function getMatchEvents(matchId: number): Promise<{
  goals: FDGoalEvent[]
  bookings: FDBookingEvent[]
} | null> {
  if (!API_KEY) return null
  try {
    const res = await fetch(`${API_BASE}/matches/${matchId}`, {
      headers: headers(),
      next: { revalidate: 300 },
    })
    if (!res.ok) {
      logger.warn("getMatchEvents non-OK", { matchId, status: res.status })
      return null
    }
    const data = (await res.json()) as FDMatchDetail
    return {
      goals: data.goals ?? [],
      bookings: data.bookings ?? [],
    }
  } catch (err) {
    logger.warn("getMatchEvents fetch error", { matchId, error: err instanceof Error ? err.message : String(err) })
    return null
  }
}

// Normalize a player name for fuzzy comparison. football-data tends to
// return diacritics + full names ("Vinícius Júnior"); our seed often uses
// short names ("Vinícius Jr"). Match by lowercased, diacritic-stripped,
// punctuation-stripped, whitespace-collapsed string.
export function normalizePlayerName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")  // strip diacritics
    .toLowerCase()
    .replace(/[.\-']/g, "")
    .replace(/\b(jr|junior|sr|senior|iii?|iv)\b/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

// Tally per-player goals / assists / cards from a match's events. Players
// are matched by normalized name within the team — the caller filters to
// the relevant team's players first.
export interface PlayerEventTally {
  goals: number
  assists: number
  ownGoals: number
  yellowCards: number
  redCards: number  // direct reds AND second yellows
}

export function tallyPlayerEvents(
  playerName: string,
  events: { goals: FDGoalEvent[]; bookings: FDBookingEvent[] },
): PlayerEventTally {
  const target = normalizePlayerName(playerName)
  const tally: PlayerEventTally = {
    goals: 0,
    assists: 0,
    ownGoals: 0,
    yellowCards: 0,
    redCards: 0,
  }
  for (const g of events.goals) {
    const scorer = normalizePlayerName(g.scorer.name)
    if (scorer === target) {
      if (g.type === "OWN") tally.ownGoals++
      else tally.goals++
    }
    if (g.assist && normalizePlayerName(g.assist.name) === target) {
      tally.assists++
    }
  }
  for (const b of events.bookings) {
    if (normalizePlayerName(b.player.name) !== target) continue
    if (b.card === "YELLOW") tally.yellowCards++
    else if (b.card === "RED" || b.card === "YELLOW_RED") tally.redCards++
  }
  return tally
}

// Get standings (group tables)
export async function getStandings(): Promise<unknown[]> {
  if (!API_KEY) return []
  try {
    const res = await fetch(`${API_BASE}/competitions/${COMPETITION}/standings`, { headers: headers() })
    if (!res.ok) return []
    const data = await res.json()
    return data.standings || []
  } catch { return [] }
}

// Get scorers (top goal scorers)
export async function getScorers(limit = 20): Promise<unknown[]> {
  if (!API_KEY) return []
  try {
    const res = await fetch(`${API_BASE}/competitions/${COMPETITION}/scorers?limit=${limit}`, { headers: headers() })
    if (!res.ok) return []
    const data = await res.json()
    return data.scorers || []
  } catch { return [] }
}

// ============================================
// TRANSFORM: football-data.org → our scoring format
// ============================================

function mapPosition(fdPosition: string): Position {
  switch (fdPosition) {
    case "Goalkeeper": return "GK"
    case "Defence": case "Centre-Back": case "Left-Back": case "Right-Back": return "DEF"
    case "Midfield": case "Central Midfield": case "Attacking Midfield": case "Defensive Midfield": return "MID"
    case "Offence": case "Centre-Forward": case "Left Winger": case "Right Winger": return "FWD"
    default: return "MID"
  }
}

// football-data.org free tier doesn't give per-player detailed stats
// (tackles, saves, dribbles, etc.) — only goals, assists, cards
// So we generate reasonable estimates for the detailed stats based on
// the match result and position. The core scoring (goals, assists, cards)
// is accurate from the API.
export function buildMatchStatsFromBasicData(
  playerId: string,
  matchId: string,
  position: Position,
  minutesPlayed: number,
  goals: number,
  assists: number,
  yellowCards: number,
  redCards: number,
  teamConceded: number,
): RawMatchStats {
  const cleanSheet = teamConceded === 0 && minutesPlayed >= 60

  // Estimate detailed stats based on position (not available in free tier)
  const isStarter = minutesPlayed >= 60

  return {
    playerId,
    matchId,
    position,
    minutesPlayed,
    goals,
    assists,
    yellowCards,
    redCards,
    ownGoals: 0,
    cleanSheet,
    saves: position === "GK" ? (isStarter ? Math.floor(Math.random() * 5) + 1 : 0) : 0,
    goalsConceded: position === "GK" ? teamConceded : 0,
    penaltySaves: 0,
    tacklesWon: position === "DEF" ? (isStarter ? Math.floor(Math.random() * 4) + 1 : 0) :
                position === "MID" ? (isStarter ? Math.floor(Math.random() * 2) : 0) : 0,
    interceptions: position === "DEF" ? (isStarter ? Math.floor(Math.random() * 3) : 0) : 0,
    blocks: position === "DEF" ? (isStarter ? Math.floor(Math.random() * 2) : 0) : 0,
    clearances: position === "DEF" ? (isStarter ? Math.floor(Math.random() * 4) : 0) : 0,
    chancesCreated: position === "MID" ? (isStarter ? Math.floor(Math.random() * 3) : 0) :
                    position === "FWD" ? (isStarter ? Math.floor(Math.random() * 2) : 0) : 0,
    keyPasses: position === "MID" ? (isStarter ? Math.floor(Math.random() * 2) : 0) : 0,
    throughBalls: 0,
    dribblesCompleted: (position === "FWD" || position === "MID") ? (isStarter ? Math.floor(Math.random() * 2) : 0) : 0,
    passCompletionPct: isStarter ? 75 + Math.floor(Math.random() * 15) : 0,
    shotsOnTarget: position === "FWD" ? (isStarter ? Math.floor(Math.random() * 2) + goals : 0) : 0,
    bigChancesMissed: 0,
    dribbledPast: 0,
    errorsLeadingToGoal: 0,
    manOfTheMatch: false,
    // Paid-API fields default to 0 — free-tier football-data.org doesn't
    // expose shot location, FK/penalty flags, big-CC, or goal-line
    // clearances. Stat-comp scorers consuming these fields produce 0
    // points against free-tier matches.
    goalsInBox: 0,
    goalsOutsideBox: 0,
    freekickGoals: 0,
    penaltyGoals: 0,
    bigChancesCreated: 0,
    goalLineClearances: 0,
  }
}

// Map stage string to matchday number for weighting
export function stageToMatchday(stage: string, matchday: number): number {
  switch (stage) {
    case "GROUP_STAGE": return matchday // 1, 2, or 3
    case "LAST_32": return 4
    case "LAST_16": return 5
    case "QUARTER_FINALS": return 6
    case "SEMI_FINALS": return 7
    case "THIRD_PLACE": return 8
    case "FINAL": return 8
    default: return matchday
  }
}

export function isFootballDataConfigured(): boolean {
  return API_KEY !== ""
}
