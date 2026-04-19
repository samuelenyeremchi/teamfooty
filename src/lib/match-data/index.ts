// Match-data provider picker.
//
// Preference order: API-Football (paid, per-player real data) → football-data
// (free, goals/assists/cards real + rest estimated). Returns null if neither
// is configured — callers handle that by skipping the scoring run entirely.

import "server-only"

import type { MatchDataProvider } from "./provider"
import { FootballDataProvider } from "./football-data-provider"
import { ApiFootballProvider } from "./api-football-provider"
import { logger } from "../logger"

export type { MatchDataProvider, FixtureSummary, PlayerLookup, PlayerMatchStatsResult } from "./provider"
export { ESTIMATED_STAT_FIELDS, REAL_STAT_FIELDS } from "./provider"

export function getMatchDataProvider(): MatchDataProvider | null {
  const apiFootball = new ApiFootballProvider()
  if (apiFootball.isConfigured()) {
    logger.info("match-data: using api-football provider")
    return apiFootball
  }

  const footballData = new FootballDataProvider()
  if (footballData.isConfigured()) {
    logger.info("match-data: using football-data provider (free tier — defensive stats are estimated)")
    return footballData
  }

  logger.warn("match-data: no provider configured, scoring will be skipped")
  return null
}
