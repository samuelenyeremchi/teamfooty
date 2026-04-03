import { Position, MatchScoring } from "@/types"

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

export function applyCapitalMultiplier(points: number, isCaptain: boolean): number {
  return isCaptain ? points * 1.5 : points
}

export function calculateWeightedScore(
  groupStagePoints: number,
  knockoutPoints: number
): number {
  return Math.round((groupStagePoints * 0.35 + knockoutPoints * 0.65) * 10) / 10
}

export function getRarityColor(rarity: string): string {
  switch (rarity) {
    case "elite": return "from-amber-400 via-yellow-300 to-amber-500"
    case "standard": return "from-slate-300 via-gray-200 to-slate-400"
    case "common": return "from-orange-700 via-amber-800 to-orange-900"
    default: return "from-gray-500 to-gray-600"
  }
}

export function getRarityBorderColor(rarity: string): string {
  switch (rarity) {
    case "elite": return "border-yellow-400 shadow-yellow-400/30"
    case "standard": return "border-slate-300 shadow-slate-300/20"
    case "common": return "border-orange-800 shadow-orange-800/10"
    default: return "border-gray-500"
  }
}

export function getPositionColor(position: Position): string {
  switch (position) {
    case "GK": return "bg-yellow-500"
    case "DEF": return "bg-blue-500"
    case "MID": return "bg-green-500"
    case "FWD": return "bg-red-500"
    default: return "bg-gray-500"
  }
}
