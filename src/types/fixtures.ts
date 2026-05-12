// Fixtures-page domain types.
//
// A "tournament" here is whatever's currently being shown on /fixtures —
// WC '22 reference today, mock-tourney once we stand it up, practice
// tourney after squad reset, real WC '26 once the official window opens.
// The page is data-driven from these types so the UI doesn't change as
// the source flips between cached JSON and the live provider.

export type MatchStage = "group" | "r32" | "r16" | "qf" | "sf" | "3rd" | "final"
export type MatchStatus = "scheduled" | "live" | "ft" | "ht" | "postponed" | "cancelled"
export type TournamentPhase = "group" | "knockout"

// Granular tournament-state phase mirrors tournament_state.phase in the
// DB (migration 025 CHECK constraint). The Tournament shape carries it
// directly so the Fixtures page chip can show "R32 IN PROGRESS" etc.
// instead of collapsing to "KNOCKOUTS". Backward-compatible with the
// older bundle which only knew about the two-state coarse model.
export type TournamentStatePhase =
  | "pre-start" | "group" | "ro32" | "ro16" | "qf" | "sf" | "final" | "complete"

export interface Tournament {
  id: string
  name: string                   // "FIFA World Cup 2022"
  shortName: string              // "World Cup '22" — header chip
  startDate: string              // ISO date
  endDate: string                // ISO date
  season: string                 // "2022"
  phase: TournamentPhase | "complete" | "pre" | TournamentStatePhase
  groupStageMatchdays: number    // 3 for WC, varies for others
  /** ISO datetime when the next thing (practice T1 MD1, real WC MD1)
   *  kicks off. Used by the Fixtures countdown band. Null when the
   *  tournament is already in progress or the start anchor isn't
   *  known. */
  nextKickoffAt?: string | null
}

export interface TeamRef {
  code: string                   // 3-letter FIFA ABV: "ARG", "FRA", "ENG"
  name: string                   // "Argentina"
  flag?: string                  // optional path or emoji
}

export interface Group {
  id: string                     // "A", "B", ...
  teams: string[]                // team codes ordered by current standing
}

export interface MatchFixture {
  id: string                     // stable across data sources
  stage: MatchStage
  group?: string                 // present if stage === "group"
  matchday: number               // 1..N for group, then continues for knockout
  date: string                   // ISO date — match local date in tournament TZ
  kickoffUtc: string             // ISO datetime — live polling reference
  homeCode: string
  awayCode: string
  homeScore: number | null
  awayScore: number | null
  homeShootoutScore?: number | null
  awayShootoutScore?: number | null
  status: MatchStatus
  minute?: number                // populated only when status === "live"
  venue?: string
}

export interface GroupStanding {
  group: string
  teamCode: string
  played: number
  won: number
  drawn: number
  lost: number
  goalsFor: number
  goalsAgainst: number
  goalDiff: number
  points: number
}

// Knockout bracket node — children point at the source matches that
// feed this slot. The first round (R16 for WC '22, R32 for WC '26) has
// no children. Final node has children = both semifinals.
export interface KnockoutNode {
  matchId: string                // joins back to MatchFixture.id
  stage: MatchStage              // "r16" | "qf" | "sf" | "3rd" | "final"
  feedFromMatchIds: [string?, string?]
}

export interface TournamentBundle {
  tournament: Tournament
  teams: TeamRef[]
  groups: Group[]
  matches: MatchFixture[]
  bracket: KnockoutNode[]
}
