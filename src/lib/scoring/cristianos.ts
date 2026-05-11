// Cristiano's Verdict scorer — pick 3+2 best goalscorers.
//
// Scoring (per match):
//   * 4 pts per open-play goal
//   * 2 pts per penalty goal
//
// The in-box / outside-box / free-kick split from the original spec
// was dropped because API-Football paid tier doesn't reliably tag
// goal location or distinguish direct free-kick goals from other
// goal types in the /fixtures/players response. Penalty goals are
// directly available via penalty.scored; everything else aggregates
// into "open-play goal" at the same flat 4pt weight.
//
// Implementation: (total goals − penalty goals) × 4 + penalty goals × 2
//
// Position-agnostic: Bellingham, De Bruyne, Foden score plenty.
// Captain bonus: not applicable (stat comps captain-free).
// Appearance bonus: not applicable.

import type { RawMatchStats } from "../scoring"

export function scoreCristianos(stats: RawMatchStats): number {
  const penalties = stats.penaltyGoals
  const openPlay = Math.max(0, stats.goals - penalties)
  const points = openPlay * 4 + penalties * 2
  return Math.round(points * 10) / 10
}
