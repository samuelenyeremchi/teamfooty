// Real WC '26 draw + group-stage fixtures snapshot.
//
// Source: API-Football v3 (league=1, season=2026), captured
// 2026-05-12. Raw responses persisted at tmp/api-football/.
//
// The draw was held December 2025 and is final — 48 qualifiers,
// 12 groups of 4. This file is the single source of truth for the
// practice tournament engine and the foundation of the real-WC
// bundle. Once real WC starts (June 11), the live engine ingests
// fixtures via the API-Football provider; group structure stays the
// same as below, knockout pairings get populated by the API once
// group results determine seedings.
//
// CODE SYSTEM: this file uses FIFA TLAs (ARG, BRA, ESP, …)
// internally. Translation to ISO alpha-2 (for flag rendering, seed
// lookup) flows through fifa-codes.ts. Translation to/from the
// API-Football side flows through API_TEAM_MAP below.
//
// API-Football's `team.code` field is unreliable — it ships
// duplicates (IRA for Iran AND Iraq, AUS for Australia AND
// Austria) and partially-wrong codes (SPA, JAP, NET, BOS). We key
// off the numeric `team.id` instead.

// ============================================================
// API-Football team.id → canonical FIFA TLA + ISO + display name.
// 48 entries — every WC '26 qualifier.
// ============================================================

export interface ApiTeamRow {
  fifa: string
  iso: string
  name: string
}

export const API_TEAM_MAP: Record<number, ApiTeamRow> = {
     1: { fifa: "BEL", iso: "BE",     name: "Belgium" },
     2: { fifa: "FRA", iso: "FR",     name: "France" },
     3: { fifa: "CRO", iso: "HR",     name: "Croatia" },
     5: { fifa: "SWE", iso: "SE",     name: "Sweden" },
     6: { fifa: "BRA", iso: "BR",     name: "Brazil" },
     7: { fifa: "URU", iso: "UY",     name: "Uruguay" },
     8: { fifa: "COL", iso: "CO",     name: "Colombia" },
     9: { fifa: "ESP", iso: "ES",     name: "Spain" },
    10: { fifa: "ENG", iso: "GB-ENG", name: "England" },
    11: { fifa: "PAN", iso: "PA",     name: "Panama" },
    12: { fifa: "JPN", iso: "JP",     name: "Japan" },
    13: { fifa: "SEN", iso: "SN",     name: "Senegal" },
    15: { fifa: "SUI", iso: "CH",     name: "Switzerland" },
    16: { fifa: "MEX", iso: "MX",     name: "Mexico" },
    17: { fifa: "KOR", iso: "KR",     name: "South Korea" },
    20: { fifa: "AUS", iso: "AU",     name: "Australia" },
    22: { fifa: "IRN", iso: "IR",     name: "Iran" },
    23: { fifa: "KSA", iso: "SA",     name: "Saudi Arabia" },
    25: { fifa: "GER", iso: "DE",     name: "Germany" },
    26: { fifa: "ARG", iso: "AR",     name: "Argentina" },
    27: { fifa: "POR", iso: "PT",     name: "Portugal" },
    28: { fifa: "TUN", iso: "TN",     name: "Tunisia" },
    31: { fifa: "MAR", iso: "MA",     name: "Morocco" },
    32: { fifa: "EGY", iso: "EG",     name: "Egypt" },
   770: { fifa: "CZE", iso: "CZ",     name: "Czech Republic" },
   775: { fifa: "AUT", iso: "AT",     name: "Austria" },
   777: { fifa: "TUR", iso: "TR",     name: "Türkiye" },
  1090: { fifa: "NOR", iso: "NO",     name: "Norway" },
  1108: { fifa: "SCO", iso: "GB-SCT", name: "Scotland" },
  1113: { fifa: "BIH", iso: "BA",     name: "Bosnia & Herzegovina" },
  1118: { fifa: "NED", iso: "NL",     name: "Netherlands" },
  1501: { fifa: "CIV", iso: "CI",     name: "Ivory Coast" },
  1504: { fifa: "GHA", iso: "GH",     name: "Ghana" },
  1508: { fifa: "COD", iso: "CD",     name: "Congo DR" },
  1531: { fifa: "RSA", iso: "ZA",     name: "South Africa" },
  1532: { fifa: "ALG", iso: "DZ",     name: "Algeria" },
  1533: { fifa: "CPV", iso: "CV",     name: "Cape Verde Islands" },
  1548: { fifa: "JOR", iso: "JO",     name: "Jordan" },
  1567: { fifa: "IRQ", iso: "IQ",     name: "Iraq" },
  1568: { fifa: "UZB", iso: "UZ",     name: "Uzbekistan" },
  1569: { fifa: "QAT", iso: "QA",     name: "Qatar" },
  2380: { fifa: "PAR", iso: "PY",     name: "Paraguay" },
  2382: { fifa: "ECU", iso: "EC",     name: "Ecuador" },
  2384: { fifa: "USA", iso: "US",     name: "USA" },
  2386: { fifa: "HAI", iso: "HT",     name: "Haiti" },
  4673: { fifa: "NZL", iso: "NZ",     name: "New Zealand" },
  5529: { fifa: "CAN", iso: "CA",     name: "Canada" },
  5530: { fifa: "CUW", iso: "CW",     name: "Curaçao" },
}

// Reverse lookups built once at module load.
const FIFA_TO_API_ID: Record<string, number> = (() => {
  const acc: Record<string, number> = {}
  for (const [idStr, row] of Object.entries(API_TEAM_MAP)) acc[row.fifa] = Number(idStr)
  return acc
})()

const ISO_TO_API_ID: Record<string, number> = (() => {
  const acc: Record<string, number> = {}
  for (const [idStr, row] of Object.entries(API_TEAM_MAP)) acc[row.iso] = Number(idStr)
  return acc
})()

/** Resolve an API-Football team.id to its FIFA TLA. Returns null
 *  if the id isn't a WC '26 qualifier. */
export function apiIdToFifa(apiId: number): string | null {
  return API_TEAM_MAP[apiId]?.fifa ?? null
}

/** Resolve a FIFA TLA back to the API-Football team.id. Needed by
 *  the live provider when seeded fixtures arrive keyed on FIFA but
 *  callers need to refetch detail by id. */
export function fifaToApiId(fifa: string): number | null {
  return FIFA_TO_API_ID[fifa] ?? null
}

/** Resolve seed `nationalityCode` (ISO alpha-2) to FIFA TLA via the
 *  team map. The seed's GB-ENG / GB-SCT subdivisions are stored in
 *  the iso field above, so this round-trips cleanly. */
export function isoToFifa(iso: string): string | null {
  const apiId = ISO_TO_API_ID[iso]
  if (apiId === undefined) return null
  return API_TEAM_MAP[apiId].fifa
}

/** Resolve a FIFA TLA to its display name. Used by the practice
 *  cron to populate match_scores.opponent_name + practice_matches
 *  metadata so UI surfaces (composite cards, match log) can render
 *  full nation names rather than three-letter codes. */
export function fifaToDisplayName(fifa: string): string | null {
  const apiId = FIFA_TO_API_ID[fifa]
  if (apiId === undefined) return null
  return API_TEAM_MAP[apiId].name
}

// ============================================================
// Group draw — 12 groups × 4 teams. Order within each group
// follows the FIFA draw position (pot order at the time of the
// draw), not alphabetical.
// ============================================================

export const WC26_GROUPS = {
  A: ["MEX", "RSA", "KOR", "CZE"],
  B: ["CAN", "BIH", "QAT", "SUI"],
  C: ["BRA", "MAR", "HAI", "SCO"],
  D: ["USA", "PAR", "AUS", "TUR"],
  E: ["GER", "CUW", "CIV", "ECU"],
  F: ["NED", "JPN", "SWE", "TUN"],
  G: ["BEL", "EGY", "IRN", "NZL"],
  H: ["ESP", "CPV", "KSA", "URU"],
  I: ["FRA", "SEN", "IRQ", "NOR"],
  J: ["ARG", "ALG", "AUT", "JOR"],
  K: ["POR", "COL", "UZB", "COD"],
  L: ["ENG", "CRO", "GHA", "PAN"],
} as const

export type GroupLetter = keyof typeof WC26_GROUPS

/** Inverse lookup: FIFA TLA → group letter. */
export const TEAM_TO_GROUP: Record<string, GroupLetter> = (() => {
  const acc: Record<string, GroupLetter> = {}
  for (const [letter, teams] of Object.entries(WC26_GROUPS)) {
    for (const t of teams) acc[t] = letter as GroupLetter
  }
  return acc
})()

// ============================================================
// Group-stage fixtures (72) — pairings from the official draw.
// `home`/`away` follow API-Football's published assignment; real
// WC kickoff dates omitted because the practice tournament uses
// PRACTICE_*_SCHEDULE below to override timing.
// ============================================================

export interface GroupFixture {
  group: GroupLetter
  matchday: 1 | 2 | 3
  home: string
  away: string
}

export const WC26_GROUP_FIXTURES: GroupFixture[] = [
  { group: "A", matchday: 1, home: "KOR", away: "CZE" },
  { group: "A", matchday: 1, home: "MEX", away: "RSA" },
  { group: "A", matchday: 2, home: "CZE", away: "RSA" },
  { group: "A", matchday: 2, home: "MEX", away: "KOR" },
  { group: "A", matchday: 3, home: "CZE", away: "MEX" },
  { group: "A", matchday: 3, home: "RSA", away: "KOR" },
  { group: "B", matchday: 1, home: "CAN", away: "BIH" },
  { group: "B", matchday: 1, home: "QAT", away: "SUI" },
  { group: "B", matchday: 2, home: "CAN", away: "QAT" },
  { group: "B", matchday: 2, home: "SUI", away: "BIH" },
  { group: "B", matchday: 3, home: "BIH", away: "QAT" },
  { group: "B", matchday: 3, home: "SUI", away: "CAN" },
  { group: "C", matchday: 1, home: "BRA", away: "MAR" },
  { group: "C", matchday: 1, home: "HAI", away: "SCO" },
  { group: "C", matchday: 2, home: "BRA", away: "HAI" },
  { group: "C", matchday: 2, home: "SCO", away: "MAR" },
  { group: "C", matchday: 3, home: "MAR", away: "HAI" },
  { group: "C", matchday: 3, home: "SCO", away: "BRA" },
  { group: "D", matchday: 1, home: "AUS", away: "TUR" },
  { group: "D", matchday: 1, home: "USA", away: "PAR" },
  { group: "D", matchday: 2, home: "TUR", away: "PAR" },
  { group: "D", matchday: 2, home: "USA", away: "AUS" },
  { group: "D", matchday: 3, home: "PAR", away: "AUS" },
  { group: "D", matchday: 3, home: "TUR", away: "USA" },
  { group: "E", matchday: 1, home: "CIV", away: "ECU" },
  { group: "E", matchday: 1, home: "GER", away: "CUW" },
  { group: "E", matchday: 2, home: "ECU", away: "CUW" },
  { group: "E", matchday: 2, home: "GER", away: "CIV" },
  { group: "E", matchday: 3, home: "CUW", away: "CIV" },
  { group: "E", matchday: 3, home: "ECU", away: "GER" },
  { group: "F", matchday: 1, home: "NED", away: "JPN" },
  { group: "F", matchday: 1, home: "SWE", away: "TUN" },
  { group: "F", matchday: 2, home: "NED", away: "SWE" },
  { group: "F", matchday: 2, home: "TUN", away: "JPN" },
  { group: "F", matchday: 3, home: "JPN", away: "SWE" },
  { group: "F", matchday: 3, home: "TUN", away: "NED" },
  { group: "G", matchday: 1, home: "BEL", away: "EGY" },
  { group: "G", matchday: 1, home: "IRN", away: "NZL" },
  { group: "G", matchday: 2, home: "BEL", away: "IRN" },
  { group: "G", matchday: 2, home: "NZL", away: "EGY" },
  { group: "G", matchday: 3, home: "EGY", away: "IRN" },
  { group: "G", matchday: 3, home: "NZL", away: "BEL" },
  { group: "H", matchday: 1, home: "ESP", away: "CPV" },
  { group: "H", matchday: 1, home: "KSA", away: "URU" },
  { group: "H", matchday: 2, home: "ESP", away: "KSA" },
  { group: "H", matchday: 2, home: "URU", away: "CPV" },
  { group: "H", matchday: 3, home: "CPV", away: "KSA" },
  { group: "H", matchday: 3, home: "URU", away: "ESP" },
  { group: "I", matchday: 1, home: "FRA", away: "SEN" },
  { group: "I", matchday: 1, home: "IRQ", away: "NOR" },
  { group: "I", matchday: 2, home: "FRA", away: "IRQ" },
  { group: "I", matchday: 2, home: "NOR", away: "SEN" },
  { group: "I", matchday: 3, home: "NOR", away: "FRA" },
  { group: "I", matchday: 3, home: "SEN", away: "IRQ" },
  { group: "J", matchday: 1, home: "ARG", away: "ALG" },
  { group: "J", matchday: 1, home: "AUT", away: "JOR" },
  { group: "J", matchday: 2, home: "ARG", away: "AUT" },
  { group: "J", matchday: 2, home: "JOR", away: "ALG" },
  { group: "J", matchday: 3, home: "ALG", away: "AUT" },
  { group: "J", matchday: 3, home: "JOR", away: "ARG" },
  { group: "K", matchday: 1, home: "POR", away: "COD" },
  { group: "K", matchday: 1, home: "UZB", away: "COL" },
  { group: "K", matchday: 2, home: "COL", away: "COD" },
  { group: "K", matchday: 2, home: "POR", away: "UZB" },
  { group: "K", matchday: 3, home: "COD", away: "UZB" },
  { group: "K", matchday: 3, home: "COL", away: "POR" },
  { group: "L", matchday: 1, home: "ENG", away: "CRO" },
  { group: "L", matchday: 1, home: "GHA", away: "PAN" },
  { group: "L", matchday: 2, home: "ENG", away: "GHA" },
  { group: "L", matchday: 2, home: "PAN", away: "CRO" },
  { group: "L", matchday: 3, home: "CRO", away: "GHA" },
  { group: "L", matchday: 3, home: "PAN", away: "ENG" },
]

// ============================================================
// Practice tournament schedule.
//
// 9 matchdays compressed into 9 calendar days, one per day:
//   MD1..MD3        group stage   — 24 matches each, 4 windows
//   R32 (MD4)       knockout      — 16 matches, 4 windows
//   R16 (MD5)       knockout      — 8 matches, 4 windows
//   QF  (MD6)       knockout      — 4 matches, 4 windows
//   SF  (MD7)       knockout      — 2 matches, 2 windows
//   3rd (MD8)       knockout      — 1 match, 1 window
//   F   (MD9)       knockout      — 1 match, 1 window
//
// Kickoff windows are 12 / 15 / 18 / 21 UTC. Picks lock 1h before
// the first window of each matchday (so 11:00 UTC for MD1).
//
// Two runs total. T1 starts 2026-05-16 (4 days from initial-build
// date 2026-05-12). T2 is scheduled separately via shiftSchedule()
// once the operator picks a start date.
// ============================================================

export interface MatchdayConfig {
  matchday: number          // 1-9
  stage: "group" | "knockout"
  label: string             // "MD1" | "MD2" | "MD3" | "R32" | "R16" | "QF" | "SF" | "3rd" | "F"
  date: string              // YYYY-MM-DD (UTC)
  windowsUtc: number[]      // kickoff hours
  matchCount: number        // total matches on this matchday
}

export const PRACTICE_T1_SCHEDULE: MatchdayConfig[] = [
  { matchday: 1, stage: "group",    label: "MD1", date: "2026-05-16", windowsUtc: [12, 15, 18, 21], matchCount: 24 },
  { matchday: 2, stage: "group",    label: "MD2", date: "2026-05-17", windowsUtc: [12, 15, 18, 21], matchCount: 24 },
  { matchday: 3, stage: "group",    label: "MD3", date: "2026-05-18", windowsUtc: [12, 15, 18, 21], matchCount: 24 },
  { matchday: 4, stage: "knockout", label: "R32", date: "2026-05-19", windowsUtc: [12, 15, 18, 21], matchCount: 16 },
  { matchday: 5, stage: "knockout", label: "R16", date: "2026-05-20", windowsUtc: [12, 15, 18, 21], matchCount: 8 },
  { matchday: 6, stage: "knockout", label: "QF",  date: "2026-05-21", windowsUtc: [12, 15, 18, 21], matchCount: 4 },
  { matchday: 7, stage: "knockout", label: "SF",  date: "2026-05-22", windowsUtc: [18, 21],         matchCount: 2 },
  { matchday: 8, stage: "knockout", label: "3rd", date: "2026-05-23", windowsUtc: [18],             matchCount: 1 },
  { matchday: 9, stage: "knockout", label: "F",   date: "2026-05-24", windowsUtc: [18],             matchCount: 1 },
]

// ============================================================
// Schedule helpers
// ============================================================

/** Kickoff timestamp for the Nth match (0-indexed) on a matchday.
 *  Matches are distributed in equal blocks across windows: with 24
 *  matches and 4 windows, matches 0-5 fire at window 0, 6-11 at
 *  window 1, etc. The last window absorbs any remainder. */
export function kickoffForMatch(config: MatchdayConfig, matchIndex: number): Date {
  const matchesPerWindow = Math.ceil(config.matchCount / config.windowsUtc.length)
  const windowIdx = Math.min(
    Math.floor(matchIndex / matchesPerWindow),
    config.windowsUtc.length - 1,
  )
  const hour = config.windowsUtc[windowIdx]
  return new Date(`${config.date}T${String(hour).padStart(2, "0")}:00:00Z`)
}

/** Picks lock = 1h before the first kickoff window of the matchday.
 *  Mirrors the real-WC lock semantics (lock 1h before MD's first
 *  fixture). */
export function pickLockForMatchday(config: MatchdayConfig): Date {
  const firstHour = config.windowsUtc[0]
  const date = new Date(`${config.date}T${String(firstHour).padStart(2, "0")}:00:00Z`)
  date.setUTCHours(date.getUTCHours() - 1)
  return date
}

/** Produce a schedule shifted forward by N days. Used to build T2
 *  off the T1 baseline once the operator picks a T2 start date. */
export function shiftSchedule(base: MatchdayConfig[], daysOffset: number): MatchdayConfig[] {
  return base.map((c) => ({ ...c, date: addDays(c.date, daysOffset) }))
}

function addDays(yyyyMmDd: string, days: number): string {
  const d = new Date(`${yyyyMmDd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Convenience: list every team's FIFA TLA. */
export const ALL_QUALIFIER_TLAS: readonly string[] = (() => {
  const set = new Set<string>()
  for (const row of Object.values(API_TEAM_MAP)) set.add(row.fifa)
  return Object.freeze(Array.from(set).sort())
})()
