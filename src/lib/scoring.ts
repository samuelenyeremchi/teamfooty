import { Position } from "@/types"
import { CAPTAIN_MULTIPLIER, getStageWeights } from "@/lib/utils"
import { CLASS_POINTS } from "@/lib/packs"
import type { PlayerRank } from "@/types"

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
  // Paid-API-only fields (default 0 until API-Football paid tier
  // is wired). The 6-comp pivot scorers consume these; Pep's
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

  // MOTM bonus dropped — FIFA-awarded MOTM isn't sourceable from
  // API-Football paid tier and the heuristics (highest-points-in-
  // match, games.rating >= 8.5) all double-count or misrepresent.
  // See docs / scoring-spec.md for the full reasoning.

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
      // clearances + dribbledPast + errorsLeadingToGoal dropped —
      // not in API-Football paid tier or Opta-proprietary.
      break

    case "MID":
      // keyPasses absorbs the old chancesCreated weight too — API-
      // Football only exposes passes.key, the two fields are
      // functionally identical for our scoring purposes.
      points += stats.keyPasses * 1
      points += stats.tacklesWon * 0.5
      points += stats.interceptions * 0.5
      points += stats.dribblesCompleted * 0.5
      if (stats.passCompletionPct >= 85) points += 1
      // throughBalls + dribbledPast + errorsLeadingToGoal dropped.
      break

    case "FWD":
      points += stats.shotsOnTarget * 1
      points += stats.dribblesCompleted * 1
      points += stats.keyPasses * 1
      // bigChancesMissed + errorsLeadingToGoal dropped (Opta-only).
      break
  }

  return Math.round(points * 10) / 10 // Round to 1 decimal
}

export function applyCaptainMultiplier(points: number, isCaptain: boolean): number {
  return isCaptain ? points * CAPTAIN_MULTIPLIER : points
}

// Combine a user's first-stage and knockout points into one figure,
// weighted by the competition's stage shape. Single-stage comps (the
// league and every stat comp) weight both terms at 1.0, making this a
// plain sum; only two-phase comps like Carlo's actually skew.
//
// `compId` is optional. Omitting it means flat weighting, which is what
// the cross-competition user rollup wants — that aggregate spans comps
// with different stage shapes, so applying any one comp's skew to it
// would be meaningless.
export function calculateWeightedScore(
  groupStagePoints: number,
  knockoutPoints: number,
  compId?: string,
): number {
  const w = getStageWeights(compId ?? "")
  return Math.round((groupStagePoints * w.first + knockoutPoints * w.second) * 10) / 10
}

// Squad Strength — a single 0–1000 quality score for a managed squad.
//
// Reads class, not rating. Ratings are backend-only now (they assign a
// card's class and never surface), so squad quality is expressed as a
// sum of per-class point values.
//
// Composition, unchanged from the rating-based version:
//   starters[i]            — full weight (only starters earn points)
//   captain, if any        — +50% of their value (mirrors the 1.5×)
//   bench[i]               — × 0.30, so depth counts but is discounted
//
// A perfect squad — 8 World Class starters, World Class captain,
// 3 World Class bench — totals 940 raw, so the scale factor lands it
// on ~1000. Clamped and rounded; the UI shows the bare number.
export function calculateSquadStrength(
  starters: { id: string; player: { rank: PlayerRank } }[],
  bench: { id: string; player: { rank: PlayerRank } }[] = [],
  captainCardId: string | null = null,
): number {
  if (starters.length === 0) return 0
  const value = (c: { player: { rank: PlayerRank } }) => CLASS_POINTS[c.player.rank] ?? 0

  const starterSum = starters.reduce((sum, c) => sum + value(c), 0)
  const captain = captainCardId ? starters.find((c) => c.id === captainCardId) : null
  const captainBonus = captain ? value(captain) * 0.5 : 0
  const benchSum = bench.reduce((sum, c) => sum + value(c) * 0.3, 0)

  const scaled = Math.round((starterSum + captainBonus + benchSum) * SQUAD_STRENGTH_SCALE)
  return Math.max(0, Math.min(1000, scaled))
}

/** Lands a maximum squad (8 + captain + 3 bench, all World Class) on
 *  1000. Derived rather than hardcoded so retuning CLASS_POINTS keeps
 *  the ceiling intact. */
const SQUAD_STRENGTH_SCALE =
  1000 / (8 * CLASS_POINTS["world-class"]
        + CLASS_POINTS["world-class"] * 0.5
        + 3 * CLASS_POINTS["world-class"] * 0.3)

// Canonical tournament stage derived from a matchday integer.
// Group stage matchdays are 1–3; knockout matchdays 4–9 (R32, R16,
// QF, SF, 3rd-place playoff, Final). The 9-matchday model accommodates
// the practice tournament's 3rd-place fixture; the real WC will also
// run a 3rd-place playoff so the same range applies for both.
// Anything outside that range is rejected rather than silently bucketed.
type TournamentStage = "group" | "knockout" | "unknown"

export function classifyMatchday(matchday: number): TournamentStage {
  if (!Number.isFinite(matchday)) return "unknown"
  if (matchday >= 1 && matchday <= 3) return "group"
  if (matchday >= 4 && matchday <= 9) return "knockout"
  return "unknown"
}

