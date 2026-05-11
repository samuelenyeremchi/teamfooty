// Match-data provider abstraction.
//
// Today we run on football-data.org's free tier, which gives us goals,
// assists, cards, and minutes but no per-player defensive/technical stats.
// We synthesize the rest via rank + position heuristics (see
// buildMatchStatsFromBasicData in football-data.ts). The provider interface
// below lets us swap in API-Football (or SportMonks, etc.) as a drop-in
// replacement when budget lands — scoring-pipeline.ts depends on the
// interface, not on any concrete provider.
//
// Every provider tells us, per player per match, which stat fields were
// sourced from real data vs. estimated from heuristics. The UI uses that
// to label the points breakdown honestly.

import type { RawMatchStats } from "../scoring"
import type { Position } from "@/types"

/** The fields buildMatchStatsFromBasicData synthesizes via RNG + position
 *  heuristics. Hardcoded here so providers can import a shared constant.
 *  Any provider implementation that genuinely sources these from an API
 *  should return a SMALLER estimatedFields array. */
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
  // Paid-API fields — populated only when API-Football paid tier (or
  // similar) is wired. Free-tier providers leave these at 0; the
  // 6-comp scorers consuming them produce 0 points in that mode.
  "goalsInBox",
  "goalsOutsideBox",
  "freekickGoals",
  "penaltyGoals",
  "bigChancesCreated",
  "goalLineClearances",
] as const

export interface FixtureSummary {
  /** Provider-specific fixture id. Pass back to getFixturePlayerStats to
   *  fetch detailed per-player data for this match. */
  id: string
  /** 'GROUP_STAGE' | 'LAST_32' | 'LAST_16' | 'QUARTER_FINALS' | 'SEMI_FINALS' | 'THIRD_PLACE' | 'FINAL' */
  stage: string
  /** Group-stage matchday 1-3; knockout matchdays higher. Normalized to the
   *  scoring-pipeline's expectations, not the raw API's. */
  matchday: number
  /** Nationality code (FIFA TLA, e.g., 'BRA', 'ARG'). */
  homeTeamCode: string
  awayTeamCode: string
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
  /** FIFA TLAs so the client can match a row even if the id doesn't
   *  resolve (defensive fallback — rare, but ids drift across sources). */
  homeTeamCode: string
  awayTeamCode: string
}

export interface PlayerLookup {
  playerId: string
  position: Position
  /** Team nationality code. Used to decide cleanSheet & goalsConceded. */
  teamCode: string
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
  /** Stable identifier for logs, UI badges, and feature flags. */
  name: "football-data" | "api-football" | "stub"

  /** Whether this provider has the config / credentials it needs to run.
   *  Called during provider selection; if false, scoring pipeline falls
   *  back to another provider or skips. */
  isConfigured(): boolean

  /** All completed fixtures for the tournament. Pipeline iterates through
   *  these, skipping any that are already in match_scores. */
  getCompletedFixtures(): Promise<FixtureSummary[]>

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

  /** Currently-live fixtures (score + minute). Optional — only paid-tier
   *  providers (api-football) expose this. The free football-data tier
   *  doesn't, so it leaves this undefined and the /api/tournament/live
   *  route falls back to an empty payload. */
  getLiveFixtures?(): Promise<LiveFixtureUpdate[]>
}
