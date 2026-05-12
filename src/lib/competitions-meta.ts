// Single source of truth for WC competition metadata.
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
  name: string                // "Vicente's Patience"
  shortName: string           // "Vicente's"
  subtitle: string            // displayed under the comp dropdown title
  kind: CompKind
  /** Number of starter slots for this comp's pick UI. Vicente's reads
   *  starters from the formation system, not this field — value is
   *  set to 0 for lineup comps. */
  starterSlots: number
  benchSlots: number
  /** Restrict picks to this position. Null = open to any position. */
  positionLock: "GK" | null
  /** True for the 6 active WC competitions, false for placeholder
   *  competitions (Juninho's Gambit, Luka's Lenses) deferred to
   *  Season 26/27. UI hides inactive comps. */
  isActive: boolean
}

const WC_COMPETITIONS: CompMeta[] = [
  {
    id: "wc2026-vicentes",
    name: "Vicente's Patience",
    shortName: "Vicente's",
    subtitle: "Pick 8 starters, set captain, lock 1h before kickoff",
    kind: "lineup",
    starterSlots: 0,  // formation-driven
    benchSlots: 3,
    positionLock: null,
    isActive: true,
  },
  {
    id: "wc2026-cristianos",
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
    id: "wc2026-lionels",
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
    id: "wc2026-lukas",
    name: "Luka's Lenses",
    shortName: "Luka's",
    subtitle: "Chance-creator scoring — launches Season 26/27",
    kind: "stat",
    starterSlots: 3,
    benchSlots: 2,
    positionLock: null,
    isActive: false,
  },
  {
    id: "wc2026-ngolos",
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
    id: "wc2026-thibauts",
    name: "Thibaut's Wall",
    shortName: "Thibaut's",
    subtitle: "Pick 2 busy goalkeepers, swap until 1h before kickoff",
    kind: "stat",
    starterSlots: 2,
    benchSlots: 1,
    positionLock: "GK",
    isActive: true,
  },
  {
    id: "wc2026-juninhos",
    name: "Juninho's Gambit",
    shortName: "Juninho's",
    subtitle: "Set-piece scoring — launches Season 26/27",
    kind: "stat",
    starterSlots: 3,
    benchSlots: 2,
    positionLock: null,
    isActive: false,
  },
  {
    id: "wc2026-sergios",
    name: "Sergio's Gamble",
    shortName: "Sergio's",
    subtitle: "Pick 3 card-magnet defenders, swap until 1h before kickoff",
    kind: "stat",
    starterSlots: 3,
    benchSlots: 2,
    positionLock: null,
    isActive: true,
  },
]

export const ACTIVE_COMPETITIONS = WC_COMPETITIONS.filter((c) => c.isActive)

export function getCompMeta(competitionId: string): CompMeta | null {
  return WC_COMPETITIONS.find((c) => c.id === competitionId) ?? null
}

export const DEFAULT_COMP_ID = "wc2026-vicentes" as const

/**
 * Two-letter abbreviation for a competition, formatted as the
 * sticker-style "<X>'s <Y>" — used on the wax-seal badge that lives
 * on top of the gold reward pack so winners see the comp they won
 * the pack from at a glance ("V's P top 10", "T's W winner").
 *
 * Derived from `name` rather than maintained as a separate field so
 * adding a new comp doesn't require a second source of truth. All
 * current comp names follow the "Person's Noun" pattern; if a future
 * comp deviates (e.g. a single-word name) the helper falls back to
 * the comp's `shortName`.
 */
export function compAbbrev(competitionId: string): string {
  const meta = getCompMeta(competitionId)
  if (!meta) return "WC"
  const parts = meta.name.split(" ")
  if (parts.length < 2) return meta.shortName
  // "Vicente's" → "V"
  const firstInitial = parts[0].split("'")[0].slice(0, 1).toUpperCase()
  // "Patience" → "P"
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
 * Vicente's reuses --brand under the hood (the lineup comp keeps the
 * canonical brand identity). Juninho's + Luka's are muted greys
 * during WC because they're placeholder comps and shouldn't draw
 * attention until they activate post-WC.
 */
export function compAccent(competitionId: string): string {
  switch (competitionId) {
    case "wc2026-vicentes":   return "var(--c-vicentes)"
    case "wc2026-cristianos": return "var(--c-cristianos)"
    case "wc2026-lionels":    return "var(--c-lionels)"
    case "wc2026-lukas":      return "var(--c-lukas)"
    case "wc2026-ngolos":     return "var(--c-ngolos)"
    case "wc2026-thibauts":   return "var(--c-thibauts)"
    case "wc2026-juninhos":   return "var(--c-juninhos)"
    case "wc2026-sergios":    return "var(--c-sergios)"
    default:                  return "var(--brand)"
  }
}
