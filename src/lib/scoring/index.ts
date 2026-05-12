// Per-competition scoring engines.
//
// Each comp gets its own pure function: `score(stats: RawMatchStats):
// number`. Scorers are independent — Vicente's wraps the existing
// position-aware fantasy logic; stat-comp scorers consume only the
// fields relevant to their comp and ignore the rest.
//
// Registry pattern: `getScorer(compId)` returns the correct scorer for
// any comp. The scoring pipeline iterates over active comps, calls
// the registry, and writes per-(user,comp,round) rows to
// competition_scores. Adding a new comp = one new file + one entry
// in the registry.
//
// Backward compat: legacy `calculateMatchPoints` from src/lib/scoring.ts
// remains the canonical Vicente's scorer — `vicentes.ts` wraps it,
// so any code still using calculateMatchPoints directly continues to
// work unchanged.

import type { RawMatchStats } from "../scoring"
import { scoreVicentes } from "./vicentes"
import { scoreCristianos } from "./cristianos"
import { scoreLionels } from "./lionels"
import { scoreSergios } from "./sergios"
import { scoreNgolos } from "./ngolos"
import { scoreThibauts } from "./thibauts"

export { scoreVicentes } from "./vicentes"
export { scoreCristianos } from "./cristianos"
export { scoreLionels } from "./lionels"
export { scoreSergios } from "./sergios"
export { scoreNgolos } from "./ngolos"
export { scoreThibauts } from "./thibauts"

type CompScorer = (stats: RawMatchStats) => number

// Map from canonical competition id to its scorer. The pipeline reads
// `competitions.id` from DB and uses this to dispatch.
const SCORERS: Record<string, CompScorer> = {
  "wc2026-vicentes":   scoreVicentes,
  "wc2026-cristianos": scoreCristianos,
  "wc2026-lionels":    scoreLionels,
  "wc2026-sergios":    scoreSergios,
  "wc2026-ngolos":     scoreNgolos,
  "wc2026-thibauts":   scoreThibauts,
  // Placeholder comps (Juninho's Gambit, Luka's Lenses) intentionally
  // NOT registered — they activate at S26/27. If the pipeline
  // accidentally attempts to score them during WC, getScorer returns
  // null and the call is a no-op.
}

export function getScorer(competitionId: string): CompScorer | null {
  return SCORERS[competitionId] ?? null
}

// Convenience: list of comp ids that currently have an active scorer.
// Pipeline iterates this rather than re-querying competitions.is_active
// on every fixture.
export const ACTIVE_SCORER_COMP_IDS = Object.freeze(Object.keys(SCORERS))
