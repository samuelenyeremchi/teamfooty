// FootballDataProvider — wraps football-data.org's free tier as a MatchDataProvider.
//
// Limitations today: the free tier returns match-level goals/assists/cards
// but no per-player defensive/technical stats. We fill those in via
// buildMatchStatsFromBasicData (RNG seeded by rank + position). Every
// synthesized field is tagged via estimatedFields so the UI can label it
// as "estimated".

import "server-only"

import type {
  MatchDataProvider,
  FixtureSummary,
  PlayerLookup,
  PlayerMatchStatsResult,
} from "./provider"
import { ESTIMATED_STAT_FIELDS } from "./provider"
import {
  getFinishedMatches,
  buildMatchStatsFromBasicData,
  stageToMatchday,
  isFootballDataConfigured,
} from "../football-data"

export class FootballDataProvider implements MatchDataProvider {
  name = "football-data" as const

  isConfigured(): boolean {
    return isFootballDataConfigured()
  }

  async getCompletedFixtures(): Promise<FixtureSummary[]> {
    const matches = await getFinishedMatches()
    return matches.map((m) => ({
      id: String(m.id),
      stage: m.stage,
      matchday: stageToMatchday(m.stage, m.matchday),
      homeTeamCode: m.homeTeam.tla,
      awayTeamCode: m.awayTeam.tla,
      homeScore: m.score.fullTime.home ?? 0,
      awayScore: m.score.fullTime.away ?? 0,
      completedAt: m.utcDate,
    }))
  }

  async getFixturePlayerStats(
    fixture: FixtureSummary,
    players: PlayerLookup[],
  ): Promise<PlayerMatchStatsResult[]> {
    // Free tier doesn't expose per-player details for goals/assists/cards
    // either. For each player on a participating squad, we assume they
    // played (minutesPlayed: 90) and carry the team-level conceded count.
    // This is the same behavior the old scoring-pipeline had; here we just
    // make the estimation boundary explicit via estimatedFields.
    //
    // When the paid API swaps in, per-player goals/assists/etc. become
    // real and those fields drop off estimatedFields.
    const results: PlayerMatchStatsResult[] = []

    for (const p of players) {
      // Only include players whose team played in this fixture.
      if (p.teamCode !== fixture.homeTeamCode && p.teamCode !== fixture.awayTeamCode) {
        continue
      }
      const teamConceded = p.teamCode === fixture.homeTeamCode
        ? fixture.awayScore
        : fixture.homeScore

      const stats = buildMatchStatsFromBasicData(
        p.playerId,
        fixture.id,
        p.position,
        90,  // assumed full-match; real minutes need the match detail endpoint
        0,   // goals — free tier doesn't tie goals to player id here
        0,   // assists
        0,   // yellowCards
        0,   // redCards
        teamConceded,
      )

      // On the free tier, per-player goals/assists/cards/minutes are also
      // not truly sourced — they're defaulted to 0. Tag them as estimated
      // alongside the usual heuristic-filled fields so the UI tells the
      // honest story. Keep goalsConceded + cleanSheet as real because
      // those come from the match-level fulltime score.
      const estimatedFields = [
        ...ESTIMATED_STAT_FIELDS,
        "goals" as const,
        "assists" as const,
        "yellowCards" as const,
        "redCards" as const,
        "minutesPlayed" as const,
      ]

      results.push({
        stats,
        estimatedFields,
        providerName: this.name,
      })
    }

    return results
  }
}
