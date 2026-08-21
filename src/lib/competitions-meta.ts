// Single source of truth for competition metadata.
//
// Server + client both consume — pure module with no DB calls.
// The competitions table on the server is the source of record for
// the runtime list (for is_active flips post-WC, future S26/27 comps,
// etc.); this constants file is the canonical mapping for the WC
// launch lineup and saves on round-trip API calls when the UI just
// needs static info (display name, subtitle, slot shape).

type CompKind = "lineup" | "stat"

export interface CompMeta {
  id: string
  name: string                // "Pep's Madness"
  shortName: string           // "Pep's"
  subtitle: string            // displayed under the comp dropdown title
  kind: CompKind
  /** Number of starter slots for this comp's pick UI. Lineup comps
   *  read starters from the formation system, not this field, so the
   *  value is 0 for them. */
  starterSlots: number
  benchSlots: number
  /** Restrict picks to this position. Null = open to any position. */
  positionLock: "GK" | null
  /** True for the 6 live competitions, false for parked ones. UI
   *  hides inactive comps. */
  isActive: boolean
}

const COMPETITIONS: CompMeta[] = [
  {
    id: "s2627-peps",
    name: "Pep's Madness",
    shortName: "Pep's",
    subtitle: "Pick 8 starters, set captain, lock 1h before kickoff",
    kind: "lineup",
    starterSlots: 0,  // formation-driven
    benchSlots: 3,
    positionLock: null,
    isActive: true,
  },
  {
    id: "s2627-carlos",
    name: "Carlo's Stoicism",
    shortName: "Carlo's",
    subtitle: "Same lineup format, played over the Champions League",
    kind: "lineup",
    starterSlots: 0,  // formation-driven
    benchSlots: 3,
    positionLock: null,
    isActive: true,
  },
  {
    id: "s2627-cristianos",
    name: "Cristiano's Verdict",
    shortName: "Cristiano's",
    subtitle: "Pick 3 best goalscorers, swap until 1h before kickoff",
    kind: "stat",
    starterSlots: 3,
    benchSlots: 2,
    positionLock: null,
    isActive: true,
  },
  {
    id: "s2627-lionels",
    name: "Lionel's Needle",
    shortName: "Lionel's",
    subtitle: "Pick 3 best assisters, swap until 1h before kickoff",
    kind: "stat",
    starterSlots: 3,
    benchSlots: 2,
    positionLock: null,
    isActive: true,
  },
  {
    id: "s2627-ngolos",
    name: "Ngolo's Shield",
    shortName: "Ngolo's",
    subtitle: "Pick 3 best defenders, swap until 1h before kickoff",
    kind: "stat",
    starterSlots: 3,
    benchSlots: 2,
    positionLock: null,
    isActive: true,
  },
  {
    id: "s2627-thibauts",
    name: "Thibaut's Wall",
    shortName: "Thibaut's",
    subtitle: "Pick 2 busy goalkeepers, swap until 1h before kickoff",
    kind: "stat",
    starterSlots: 2,
    benchSlots: 1,
    positionLock: "GK",
    isActive: true,
  },

  // ── Parked ──
  //
  // Kept as inactive entries rather than deleted so the ids, names and
  // slot shapes survive. See docs/REBUILD_S2627.md for why each is
  // parked and what reviving it would cost.

  {
    // Fully built — scorer, spec coverage, DB rounds. Deactivating is
    // a config flip, so reviving it is close to free.
    id: "s2627-sergios",
    name: "Sergio's Gamble",
    shortName: "Sergio's",
    subtitle: "Card-magnet scoring — parked",
    kind: "stat",
    starterSlots: 3,
    benchSlots: 2,
    positionLock: null,
    isActive: false,
  },
  {
    // Retired for a data reason, not a scope one: it needed Opta-only
    // big-chance data the API tier doesn't expose. Reviving means
    // securing that data or redefining the comp.
    id: "s2627-lukas",
    name: "Luka's Lenses",
    shortName: "Luka's",
    subtitle: "Chance-creator scoring — parked",
    kind: "stat",
    starterSlots: 3,
    benchSlots: 2,
    positionLock: null,
    isActive: false,
  },
  {
    // Never built past the name — no scorer, no defined stat line.
    id: "s2627-juninhos",
    name: "Juninho's Gambit",
    shortName: "Juninho's",
    subtitle: "Set-piece scoring — parked",
    kind: "stat",
    starterSlots: 3,
    benchSlots: 2,
    positionLock: null,
    isActive: false,
  },
]

export const ACTIVE_COMPETITIONS = COMPETITIONS.filter((c) => c.isActive)

export function getCompMeta(competitionId: string): CompMeta | null {
  return COMPETITIONS.find((c) => c.id === competitionId) ?? null
}

export const DEFAULT_COMP_ID = "s2627-peps" as const

/**
 * Two-letter abbreviation for a competition, formatted as the
 * sticker-style "<X>'s <Y>" — used on the wax-seal badge that lives
 * on top of the gold reward pack so winners see the comp they won
 * the pack from at a glance ("P's M top 10", "T's W winner").
 *
 * Derived from `name` rather than maintained as a separate field so
 * adding a new comp doesn't require a second source of truth. All
 * current comp names follow the "Person's Noun" pattern; if a future
 * comp deviates (e.g. a single-word name) the helper falls back to
 * the comp's `shortName`.
 */
export function compAbbrev(competitionId: string): string {
  const meta = getCompMeta(competitionId)
  if (!meta) return "?"
  const parts = meta.name.split(" ")
  if (parts.length < 2) return meta.shortName
  // "Pep's" → "P"
  const firstInitial = parts[0].split("'")[0].slice(0, 1).toUpperCase()
  // "Madness" → "M"
  const secondInitial = parts[1].slice(0, 1).toUpperCase()
  return `${firstInitial}'s ${secondInitial}`
}

/**
 * Resolve the per-comp accent CSS variable for a competition. Returns
 * a `var(--c-*)` string suitable for inline styles, theme-aware via
 * the underlying CSS custom property (dark vs light variants live in
 * src/app/globals.css under the `--c-*` token group).
 *
 * Used by per-comp UI surfaces — pitch lighting wash, scoreboard
 * chrome border, settlement-receipt side stripes, mini-card frames
 * scoped to a comp. Falls back to `--brand` for unknown ids so
 * consumers can pass through a string they're not 100% sure about
 * without lighting up the wrong colour.
 *
 * Pep's reuses --brand under the hood (the flagship lineup comp keeps
 * the canonical brand identity). Parked comps are muted greys so they
 * don't draw attention while inactive.
 */
export function compAccent(competitionId: string): string {
  switch (competitionId) {
    case "s2627-peps":        return "var(--c-peps)"
    case "s2627-carlos":      return "var(--c-carlos)"
    case "s2627-cristianos":  return "var(--c-cristianos)"
    case "s2627-lionels":     return "var(--c-lionels)"
    case "s2627-ngolos":      return "var(--c-ngolos)"
    case "s2627-thibauts":    return "var(--c-thibauts)"
    case "s2627-sergios":     return "var(--c-sergios)"
    case "s2627-lukas":       return "var(--c-lukas)"
    case "s2627-juninhos":    return "var(--c-juninhos)"
    default:                  return "var(--brand)"
  }
}

/**
 * Display label for a round number.
 *
 * A round is a gameweek. This used to map 4→"R32", 5→"R16", 6→"QF",
 * 7→"SF", 8→"F" and fall back to `MD${n}`, which against gameweek
 * numbers rendered a season as `MD1 MD2 MD3 R32 R16 QF SF F MD9 MD10…`
 * — a knockout bracket spliced into the middle of a league season. It
 * read as data corruption because it was.
 *
 * The authoritative label lives on `competition_rounds.round_label` and
 * should be preferred wherever a round row is to hand. This is the
 * fallback for surfaces that only have a number.
 */
export function roundLabel(roundNumber: number): string {
  return `GW${roundNumber}`
}
