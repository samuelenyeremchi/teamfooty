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
        { label: "Points", value: stats.points, decimals: 1 },
      ]
    case "CM":
    case "LM":
    case "RM":
      // Wide mids (LM/RM) judged the same as a CM — chance creators.
      return [
        { label: "Chances Created", value: stats.chancesCreated },
        { label: "Key Passes", value: stats.keyPasses },
        { label: "Points", value: stats.points, decimals: 1 },
      ]
    case "DM":
      return [
        { label: "Tackles", value: stats.tackles },
        { label: "Interceptions", value: stats.interceptions },
        { label: "Points", value: stats.points, decimals: 1 },
      ]
    default:
      return [
        { label: "Goals", value: stats.goals },
        { label: "Assists", value: stats.assists },
        { label: "Points", value: stats.points, decimals: 1 },
      ]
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
        { label: "Points", value: stats.points, decimals: 1 },
      ]
    case "DEF":
      return [
        { label: "Tackles", value: stats.tackles },
        { label: "Interceptions", value: stats.interceptions },
        { label: "Points", value: stats.points, decimals: 1 },
      ]
    case "MID":
      return midCells(subPosition, stats)
    case "FWD":
    default:
      return [
        { label: "Goals", value: stats.goals },
        { label: "Assists", value: stats.assists },
        { label: "Points", value: stats.points, decimals: 1 },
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
  const pointsCell: StatCell = { label: "Points", value: stats.points, decimals: 1 }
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
      return [
        { label: "Goals", value: stats.goals },
        { label: "Shots", value: stats.shotAttempts },           // scaffold
        { label: "On Target", value: stats.shotsOnTarget },
      ]
    case "assists":
      return [
        { label: "Assists", value: stats.assists },
        { label: "Chances Created", value: stats.chancesCreated },
        { label: "Key Passes", value: stats.keyPasses },
      ]
    case "defense":
      return [
        { label: "Tackles", value: stats.tackles },
        { label: "Interceptions", value: stats.interceptions },
        { label: "Recoveries", value: stats.recoveries },         // scaffold; clearances available as fallback
      ]
    case "cards":
      return [
        { label: "Fouls", value: stats.foulsMade },               // scaffold
        { label: "Yellows", value: stats.yellowCards },
        { label: "Reds", value: stats.redCards },
      ]
    case "saves":
      return [
        { label: "Saves", value: stats.saves },
        { label: "Clean Sheets", value: stats.cleanSheets },
        { label: "Goals Conc", value: stats.goalsConceded },
      ]
    case "passing":
      // Renamed from "chances-created". The axis is about ball
      // distribution / progression — pass completion is the primary
      // indicator, then key passes (passes leading directly to a
      // shot), then assists (completed killer balls).
      return [
        { label: "Pass %", value: stats.passCompletionPct, decimals: 1 },
        { label: "Key Passes", value: stats.keyPasses },
        { label: "Assists", value: stats.assists },
      ]
    case "setpieces":
      // Set-piece breakdown isn't tracked yet — both spGoals and
      // spAssists are scaffold fields (render 0 until the data
      // feed lands). Chances created is the closest live stat
      // that correlates.
      return [
        { label: "SP Goals", value: stats.spGoals },              // scaffold
        { label: "SP Assists", value: stats.spAssists },          // scaffold
        { label: "Chances Created", value: stats.chancesCreated },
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
    { label: "Points", value: stats.points, decimals: 1 },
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
