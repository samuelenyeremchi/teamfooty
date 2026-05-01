// Vicente's Patience scorer.
//
// The lineup competition. Position-weighted fantasy scoring with
// goals/assists/CS/cards/MOTM and per-position bonuses. Identical to
// the legacy `calculateMatchPoints` from src/lib/scoring.ts — this file
// just re-exports under the `score` convention used by every per-comp
// scorer.
//
// Captain × 1.5 multiplier is applied at the pipeline layer, not here:
// `score()` returns the raw match points; `applyCaptainMultiplier()`
// in scoring.ts handles the 1.5×. Per-comp scorers all return raw
// numbers so the pipeline owns multiplier policy.

import { calculateMatchPoints, type RawMatchStats } from "../scoring"

export function scoreVicentes(stats: RawMatchStats): number {
  return calculateMatchPoints(stats)
}
