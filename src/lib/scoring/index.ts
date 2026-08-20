// Per-competition scoring engines.
//
// Each comp gets its own pure function: `score(stats: RawMatchStats):
// number`. Scorers are independent — the lineup scorer wraps the
// existing position-aware fantasy logic; stat-comp scorers consume
// only the fields relevant to their comp and ignore the rest.
//
// Registry pattern: `getScorer(compId)` returns the correct scorer for
// any comp. The scoring pipeline iterates over active comps, calls
// the registry, and writes per-(user,comp,round) rows to
// competition_scores. Adding a new comp = one new file + one entry
// in the registry.
//
// Backward compat: legacy `calculateMatchPoints` from src/lib/scoring.ts
// remains the canonical lineup scorer — `lineup.ts` wraps it, so any
// code still using calculateMatchPoints directly continues to work
// unchanged.

import type { RawMatchStats } from "../scoring"
import { scoreLineup } from "./lineup"
import { scoreCristianos } from "./cristianos"
import { scoreLionels } from "./lionels"
import { scoreNgolos } from "./ngolos"
import { scoreThibauts } from "./thibauts"

export { scoreLineup } from "./lineup"
export { scoreCristianos } from "./cristianos"
export { scoreLionels } from "./lionels"
export { scoreSergios } from "./sergios"
export { scoreNgolos } from "./ngolos"
export { scoreThibauts } from "./thibauts"

type CompScorer = (stats: RawMatchStats) => number

// Map from canonical competition id to its scorer. The pipeline reads
// `competitions.id` from DB and uses this to dispatch.
const SCORERS: Record<string, CompScorer> = {
  // Both lineup comps share the position-aware fantasy scorer. They
  // differ in which fixtures feed them, not in how a performance is
  // valued — a goal is worth the same in the league and in Europe.
  "s2627-peps":       scoreLineup,
  "s2627-carlos":     scoreLineup,

  "s2627-cristianos": scoreCristianos,
  "s2627-lionels":    scoreLionels,
  "s2627-ngolos":     scoreNgolos,
  "s2627-thibauts":   scoreThibauts,

  // Parked comps are deliberately absent. Sergio's keeps its scorer
  // file (scoreSergios) so reviving it is a one-line re-add; Luka's
  // and Juninho's never had one. getScorer returns null for all
  // three, and the pipeline treats that as a no-op.
}

export function getScorer(competitionId: string): CompScorer | null {
  return SCORERS[competitionId] ?? null
}

// Comp ids that currently have an active scorer. The pipeline iterates
// this rather than re-querying competitions.is_active per fixture, so
// it is the de-facto "what gets scored" list — keep it in step with
// isActive in competitions-meta.ts.
export const ACTIVE_SCORER_COMP_IDS = Object.freeze(Object.keys(SCORERS))
