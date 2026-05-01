// Single source of truth for WC competition metadata.
//
// Server + client both consume — pure module with no DB calls.
// The competitions table on the server is the source of record for
// the runtime list (for is_active flips post-WC, future S26/27 comps,
// etc.); this constants file is the canonical mapping for the WC
// launch lineup and saves on round-trip API calls when the UI just
// needs static info (display name, subtitle, slot shape).

export type CompKind = "lineup" | "stat"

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
   *  competitions (Juninho's, Sergio's). UI hides inactive comps. */
  isActive: boolean
}

export const WC_COMPETITIONS: CompMeta[] = [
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
    subtitle: "Pick 3 best playmakers, swap until 1h before kickoff",
    kind: "stat",
    starterSlots: 3,
    benchSlots: 2,
    positionLock: null,
    isActive: true,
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
    subtitle: "Card scoring — launches Season 26/27",
    kind: "stat",
    starterSlots: 3,
    benchSlots: 2,
    positionLock: null,
    isActive: false,
  },
]

export const ACTIVE_COMPETITIONS = WC_COMPETITIONS.filter((c) => c.isActive)

export function getCompMeta(competitionId: string): CompMeta | null {
  return WC_COMPETITIONS.find((c) => c.id === competitionId) ?? null
}

export const DEFAULT_COMP_ID = "wc2026-vicentes" as const
