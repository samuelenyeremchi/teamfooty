// Match-data provider picker.
//
// Preference order: API-Football (paid, per-player real data) → football-data
// (free, goals/assists/cards real + rest estimated). Returns null if neither
// is configured — callers handle that by skipping the scoring run entirely.
//
// Memoized: provider selection happens once per process. Scoring runs on
// cron (potentially every minute); reconstructing instances + re-logging
// the choice every call is just noise.

import "server-only"

import type { MatchDataProvider } from "./provider"
import { FootballDataProvider } from "./football-data-provider"
import { ApiFootballProvider } from "./api-football-provider"
import { logger } from "../logger"

export type { MatchDataProvider, FixtureSummary, PlayerLookup, PlayerMatchStatsResult } from "./provider"
export { ESTIMATED_STAT_FIELDS, REAL_STAT_FIELDS } from "./provider"

let cached: MatchDataProvider | null | undefined

export function getMatchDataProvider(): MatchDataProvider | null {
  if (cached !== undefined) return cached

  const apiFootball = new ApiFootballProvider()
  if (apiFootball.isConfigured()) {
    logger.info("match-data: using api-football provider")
    cached = apiFootball
    return cached
  }

  const footballData = new FootballDataProvider()
  if (footballData.isConfigured()) {
    logger.info("match-data: using football-data provider (free tier — defensive stats are estimated)")
    cached = footballData
    return cached
  }

  logger.warn("match-data: no provider configured, scoring will be skipped")
  cached = null
  return cached
}

/** Test seam: drop the cached provider so the next call re-picks. Production
 *  code shouldn't need this — process restarts on every Vercel deploy.  */
export function resetMatchDataProviderCache(): void {
  cached = undefined
}
