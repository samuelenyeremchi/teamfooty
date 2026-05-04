// Maps (sortBy, position) → 3 stat cells to surface beside each
// browse row. The mini card shows the player; these three cells
// surface the data the user is actively sorting on (or position-
// relevant defaults when sorting by floor / rating).
//
// Last-round axes (sortBy ending in `-last-round`) are handled at
// the call site by passing a last-round-scoped `stats` object —
// values render the same way, just sourced from the most-recent
// matchday only.
//
// Scaffold-only stats (shotAttempts, foulsMade, recoveries) read as
// `null` until the data feed lands; the row renders "—" for them.

import type { Position, SubPosition } from "@/types"
import type { SortKey } from "./sort-menu"
import type { PlayerBrowseStats } from "@/lib/player-browse-stats"

export interface StatCell {
  /** Short header label — fits in ~12px mono uppercase. */
  label: string
  /** Computed value or null (renders as "—" when null). */
  value: number | null
  /** Decimal precision for display. Default 0. */
  decimals?: number
  /** Append a unit suffix (e.g. "%" for pass completion). */
  suffix?: string
}

// MID defaults split by sub-position when known — AMs read like
// forwards (goals/assists drive their value), CMs/LMs/RMs are
// creators (chances created + key passes), DMs are defenders
// (tackles + interceptions). When subPosition isn't set, fall back
// to the generic MID default (goals/assists/points) so unlabelled
// mids don't read empty.
function midCells(subPosition: SubPosition | null | undefined, stats: PlayerBrowseStats): StatCell[] {
  switch (subPosition) {
    case "AM":
      return [
        { label: "Goals", value: stats.goals },
        { label: "Assists", value: stats.assists },
        { label: "Match Points", value: stats.points, decimals: 1 },
      ]
    case "CM":
    case "LM":
    case "RM":
      // Wide mids (LM/RM) judged the same as a CM — chance creators.
      return [
        { label: "Chances Created", value: stats.chancesCreated },
        { label: "Key Passes", value: stats.keyPasses },
        { label: "Match Points", value: stats.points, decimals: 1 },
      ]
    case "DM":
      return [
        { label: "Tackles", value: stats.tackles },
        { label: "Interceptions", value: stats.interceptions },
        { label: "Match Points", value: stats.points, decimals: 1 },
      ]
    default:
      return [
        { label: "Goals", value: stats.goals },
        { label: "Assists", value: stats.assists },
        { label: "Match Points", value: stats.points, decimals: 1 },
      ]
  }
}

/**
 * Comp scoring derivation — given a stat sort axis and a player's
 * aggregated browse stats, returns the points the player has earned
 * in the corresponding stat-comp. Used by both:
 *   1. The market sort comparator (sort by comp points, not raw stat).
 *   2. The 4th "Points" cell rendered alongside the 3 stat cells.
 *
 * Formulas mirror the per-match scorers in src/lib/scoring/*.ts but
 * operate on aggregated PlayerBrowseStats. Where the per-match
 * scorer breaks goals into in/outside box / freekick / penalty buckets
 * (we don't have those aggregations yet), we approximate using total
 * goals × the in-box default multiplier.
 *
 * Stat axis → comp:
 *   goals      → Cristiano's Verdict
 *   assists    → Lionel's Needle
 *   passing    → Luka's Lenses (chance creation = closest live stat)
 *   defense    → Ngolo's Shield
 *   saves      → Thibaut's Wall
 *   cards      → Sergio's Gamble (S26/27 placeholder)
 *   setpieces  → Juninho's Gambit (S26/27 placeholder, no live data)
 */
export function getCompPointsForSort(sortBy: SortKey, stats: PlayerBrowseStats): number {
  const axis = sortBy
    .replace(/-last-round$/, "")
    .replace(/-all$/, "")
    .replace(/-low$/, "")
    .replace(/-high$/, "")
  switch (axis) {
    case "goals":
      // Cristiano's — approximation. Real scorer splits goals into
      // 3pt (in-box) / 4pt (outside-box) / 5pt (freekick) / 2pt
      // (penalty); without that breakdown we use 3pt × goals as the
      // default. Once goalsInBox/goalsOutsideBox/freekickGoals/
      // penaltyGoals land in PlayerBrowseStats this becomes exact.
      return (stats.goals ?? 0) * 3
    case "assists":
      return (stats.assists ?? 0) * 4
    case "passing":
    case "chances-created":
      return (stats.chancesCreated ?? 0) * 2
    case "defense":
      return (stats.tackles ?? 0) * 2
        + (stats.interceptions ?? 0) * 2
        + (stats.clearances ?? 0) * 0.5
    case "saves":
      return (stats.saves ?? 0) * 1
        + (stats.cleanSheets ?? 0) * 3
    case "cards":
      return (stats.yellowCards ?? 0) * 1
        + (stats.redCards ?? 0) * 3
    case "setpieces":
      return 0
    default:
      return stats.points ?? 0
  }
}

function defaultByPosition(
  position: Position,
  subPosition: SubPosition | null | undefined,
  stats: PlayerBrowseStats,
): StatCell[] {
  switch (position) {
    case "GK":
      return [
        { label: "Saves", value: stats.saves },
        { label: "Clean Sheets", value: stats.cleanSheets },
        { label: "Match Points", value: stats.points, decimals: 1 },
      ]
    case "DEF":
      return [
        { label: "Tackles", value: stats.tackles },
        { label: "Interceptions", value: stats.interceptions },
        { label: "Match Points", value: stats.points, decimals: 1 },
      ]
    case "MID":
      return midCells(subPosition, stats)
    case "FWD":
    default:
      return [
        { label: "Goals", value: stats.goals },
        { label: "Assists", value: stats.assists },
        { label: "Match Points", value: stats.points, decimals: 1 },
      ]
  }
}

// Points sort — Points always first, then the two most-relevant
// stats for the player's position. MIDs branch on sub-position so
// a DM's points sort surfaces tackles + interceptions instead of
// goals + assists.
function pointsByPosition(
  position: Position,
  subPosition: SubPosition | null | undefined,
  stats: PlayerBrowseStats,
): StatCell[] {
  const pointsCell: StatCell = { label: "Match Points", value: stats.points, decimals: 1 }
  switch (position) {
    case "GK":
      return [
        pointsCell,
        { label: "Saves", value: stats.saves },
        { label: "Clean Sheets", value: stats.cleanSheets },
      ]
    case "DEF":
      return [
        pointsCell,
        { label: "Tackles", value: stats.tackles },
        { label: "Interceptions", value: stats.interceptions },
      ]
    case "MID":
      switch (subPosition) {
        case "CM":
        case "LM":
        case "RM":
          return [pointsCell, { label: "Chances Created", value: stats.chancesCreated }, { label: "Key Passes", value: stats.keyPasses }]
        case "DM":
          return [pointsCell, { label: "Tackles", value: stats.tackles }, { label: "Interceptions", value: stats.interceptions }]
        case "AM":
        default:
          return [pointsCell, { label: "Goals", value: stats.goals }, { label: "Assists", value: stats.assists }]
      }
    case "FWD":
    default:
      return [
        pointsCell,
        { label: "Goals", value: stats.goals },
        { label: "Assists", value: stats.assists },
      ]
  }
}

export function getRelevantStats(
  sortBy: SortKey,
  position: Position,
  subPosition: SubPosition | null | undefined,
  stats: PlayerBrowseStats,
): StatCell[] {
  // Strip the period / direction modifier so we only branch on the
  // axis itself; the period flavour is applied at the call site by
  // sourcing stats from the all-time vs last-round response.
  const axis = sortBy
    .replace(/-last-round$/, "")
    .replace(/-all$/, "")
    .replace(/-low$/, "")
    .replace(/-high$/, "")

  switch (axis) {
    case "points":
      return pointsByPosition(position, subPosition, stats)
    case "goals":
      // 4th cell = Cristiano's points (sort key for this axis).
      return [
        { label: "Goals", value: stats.goals },
        { label: "Shot Att", value: stats.shotAttempts },         // scaffold — shots attempted
        { label: "On Target", value: stats.shotsOnTarget },
        { label: "Stat Points", value: getCompPointsForSort(sortBy, stats), decimals: 1 },
      ]
    case "assists":
      // 4th cell = Lionel's points.
      return [
        { label: "Assists", value: stats.assists },
        { label: "Chances Created", value: stats.chancesCreated },
        { label: "Key Passes", value: stats.keyPasses },
        { label: "Stat Points", value: getCompPointsForSort(sortBy, stats), decimals: 1 },
      ]
    case "defense":
      // 4th cell = Ngolo's points.
      return [
        { label: "Tackles", value: stats.tackles },
        { label: "Interceptions", value: stats.interceptions },
        { label: "Recoveries", value: stats.recoveries },         // scaffold; clearances available as fallback
        { label: "Stat Points", value: getCompPointsForSort(sortBy, stats), decimals: 1 },
      ]
    case "cards":
      // 4th cell = Sergio's points (S26/27 placeholder scoring).
      return [
        { label: "Fouls", value: stats.foulsMade },               // scaffold
        { label: "Yellows", value: stats.yellowCards },
        { label: "Reds", value: stats.redCards },
        { label: "Stat Points", value: getCompPointsForSort(sortBy, stats), decimals: 1 },
      ]
    case "saves":
      // 4th cell = Thibaut's points.
      return [
        { label: "Saves", value: stats.saves },
        { label: "Clean Sheets", value: stats.cleanSheets },
        { label: "Goals Conc", value: stats.goalsConceded },
        { label: "Stat Points", value: getCompPointsForSort(sortBy, stats), decimals: 1 },
      ]
    case "passing":
      // 4th cell = Luka's points (passing maps to chance creation).
      return [
        { label: "Pass %", value: stats.passCompletionPct, decimals: 1 },
        { label: "Key Passes", value: stats.keyPasses },
        { label: "Assists", value: stats.assists },
        { label: "Stat Points", value: getCompPointsForSort(sortBy, stats), decimals: 1 },
      ]
    case "setpieces":
      // 4th cell = Juninho's points (no live data — renders 0).
      return [
        { label: "SP Goals", value: stats.spGoals },              // scaffold
        { label: "SP Assists", value: stats.spAssists },          // scaffold
        { label: "Chances Created", value: stats.chancesCreated },
        { label: "Stat Points", value: getCompPointsForSort(sortBy, stats), decimals: 1 },
      ]
    // Floor and rating sorts don't imply a stat focus — show the
    // position-relevant defaults so the row reads with whatever's
    // most useful to that player's role.
    case "floor":
    case "rating":
    default:
      return defaultByPosition(position, subPosition, stats)
  }
}

/**
 * Composite-card-modal "key stats" slide — 3 most relevant stats
 * for the player's position, excluding Points (the modal renders
 * Points separately in a totals section below). Wraps the same
 * defaultByPosition helper used by browse-row defaults but strips
 * the Points cell so the slide doesn't double up.
 */
export function getKeyStats(
  position: Position,
  subPosition: SubPosition | null | undefined,
  stats: PlayerBrowseStats,
): StatCell[] {
  switch (position) {
    case "GK":
      return [
        { label: "Saves", value: stats.saves },
        { label: "Clean Sheets", value: stats.cleanSheets },
        { label: "Goals Conc", value: stats.goalsConceded },
      ]
    case "DEF":
      return [
        { label: "Tackles", value: stats.tackles },
        { label: "Interceptions", value: stats.interceptions },
        { label: "Clearances", value: stats.clearances },
      ]
    case "MID":
      switch (subPosition) {
        case "DM":
          return [
            { label: "Tackles", value: stats.tackles },
            { label: "Interceptions", value: stats.interceptions },
            { label: "Pass %", value: stats.passCompletionPct, decimals: 1 },
          ]
        case "CM":
        case "LM":
        case "RM":
          return [
            { label: "Chances Created", value: stats.chancesCreated },
            { label: "Key Passes", value: stats.keyPasses },
            { label: "Pass %", value: stats.passCompletionPct, decimals: 1 },
          ]
        case "AM":
        default:
          return [
            { label: "Goals", value: stats.goals },
            { label: "Assists", value: stats.assists },
            { label: "Key Passes", value: stats.keyPasses },
          ]
      }
    case "FWD":
    default:
      return [
        { label: "Goals", value: stats.goals },
        { label: "Assists", value: stats.assists },
        { label: "Shots on Target", value: stats.shotsOnTarget },
      ]
  }
}

/**
 * Major-stats grid for the card detail / barter sheets — 6 cells
 * per player so the modal header reads as a compact stat panel
 * rather than a 3-cell strip. Universal cells first (points, goals,
 * assists), then 3 position-relevant cells. MIDs split by sub-
 * position to match the browse-row defaults.
 */
export function getMajorStats(
  position: Position,
  subPosition: SubPosition | null | undefined,
  stats: PlayerBrowseStats,
): StatCell[] {
  const universal: StatCell[] = [
    { label: "Match Points", value: stats.points, decimals: 1 },
    { label: "Goals", value: stats.goals },
    { label: "Assists", value: stats.assists },
  ]
  switch (position) {
    case "GK":
      return [
        ...universal,
        { label: "Saves", value: stats.saves },
        { label: "Clean Sheets", value: stats.cleanSheets },
        { label: "Goals Conc", value: stats.goalsConceded },
      ]
    case "DEF":
      return [
        ...universal,
        { label: "Tackles", value: stats.tackles },
        { label: "Interceptions", value: stats.interceptions },
        { label: "Clearances", value: stats.clearances },
      ]
    case "MID":
      switch (subPosition) {
        case "DM":
          return [
            ...universal,
            { label: "Tackles", value: stats.tackles },
            { label: "Interceptions", value: stats.interceptions },
            { label: "Pass %", value: stats.passCompletionPct, decimals: 1 },
          ]
        case "AM":
        case "CM":
        default:
          return [
            ...universal,
            { label: "Key Passes", value: stats.keyPasses },
            { label: "Chances Created", value: stats.chancesCreated },
            { label: "Pass %", value: stats.passCompletionPct, decimals: 1 },
          ]
      }
    case "FWD":
    default:
      return [
        ...universal,
        { label: "Shots on Target", value: stats.shotsOnTarget },
        { label: "Key Passes", value: stats.keyPasses },
        { label: "Pass %", value: stats.passCompletionPct, decimals: 1 },
      ]
  }
}
