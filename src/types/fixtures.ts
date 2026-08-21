// Fixtures-page domain types.
//
// These used to describe a World Cup: groups, a knockout bracket,
// three-letter FIFA codes, standings tables. All of that is gone. A
// club season across five leagues has none of it — no groups to stand
// in, no bracket, and clubs that don't have FIFA codes.
//
// What it has instead is a gameweek: a week in which all five leagues
// play, which is the unit Pep's Madness and the stat comps score over.
// See src/lib/gameweeks.ts for why the calendar is built that way and
// why roughly a third of the season's weekends aren't gameweeks at all.

export type MatchStatus = "scheduled" | "live" | "ht" | "ft" | "postponed" | "cancelled"

export interface FixtureTeam {
  /** API-Football team id. Null for a fixture whose teams aren't
   *  confirmed yet — rare in a league, but a rescheduled tie can sit in
   *  that state briefly. */
  id: number | null
  name: string
  logo: string | null
}

export interface SeasonFixture {
  /** API-Football fixture id, as a string. */
  id: string
  gameweek: number
  leagueId: number
  /** Short league label — "EPL", "La Liga". */
  leagueName: string
  /** The matchday this league contributed to the gameweek. Worth
   *  showing: gameweek 7 being La Liga's MD9 and the Bundesliga's MD8
   *  is the visible consequence of equalization, and hiding it makes
   *  the calendar look wrong rather than deliberate. */
  matchday: number
  kickoffUtc: string
  home: FixtureTeam
  away: FixtureTeam
  homeGoals: number | null
  awayGoals: number | null
  status: MatchStatus
  /** Only meaningful while status is "live". */
  minute: number | null
}

export interface GameweekSummary {
  number: number
  /** Picks freeze here. */
  lockAt: string
  firstKickoffUtc: string
  /** Latest kickoff in the gameweek, postponements included — the
   *  gameweek isn't final until this has been played. */
  lastKickoffUtc: string
  /** league id → the matchday that league contributes. */
  leagueMatchdays: Record<string, number>
}

export interface FixturesBundle {
  /** "2026/27". */
  seasonLabel: string
  gameweeks: GameweekSummary[]
  /** The gameweek being played, or the next to lock, or the last of the
   *  season — in that order. Null only when no calendar exists. */
  currentGameweek: number | null
  /** Fixtures for the requested gameweek, or the whole season when
   *  asked for with ?gw=all. */
  fixtures: SeasonFixture[]
}
