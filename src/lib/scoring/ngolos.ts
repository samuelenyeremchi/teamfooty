// Ngolo's Shield scorer — pick 3+2 best defensive performers.
//
// Scoring (per match):
//   * 2 pts per tackle won
//   * 2 pts per interception
//   * 0.5 pts per clearance
//   * 3 pts per goal-line clearance (separate field — paid-API only,
//     free tier returns 0)
//
// Position-agnostic in spec but the stats only fire for defenders +
// defensive midfielders. Letting users pick a forward is allowed-
// but-stupid.
// Captain / MOTM / appearance: not applicable.

import type { RawMatchStats } from "../scoring"

export function scoreNgolos(stats: RawMatchStats): number {
  const points =
    stats.tacklesWon * 2 +
    stats.interceptions * 2 +
    stats.clearances * 0.5 +
    stats.goalLineClearances * 3

  return Math.round(points * 10) / 10
}
