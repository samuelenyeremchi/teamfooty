// Cristiano's Verdict scorer — pick 3+2 best goalscorers.
//
// Scoring (per match, per scoring rules locked in WC_BUILD_PLAN.md):
//   * 3 pts per in-box goal
//   * 4 pts per outside-box goal
//   * 5 pts per free-kick goal
//   * 2 pts per penalty goal
//
// All goal types are mutually-exclusive subsets of `stats.goals` —
// in-box + outside-box + freekick + penalty should equal goals.
//
// Goal subtypes are derived from API-Football paid tier's /fixtures/
// events feed (event.type=Goal, detail in {Normal Goal, Penalty,
// Free Kick}) plus an optional in-box/outside-box inference from the
// event's pitch coordinates. The /fixtures/players standard endpoint
// only exposes aggregate goals + penalty.scored, so the events
// parser is required to populate the subtype split.
//
// Position-agnostic: Bellingham, De Bruyne, Foden score plenty.
// Captain bonus: not applicable (stat comps captain-free).
// MOTM bonus: not applicable.
// Appearance bonus: not applicable.

import type { RawMatchStats } from "../scoring"

export function scoreCristianos(stats: RawMatchStats): number {
  const points =
    stats.goalsInBox * 3 +
    stats.goalsOutsideBox * 4 +
    stats.freekickGoals * 5 +
    stats.penaltyGoals * 2

  // Round to 1 decimal — preserves whole-number scoring (3, 4, 5, 2)
  // while keeping the pipeline's sum stable across comps.
  return Math.round(points * 10) / 10
}
