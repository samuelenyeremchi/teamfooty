// Match-data provider abstraction.
//
// One implementation today — API-Football. The interface survives its
// only implementer because the alternative is scoring-pipeline.ts
// reaching into a concrete client, and the day a second source is
// wanted (or the first one changes shape) that is a rewrite rather
// than a new file.
//
// Every provider reports, per player per match, which stat fields came
// from real data and which were estimated. The points-breakdown UI
// uses that to label itself honestly — a scoring system that presents
// a guess as a measurement is worse than one that admits the gap.

import type { RawMatchStats } from "../scoring"
import type { Position } from "@/types"

/** Fields no provider currently sources. Listed here so a provider can
 *  import the constant rather than restate it, and so a provider that
 *  DOES source one returns a smaller `estimatedFields` array. */
export const ESTIMATED_STAT_FIELDS: readonly (keyof RawMatchStats)[] = [
  "saves",
  "penaltySaves",
  "tacklesWon",
  "interceptions",
  "blocks",
  "clearances",
  "chancesCreated",
  "keyPasses",
  "throughBalls",
  "dribblesCompleted",
  "passCompletionPct",
  "shotsOnTarget",
  "bigChancesMissed",
  "dribbledPast",
  "errorsLeadingToGoal",
  "manOfTheMatch",
  "ownGoals",
  // Fields API-Football doesn't expose at all. Left at 0; the
  // 6-comp scorers consuming them produce 0 points in that mode.
  "goalsInBox",
  "goalsOutsideBox",
  "freekickGoals",
  "penaltyGoals",
  "bigChancesCreated",
  "goalLineClearances",
] as const

/**
 * A finished fixture, identified the way the rest of the app
 * identifies things.
 *
 * This used to carry FIFA three-letter codes and a World Cup stage
 * string, and the pipeline matched players by nationality. A club
 * season has neither: a fixture is two API-Football club ids in a
 * league, and which round it scores into is a property of the
 * gameweek calendar rather than of the fixture.
 *
 * `matchday` is the league's own matchday number. The pipeline maps it
 * to a gameweek via `season_gameweek_fixtures` — it deliberately does
 * NOT try to derive one, because gameweek membership depends on what
 * the other four leagues were doing that week.
 */
export interface FixtureSummary {
  /** API-Football fixture id, as a string. The join key for
   *  `season_gameweek_fixtures`. */
  id: string
  /** API-Football league id. */
  leagueId: number
  /** The league's own matchday number, or null for a cup or knockout
   *  round that has none. */
  matchday: number | null
  /** API-Football team ids. */
  homeTeamId: number
  awayTeamId: number
  homeTeamName: string
  awayTeamName: string
  homeScore: number
  awayScore: number
  completedAt: string
}

/** Live-fixture delta — minimal shape that the /api/tournament/live
 *  client polls and merges into its base fixture bundle by `id`. The
 *  id matches FixtureSummary.id so the client can join 1:1. */
export interface LiveFixtureUpdate {
  id: string
  /** Normalised against the page domain's MatchStatus: "live" | "ht" | "ft".
   *  Providers should NOT return scheduled / postponed / cancelled here —
   *  those belong in the base bundle, not the live delta. */
  status: "live" | "ht" | "ft"
  /** Match minute. 0..120 for live, null for HT / FT. */
  minute: number | null
  homeScore: number
  awayScore: number
  /** Team ids, so a client can match a row even when the fixture id
   *  doesn't resolve. */
  homeTeamId: number
  awayTeamId: number
}

export interface PlayerLookup {
  playerId: string
  position: Position
  /** API-Football club id, as a string — the same value carried on
   *  `Player.clubId`. Decides which side of the fixture the player is
   *  on, and therefore clean sheets and goals conceded. */
  clubId: string
  /** API-Football player id when the roster has been linked
   *  (`ingest:rosters --link-ids`). Absent otherwise, and the provider
   *  falls back to matching on a normalised name within the club. */
  apiFootballId?: number
  /** Used only for the name fallback. */
  name?: string
}

export interface PlayerMatchStatsResult {
  stats: RawMatchStats
  /** Fields whose values were derived/estimated rather than sourced from
   *  the API. Consumers — e.g., the scoring breakdown UI — use this to
   *  label the points breakdown honestly. */
  estimatedFields: (keyof RawMatchStats)[]
  /** Human-readable provider name — for logs + debug panels. */
  providerName: string
}

export interface MatchDataProvider {
  /** Stable identifier for logs and UI badges. */
  name: "api-football" | "stub"

  /** Whether this provider has the config / credentials it needs to run.
   *  Called during provider selection; if false, scoring pipeline falls
   *  back to another provider or skips. */
  isConfigured(): boolean

  /**
   * Recently completed fixtures across the competitions we score.
   *
   * "Recently" rather than "all": a club season runs to ~1,800
   * fixtures and the pipeline only needs the ones it hasn't scored.
   * Implementations should bound the window — the pipeline skips
   * anything already in match_scores, but it still has to fetch the
   * list first, and on a metered API that is the expensive half.
   */
  getCompletedFixtures(opts?: {
    sinceDaysAgo?: number
    /** Only sweep these leagues. The pipeline passes the ones that
     *  actually have an unscored finished fixture, which on a normal
     *  day is one or two rather than all six. */
    leagueIds?: number[]
  }): Promise<FixtureSummary[]>

  /** Build per-player stats for a fixture. Given the list of players we
   *  care about (i.e., players on anyone's squad whose team is involved),
   *  returns one result per player. Missing players (didn't play the match)
   *  are simply absent from the returned array.
   *
   *  Implementations that don't have per-player data will synthesize
   *  estimated values for non-core stats and tag them via estimatedFields. */
  getFixturePlayerStats(
    fixture: FixtureSummary,
    players: PlayerLookup[],
  ): Promise<PlayerMatchStatsResult[]>

  /** Currently-live fixtures (score + minute). Optional: a provider
   *  without a live feed leaves it undefined and the fixtures page
   *  simply doesn't tick. */
  getLiveFixtures?(): Promise<LiveFixtureUpdate[]>
}
