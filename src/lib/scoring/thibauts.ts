// Thibaut's Wall scorer — pick 2+1 busy goalkeepers.
//
// Slot count is asymmetric: 2 starters + 1 bench (vs 3+2 for other
// stat comps). Reasoning: only ~32 starting GKs across the WC,
// each pack ships exactly 1 GK by composition rule. 5-slot Thibaut's
// would distort the GK marketplace; 3-slot keeps it realistic.
//
// Scoring (per match):
//   * 1 pt per save
//   * 5 pts per penalty save
//   * 3 pts per clean sheet (90+ minutes, 0 conceded)
//
// Position-locked: only GKs eligible (enforced at API layer).
// The "busy GK" framing is a feature: a Crystal Palace #1 making 9
// saves can outscore a clean-sheet keeper at Real Madrid.
// Captain / MOTM / appearance: not applicable.

import type { RawMatchStats } from "../scoring"

export function scoreThibauts(stats: RawMatchStats): number {
  const points =
    stats.saves * 1 +
    stats.penaltySaves * 5 +
    (stats.cleanSheet ? 3 : 0)

  return Math.round(points * 10) / 10
}
