// Pre-fill heuristic for stat-comp picks at pack-open.
//
// Given a user's inventory + a comp id, return the best 3+2 (or 2+1
// for Thibaut's) starters and bench picks. Used by:
//   1. Pack-open onboarding: seeds the user's first-round picks so
//      every comp has a default lineup the user can customize from.
//   2. Future Lineup-Fill cron (post-WC): backfills empty slots before
//      round-lock if a user's toggle is on.
//
// Two ranking modes:
//   * Pre-tournament fallback (no statsHistory): rank by base rating
//     × position-affinity for the comp. Forwards rank higher in
//     Cristiano's; CMs/CAMs in Lionel's; CBs/aggressive DMs in
//     Sergio's; defensive mids/CBs in Ngolo's; etc.
//   * With statsHistory (paid API populated): rank by sum of
//     comp-relevant stats across recent matches. Falls back to pre-
//     tournament rule when a player has no history.
//
// Eligibility:
//   * Thibaut's Wall — GK only. Non-GKs filtered out before ranking.
//   * All other stat comps — open to any position.
//   * Lineup — heuristic does NOT run (Pep's is user-driven per
//     locked decision; getPickConfig returns null for Pep's so
//     callers can short-circuit).

import type { Player, PlayerCard, Position } from "@/types"

/** Per-comp slot config: how many starters + bench slots the comp uses. */
interface PickConfig {
  starters: number
  bench: number
}

/** Optional per-player cumulative stat history. When present, the
 *  heuristic ranks by relevant stat sum. Keys are playerIds; values are
 *  partial RawMatchStats-like sums across recent matches. */
export interface StatsHistory {
  [playerId: string]: {
    goals?: number
    penaltyGoals?: number
    assists?: number
    keyPasses?: number
    tacklesWon?: number
    interceptions?: number
    blocks?: number
    yellowCards?: number
    redCards?: number
    saves?: number
    penaltySaves?: number
    cleanSheets?: number
  }
}

const SLOT_CONFIG: Record<string, PickConfig | null> = {
  // Lineup comps are user-driven — the heuristic doesn't run for
  // them. A pre-filled formation would be presumptuous where a
  // pre-filled stat pick is a convenience.
  "s2627-peps":       null,
  "s2627-carlos":     null,

  "s2627-cristianos": { starters: 3, bench: 2 },
  "s2627-lionels":    { starters: 3, bench: 2 },
  "s2627-ngolos":     { starters: 3, bench: 2 },
  "s2627-thibauts":   { starters: 2, bench: 1 },

  // Parked comps. Sergio's keeps its weights below so reviving it
  // doesn't mean re-deriving them.
  "s2627-sergios":    null,
  "s2627-juninhos":   null,
  "s2627-lukas":      null,
}

/** Slot config for a comp, or null when the heuristic doesn't apply
 *  (lineup comps, parked comps). */
export function getPickConfig(competitionId: string): PickConfig | null {
  return SLOT_CONFIG[competitionId] ?? null
}

// Eligibility
//
// Thibaut's Wall is GK-locked. GKs are single-position by invariant
// (a goalkeeper never moonlights as an outfielder in this game), so
// the gate reads `player.position === "GK"` directly rather than
// going through `getPlayerPositions()` — that helper exists for
// versatile OUTFIELD players (MID/DEF/FWD overlap), not GKs.

function isEligible(competitionId: string, player: Player): boolean {
  if (competitionId === "s2627-thibauts") return player.position === "GK"
  return true
}

// Position affinity
//
// Pre-tournament fallback ranking. Higher = better fit for the comp.
// 1.0 = native position; 0.7-0.9 = adjacent; 0.3-0.5 = unlikely; 0.1
// = effectively never (e.g. a GK in Cristiano's). Position affinities
// are multiplied with player.rating to produce the heuristic score.

type CompId =
  | "s2627-cristianos"
  | "s2627-lionels"
  | "s2627-sergios"
  | "s2627-ngolos"
  | "s2627-thibauts"

const POSITION_AFFINITY: Record<CompId, Record<Position, number>> = {
  "s2627-cristianos": { FWD: 1.0, MID: 0.7, DEF: 0.3, GK: 0.1 },
  "s2627-lionels":    { MID: 1.0, FWD: 0.9, DEF: 0.7, GK: 0.1 },
  // Sergio's: card-magnet defenders. CBs and aggressive DMs book the
  // most; FWDs occasionally pick up tactical fouls. GKs almost never.
  "s2627-sergios":    { DEF: 1.0, MID: 0.8, FWD: 0.3, GK: 0.1 },
  "s2627-ngolos":     { DEF: 1.0, MID: 0.8, FWD: 0.2, GK: 0.1 },
  // Thibaut's is GK-locked; only GKs reach the affinity table. Setting
  // the others to 0 is defensive — never read in practice.
  "s2627-thibauts":   { GK: 1.0, DEF: 0, MID: 0, FWD: 0 },
}

// Stat-history ranking
//
// When paid API has populated stats, rank by the comp's relevant
// metric. Missing or zeroed stats fall through to position affinity ×
// rating so a fresh roster doesn't all tie at zero.

function statSumForComp(competitionId: CompId, playerId: string, history: StatsHistory): number {
  const h = history[playerId]
  if (!h) return 0
  switch (competitionId) {
    case "s2627-cristianos": {
      const totalGoals = h.goals ?? 0
      const pens = h.penaltyGoals ?? 0
      const openPlay = Math.max(0, totalGoals - pens)
      return openPlay * 4 + pens * 2
    }
    case "s2627-lionels":
      return (h.assists ?? 0) * 4 + (h.keyPasses ?? 0) * 1
    case "s2627-sergios":
      return (h.yellowCards ?? 0) * 2 + (h.redCards ?? 0) * 5
    case "s2627-ngolos":
      return (h.tacklesWon ?? 0) * 1
        + (h.interceptions ?? 0) * 1
        + (h.blocks ?? 0) * 1
    case "s2627-thibauts":
      return (h.saves ?? 0) * 1 + (h.penaltySaves ?? 0) * 5 + (h.cleanSheets ?? 0) * 3
  }
}

// Composite score
//
// Combines stat-history (when present) and position-affinity-weighted
// rating (always present as fallback). 80/20 mix when history exists —
// real performance dominates but rating + position keep small-sample
// outliers from stealing slots. With no history (pre-tournament),
// 100% position-affinity-weighted rating.

function compositeScore(
  competitionId: CompId,
  player: Player,
  history?: StatsHistory,
): number {
  // Position-affinity reads from `player.position` alone. Multi-
  // position eligibility was suspended (no working data source after
  // Sofifa was retired; FPL itself only supports single-position too)
  // — see `positions[]` notes in @/types.
  const affinity = POSITION_AFFINITY[competitionId][player.position]
  const baseRanking = player.rating * affinity

  // No history at all → pre-tournament mode. Rank by position-affinity
  // weighted rating.
  if (!history) return baseRanking

  // History argument present → stat-history mode. Players with no
  // history entry default to 0 stat-score (honest about unknown
  // performance — better than borrowing their position-affinity rating
  // and outranking actual performers).
  //
  // A tiny rating signal (×0.01) breaks ties between zero-stat
  // players — a 99-rated unknown still outranks a 60-rated unknown
  // — without overpowering real history.
  const statScore = statSumForComp(competitionId, player.id, history)
  return statScore + baseRanking * 0.01
}

// Public API

/** Return a comp-fit score for a single player. Higher = better fit
 *  for the comp's scoring profile. Used by the team-page picker UI to
 *  rank inventory cards by relevance to the active stat comp. Same
 *  formula as the internal heuristic so picker order matches pre-fill
 *  selections. Returns 0 for comp ids that don't have a heuristic
 *  (Pep's, placeholders). */
export function compFitScore(
  player: Player,
  competitionId: string,
  history?: StatsHistory,
): number {
  if (!(competitionId in POSITION_AFFINITY)) return 0
  return compositeScore(competitionId as CompId, player, history)
}

interface PickResult {
  starters: PlayerCard[]
  bench: PlayerCard[]
}

/** Pick the best starters + bench from inventory for the given comp.
 *  Returns null when the comp has no heuristic (Pep's, placeholders).
 *
 *  Inventory smaller than required slots (e.g. only 2 GKs available
 *  for Thibaut's 2+1) gets returned partial — the caller fills what
 *  fits and leaves the rest empty rather than raising. The pre-fill
 *  UI surfaces "trade for more eligible cards" in that case. */
export function pickBestForComp(
  inventory: PlayerCard[],
  competitionId: string,
  history?: StatsHistory,
): PickResult | null {
  const config = getPickConfig(competitionId)
  if (!config) return null

  // Eligibility filter (Thibaut's GK-only; others pass-through).
  const eligible = inventory.filter((card) => isEligible(competitionId, card.player))

  // Composite-score sort. Stable enough — duplicates by name/position
  // tie-break by mintNumber ascending (older mints rank slightly
  // higher, a tiny early-adopter bonus that costs nothing).
  const ranked = [...eligible].sort((a, b) => {
    const scoreA = compositeScore(competitionId as CompId, a.player, history)
    const scoreB = compositeScore(competitionId as CompId, b.player, history)
    if (scoreA !== scoreB) return scoreB - scoreA
    return a.mintNumber - b.mintNumber
  })

  return {
    starters: ranked.slice(0, config.starters),
    bench:    ranked.slice(config.starters, config.starters + config.bench),
  }
}
