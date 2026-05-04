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

import type { Position } from "@/types"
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

function defaultByPosition(position: Position, stats: PlayerBrowseStats): StatCell[] {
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
// stats for the player's position. Same shape as defaultByPosition
// but with Points hoisted to the top of the cell list.
function pointsByPosition(position: Position, stats: PlayerBrowseStats): StatCell[] {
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
      return pointsByPosition(position, stats)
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
      return defaultByPosition(position, stats)
  }
}
