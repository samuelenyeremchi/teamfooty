// ApiFootballProvider — stub for the paid API-Football / SportMonks swap.
//
// Does nothing real yet. Exists so a) the provider-picker can switch on
// API_FOOTBALL_KEY the moment it's in Vercel env, and b) the scoring
// pipeline doesn't need code changes when we migrate — just add the key.
//
// TODO when budget lands:
//   - Implement getCompletedFixtures against /fixtures?league=...&season=...&status=FT
//   - Implement getFixturePlayerStats against /fixtures/players?fixture=...
//     → real per-player minutes, goals, assists, shots, tackles, saves,
//       passes_accuracy etc. ESTIMATED_STAT_FIELDS becomes empty.

import "server-only"

import type {
  MatchDataProvider,
  FixtureSummary,
  PlayerLookup,
  PlayerMatchStatsResult,
} from "./provider"

export class ApiFootballProvider implements MatchDataProvider {
  name = "api-football" as const

  isConfigured(): boolean {
    return Boolean(process.env.API_FOOTBALL_KEY)
  }

  async getCompletedFixtures(): Promise<FixtureSummary[]> {
    throw new Error(
      "ApiFootballProvider.getCompletedFixtures not implemented — add API_FOOTBALL_KEY + implement against /fixtures endpoint",
    )
  }

  async getFixturePlayerStats(
    _fixture: FixtureSummary,
    _players: PlayerLookup[],
  ): Promise<PlayerMatchStatsResult[]> {
    throw new Error(
      "ApiFootballProvider.getFixturePlayerStats not implemented — add API_FOOTBALL_KEY + implement against /fixtures/players endpoint",
    )
  }
}
