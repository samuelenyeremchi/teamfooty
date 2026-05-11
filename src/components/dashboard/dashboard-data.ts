// Reference data + helpers for the dashboard rails. Lives in a sibling
// module so the main Dashboard component can stay focused on state +
// composition; the lookup tables don't belong in the same file as the
// useState/useEffect tangle.
//
// Consumers:
//   - dashboard.tsx (rails wired to the Top Rated dropdown)
//   - top-rated-rail.tsx (renders the rail itself)
//   - top-rated-piece.tsx (renders a single tile)

import { ALL_PLAYERS } from "@/data/players"
import type { Position, PlayerRank } from "@/types"

// ---- "In form" featured strip --------------------------------------------
//
// Cleared pre-tournament — the dashboard renders an empty state ("Opens
// at first matchday") until the practice tournament cron writes real
// last-round scores. When that lands the rail will source from a
// backend route (/api/players/in-form or similar) ordered by
// last-round comp points. Importing ALL_PLAYERS just to show static
// "top-rated" mockups was misleading users into thinking the data
// was live.

export const FEATURED_PLAYERS: typeof ALL_PLAYERS = []

// ---- Top Rated axis registry ---------------------------------------------
//
// Each axis is one stat category. Drops Points (covered by In Form This
// Week) and the comp suffixes; the dropdown shows just the stat name.

export type TopRatedAxis = "goals" | "assists" | "saves" | "cards" | "setpiece" | "defense" | "passing"

// Maps a Top Rated axis to the marketplace sort key used by the View
// All link. Always pairs with the "last-round" period so the user lands
// on a market sorted by last-round performance for the chosen stat.
export const TOP_RATED_TO_SORT: Record<TopRatedAxis, string> = {
  goals: "goals-last-round",
  assists: "assists-last-round",
  saves: "saves-last-round",
  cards: "cards-last-round",
  setpiece: "setpieces-last-round",
  defense: "defense-last-round",
  passing: "chances-created-last-round",
}

export const TOP_RATED_AXES: {
  key: TopRatedAxis
  label: string
  positionWeights: Record<Position, number>
}[] = [
  { key: "goals",    label: "GOALS",    positionWeights: { FWD: 1.0, MID: 0.7, DEF: 0.3, GK: 0.1 } },
  { key: "assists",  label: "ASSISTS",  positionWeights: { MID: 1.0, FWD: 0.9, DEF: 0.7, GK: 0.1 } },
  { key: "saves",    label: "SAVES",    positionWeights: { GK: 1.0, DEF: 0, MID: 0, FWD: 0 } },
  { key: "cards",    label: "CARDS",    positionWeights: { DEF: 1.0, MID: 0.9, FWD: 0.5, GK: 0.2 } },
  { key: "setpiece", label: "SETPIECE", positionWeights: { MID: 1.0, FWD: 0.7, DEF: 0.4, GK: 0.1 } },
  { key: "defense",  label: "DEFENSE",  positionWeights: { DEF: 1.0, MID: 0.8, FWD: 0.2, GK: 0.1 } },
  { key: "passing",  label: "PASSING",  positionWeights: { MID: 1.0, FWD: 0.8, DEF: 0.5, GK: 0.1 } },
]

// Cleared pre-tournament — rank-by-rating was misleading (no real
// per-axis stats existed). Returns empty so the rail shows its
// empty state until /api/players/top-stats (backend, reads
// competition_scores per axis) is wired. Argument retained so
// callers can pass it through without conditional logic.
export function topByAxis(_axis: TopRatedAxis): typeof ALL_PLAYERS {
  return []
}

// ---- Rank palette helpers -------------------------------------------------

export type RankTone = "wc" | "el" | "ft" | "sq"

// Rank → tone the rest of the file uses for chip backgrounds + text
// colour. Keeps the JSX tidy.
export function rankTone(rank: PlayerRank): RankTone {
  if (rank === "world-class") return "wc"
  if (rank === "elite") return "el"
  if (rank === "first-team") return "ft"
  return "sq"
}

// Inline CSS-variable lookups per rank — mono badges and list avatars
// reach for these via `style` so we don't spin up one class per rank.
export const rankBgVar: Record<RankTone, string> = {
  wc: "var(--rank-worldclass-soft)",
  el: "var(--rank-elite-soft)",
  ft: "var(--rank-firstteam-soft)",
  sq: "var(--rank-squad-soft)",
}
export const rankFgVar: Record<RankTone, string> = {
  wc: "var(--rank-worldclass)",
  el: "var(--rank-elite)",
  ft: "var(--rank-firstteam)",
  sq: "var(--rank-squad)",
}
