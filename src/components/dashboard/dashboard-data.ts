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
// Top World Class players sorted by static rating until live matchday-
// gain data is wired. Picks the top ten so the carousel feels populated
// even pre-tournament.

export const FEATURED_PLAYERS = ALL_PLAYERS.filter((p) => p.rank === "world-class")
  .sort((a, b) => b.rating - a.rating)
  .slice(0, 10)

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

// Pre-tournament fallback: rank by position-affinity × rating. Once
// paid-API stats land, swap to a backend-driven /api/players/featured
// endpoint that reads competition_scores per axis.
export function topByAxis(axis: TopRatedAxis): typeof ALL_PLAYERS {
  const cfg = TOP_RATED_AXES.find((a) => a.key === axis)
  if (!cfg) return []
  return [...ALL_PLAYERS]
    .map((p) => ({ p, score: p.rating * (cfg.positionWeights[p.position] ?? 0) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((entry) => entry.p)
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
