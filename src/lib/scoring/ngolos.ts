// Ngolo's Shield scorer — pick 3+2 best defensive performers.
//
// Scoring (per match):
//   * 1 pt per tackle won
//   * 1 pt per interception
//   * 1 pt per block
//
// Three signals at equal weight keeps the per-match ceiling in line
// with the other stat comps (~12 pts on a very busy match). The old
// spec ran 2/2/0.5/3 (tackle/intercept/clearance/goal-line) but
// clearances + goal-line clearances aren't in API-Football paid
// tier — blocks step in as the third defensive signal. Tackle and
// interception weights scaled to 1 each so a busy DM doesn't out-
// score every other comp combined.
//
// Position-agnostic but stats only fire for defenders + defensive
// mids. Picking a forward is allowed-but-stupid.
// Captain / appearance: not applicable.

import type { RawMatchStats } from "../scoring"

export function scoreNgolos(stats: RawMatchStats): number {
  const points =
    stats.tacklesWon * 1 +
    stats.interceptions * 1 +
    stats.blocks * 1

  return Math.round(points * 10) / 10
}
