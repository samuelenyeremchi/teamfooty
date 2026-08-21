// Lineup-competition scorer.
//
// Shared by both lineup comps — Pep's Madness (top-5 leagues) and
// Carlo's Stoicism (UCL). They differ only in which fixtures feed
// them; a performance is valued identically in either, so there is
// one scorer rather than two copies that could drift.
//
// Position-weighted fantasy scoring with goals/assists/clean sheets/
// cards and per-position bonuses. Delegates to `calculateMatchPoints`
// in src/lib/scoring.ts, which remains the canonical implementation —
// this file exists to expose it under the `score` convention every
// per-comp scorer follows.
//
// Captain × 1.5 is applied at the pipeline layer, not here: `score()`
// returns raw match points and `applyCaptainMultiplier()` in
// scoring.ts owns multiplier policy, so every per-comp scorer can
// return a plain number.

import { calculateMatchPoints, type RawMatchStats } from "../scoring"

export function scoreLineup(stats: RawMatchStats): number {
  return calculateMatchPoints(stats)
}
