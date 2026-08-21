// Match-data provider picker.
//
// One provider now, where there used to be two.
//
// football-data.org was the free fallback: goals, assists and cards
// real, everything else estimated. It is gone, and not because of the
// estimates. Its clubs, players and fixtures live in a completely
// different id space, and every id in this app — club ids on players,
// fixture ids in the gameweek calendar, team ids on a fixture — is
// API-Football's. Running two providers would mean maintaining a
// translation table between them that nothing keeps honest, which is
// the exact drift the "use API-Football ids verbatim" decision was
// taken to avoid.
//
// The free API-Football tier covers this: fixtures are a handful of
// requests, and per-fixture player stats are one each, only for
// fixtures not already scored.
//
// Memoized: provider selection happens once per process. Scoring runs
// on cron; reconstructing the instance and re-logging the choice every
// call is noise.

import "server-only"

import type { MatchDataProvider } from "./provider"
import { ApiFootballProvider } from "./api-football-provider"
import { logger } from "../logger"

let cached: MatchDataProvider | null | undefined

export function getMatchDataProvider(): MatchDataProvider | null {
  if (cached !== undefined) return cached

  const apiFootball = new ApiFootballProvider()
  if (apiFootball.isConfigured()) {
    cached = apiFootball
    return cached
  }

  // Not an error. A deployment without a key simply doesn't score, and
  // the pipeline treats that as a no-op rather than a failure.
  logger.warn("match-data: API_FOOTBALL_KEY not set, scoring will be skipped")
  cached = null
  return cached
}

export type { MatchDataProvider } from "./provider"
