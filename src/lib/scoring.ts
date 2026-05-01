import { Position, MatchScoring } from "@/types"
import { CAPTAIN_MULTIPLIER, SCORING_WEIGHT_GROUP, SCORING_WEIGHT_KNOCKOUT } from "@/lib/utils"

// Fantasy scoring engine based on real player performance
// Position-specific scoring rewards each role for what they do best

export interface RawMatchStats {
  playerId: string
  matchId: string
  position: Position
  minutesPlayed: number
  goals: number
  assists: number
  yellowCards: number
  redCards: number
  ownGoals: number
  cleanSheet: boolean
  saves: number
  goalsConceded: number
  penaltySaves: number
  tacklesWon: number
  interceptions: number
  blocks: number
  clearances: number
  chancesCreated: number
  keyPasses: number
  throughBalls: number
  dribblesCompleted: number
  passCompletionPct: number
  shotsOnTarget: number
  bigChancesMissed: number
  dribbledPast: number
  errorsLeadingToGoal: number
  manOfTheMatch: boolean
  // ---- Paid-API-only fields (default 0 until API-Football paid tier
  // is wired). The 6-comp pivot scorers consume these; Vicente's
  // scoring (calculateMatchPoints) ignores them. Defaulting to 0 keeps
  // mock data + free-tier fixtures working — those comps just score 0
  // for every match until real data arrives.
  goalsInBox: number          // Cristiano's: 3 pts each
  goalsOutsideBox: number     // Cristiano's: 4 pts each
  freekickGoals: number       // Cristiano's: 5 pts each (subset of goals)
  penaltyGoals: number        // Cristiano's: 2 pts each (subset of goals)
  bigChancesCreated: number   // Luka's: 5 pts each (separate from chancesCreated)
  goalLineClearances: number  // Ngolo's: 3 pts each (subset of clearances)
}

export function calculateMatchPoints(stats: RawMatchStats): number {
  let points = 0

  // Appearance points
  if (stats.minutesPlayed >= 60) points += 2
  else if (stats.minutesPlayed > 0) points += 1

  // Goals (position-weighted)
  const goalPoints: Record<Position, number> = { FWD: 4, MID: 5, DEF: 6, GK: 10 }
  points += stats.goals * goalPoints[stats.position]

  // Assists
  points += stats.assists * 3

  // Cards
  points += stats.yellowCards * -1
  points += stats.redCards * -3

  // Own goals
  points += stats.ownGoals * -2

  // Man of the Match bonus
  if (stats.manOfTheMatch) points += 3

  // Position-specific scoring
  switch (stats.position) {
    case "GK":
      if (stats.cleanSheet) points += 4
      points += Math.floor(stats.saves / 3) * 1
      points += stats.penaltySaves * 5
      points += Math.floor(stats.goalsConceded / 2) * -1
      break

    case "DEF":
      if (stats.cleanSheet) points += 4
      points += stats.tacklesWon * 0.5
      points += stats.interceptions * 0.5
      points += stats.blocks * 0.5
      points += stats.clearances * 0.3
      points += stats.dribbledPast * -0.5
      points += stats.errorsLeadingToGoal * -3
      break

    case "MID":
      points += stats.chancesCreated * 1
      points += stats.keyPasses * 0.5
      points += stats.throughBalls * 1
      points += stats.dribblesCompleted * 0.5
      if (stats.passCompletionPct >= 90) points += 1
      points += stats.dribbledPast * -0.3
      points += stats.errorsLeadingToGoal * -3
      break

    case "FWD":
      points += stats.shotsOnTarget * 0.5
      points += stats.dribblesCompleted * 0.5
      points += stats.chancesCreated * 1
      points += stats.bigChancesMissed * -1
      points += stats.errorsLeadingToGoal * -3
      break
  }

  return Math.round(points * 10) / 10 // Round to 1 decimal
}

export function applyCaptainMultiplier(points: number, isCaptain: boolean): number {
  return isCaptain ? points * CAPTAIN_MULTIPLIER : points
}

export function calculateWeightedScore(
  groupStagePoints: number,
  knockoutPoints: number
): number {
  return Math.round((groupStagePoints * SCORING_WEIGHT_GROUP + knockoutPoints * SCORING_WEIGHT_KNOCKOUT) * 10) / 10
}

// Season rating — a per-player average performance score on the
// 6.0–9.5 Opta-style scale ("8.5", "7.3"). Used by the Top Rated rail
// on Home so it ranks by who has actually performed best across the
// tournament so far, rather than by static base rating.
//
// Until live match data lands (Opta / StatsBomb / api-football post-WC)
// this is seeded deterministically off player.id so every screen shows
// the same number for the same player. The base is anchored to the
// player's listed rating (so a 99 is more likely to perform than a 70)
// but a hashed ±0.8 noise term makes the leaderboard *not* simply the
// rating order — that's the whole point of "top rated by performance".
export function getSeasonRating(player: { id: string; rating: number }): number {
  let h = 0
  for (let i = 0; i < player.id.length; i++) h = (h * 31 + player.id.charCodeAt(i)) | 0
  const noise = (Math.abs(h) % 161 - 80) / 100  // -0.80 … +0.80
  const base = 6.5 + (player.rating - 60) * 0.04
  return Math.max(6.0, Math.min(9.5, Math.round((base + noise) * 10) / 10))
}

// Squad Strength — a single 0–1000 quality score for a managed squad.
// Replaces the old "Squad Value" $-figure on the home + team views.
//
// Composition:
//   starters[i].rating         — full weight per starter (only starters earn points)
//   captain (if any) bonus     — +50% of the captain's rating (captain = 1.5× points)
//   bench[i].rating × 0.30     — bench depth contributes meaningfully but discounted
//
// The raw total is then scaled by ~1.075 so a hypothetical max squad
// (8 starters × 99 + captain bonus + 3 bench × 99) lands at ~1000.
// Result is clamped to [0, 1000] and rounded — the UI shows the bare
// number ("550"), no denominator.
export function calculateSquadStrength(
  starters: { id: string; player: { rating: number } }[],
  bench: { id: string; player: { rating: number } }[] = [],
  captainCardId: string | null = null,
): number {
  if (starters.length === 0) return 0
  const starterSum = starters.reduce((sum, c) => sum + c.player.rating, 0)
  const captain = captainCardId ? starters.find((c) => c.id === captainCardId) : null
  const captainBonus = captain ? captain.player.rating * 0.5 : 0
  const benchSum = bench.reduce((sum, c) => sum + c.player.rating * 0.3, 0)
  const raw = starterSum + captainBonus + benchSum
  const scaled = Math.round(raw * 1.075)
  return Math.max(0, Math.min(1000, scaled))
}

// Canonical tournament stage derived from a matchday integer.
// Group stage matchdays are 1–3; knockout matchdays 4–8 (R32 → Final).
// Anything outside that range is rejected rather than silently bucketed.
export type TournamentStage = "group" | "knockout" | "unknown"

export function classifyMatchday(matchday: number): TournamentStage {
  if (!Number.isFinite(matchday)) return "unknown"
  if (matchday >= 1 && matchday <= 3) return "group"
  if (matchday >= 4 && matchday <= 8) return "knockout"
  return "unknown"
}

export function getRankGradient(rank: string): string {
  switch (rank) {
    case "world-class": return "from-amber-400 via-yellow-300 to-amber-500"
    case "elite": return "from-purple-400 via-violet-300 to-purple-500"
    case "first-team": return "from-blue-400 via-sky-300 to-blue-500"
    case "squad-player": return "from-slate-400 via-gray-300 to-slate-500"
    default: return "from-gray-500 to-gray-600"
  }
}

export function getRankBorderColor(rank: string): string {
  switch (rank) {
    case "world-class": return "border-yellow-400 shadow-yellow-400/30"
    case "elite": return "border-purple-400 shadow-purple-400/20"
    case "first-team": return "border-blue-400 shadow-blue-400/10"
    case "squad-player": return "border-slate-400 shadow-slate-400/10"
    default: return "border-gray-500"
  }
}

export function getRankTextColor(rank: string): string {
  switch (rank) {
    case "world-class": return "text-yellow-400"
    case "elite": return "text-purple-400"
    case "first-team": return "text-blue-400"
    case "squad-player": return "text-slate-400"
    default: return "text-gray-400"
  }
}

// Keep old names as aliases for backward compatibility during migration
export const getRarityColor = getRankGradient
export const getRarityBorderColor = getRankBorderColor

export function getPositionColor(position: Position): string {
  switch (position) {
    case "GK": return "bg-yellow-500"
    case "DEF": return "bg-blue-500"
    case "MID": return "bg-green-500"
    case "FWD": return "bg-red-500"
    default: return "bg-gray-500"
  }
}
