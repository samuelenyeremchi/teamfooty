// ApiFootballProvider — production wiring for the paid API-Football
// integration (https://www.api-football.com/documentation-v3).
//
// Endpoints used:
//   GET /fixtures?league={id}&season=2026&status=FT&from=&to=
//     → finished fixtures in one league, bounded by date
//   GET /fixtures?league={id}&season=2026&live=all
//     → currently-live fixtures for the fixtures page
//   GET /fixtures?id={id}
//     → single fixture detail with events + players + lineups +
//       statistics ALL embedded inline. One quota hit per fixture
//       during scoring instead of two parallel calls.
//
// Auth: API_FOOTBALL_KEY env var → x-apisports-key header.
//
// Coverage of `RawMatchStats`:
//   ✓ Real from this provider:
//     minutesPlayed, goals, assists, yellowCards, redCards,
//     ownGoals (events), saves, goalsConceded, penaltySaves,
//     penaltyGoals (events), tacklesWon (≈), interceptions, blocks,
//     keyPasses, dribblesCompleted, dribbledPast, passCompletionPct,
//     shotsOnTarget, manOfTheMatch (rating-derived), cleanSheet
//
//   ✗ Not exposed by API-Football — left at 0, FBref scraper backfills:
//     clearances, chancesCreated (distinct from key passes),
//     bigChancesCreated, bigChancesMissed, errorsLeadingToGoal,
//     throughBalls, goalsInBox / goalsOutsideBox, freekickGoals,
//     goalLineClearances
//
// Player matching: API-Football identifies players by its own numeric
// `player.id`. Our seed carries one only after
// `ingest:rosters --link-ids` has run, so the fallback is a normalised
// name match SCOPED TO THE CLUB — see resolveApiPlayer(). Scoping is
// what makes the fallback safe: two players called Silva in the same
// league is routine, two at the same club is not.

import "server-only"
import { logger } from "../logger"
import { fetchWithTimeout } from "../http"
import type { RawMatchStats } from "../scoring"
import { ALL_PLAYERS } from "@/data/players"
import { LEAGUES, UCL, SEASON_YEAR } from "@/data/leagues"
import {
  buildPlayerLookups,
  resolveApiPlayer,
  matchdayFromRound,
  type PlayerLookupIndex,
} from "./player-matching"
import {
  type MatchDataProvider,
  type FixtureSummary,
  type LiveFixtureUpdate,
  type PlayerLookup,
  type PlayerMatchStatsResult,
} from "./provider"

const API_BASE = "https://v3.football.api-sports.io"

/** Every competition we score: the five domestic leagues plus the UCL. */
const SCORED_LEAGUE_IDS = [...LEAGUES.map((l) => l.id), UCL.id]

/**
 * How far back `getCompletedFixtures` looks by default.
 *
 * A season is ~1,800 fixtures and the pipeline skips everything it has
 * already scored — but it still has to fetch the list, and on a metered
 * API that is the expensive half. Ten days covers a gameweek plus a
 * missed cron run or two; a longer backfill passes `sinceDaysAgo`.
 */
const DEFAULT_WINDOW_DAYS = 10

/** The roster index, built once per process. `buildPlayerLookups` is
 *  pure and takes its roster as an argument; this is just the cache. */
let indexMemo: PlayerLookupIndex | null = null
function getIndex(): PlayerLookupIndex {
  if (!indexMemo) indexMemo = buildPlayerLookups(ALL_PLAYERS)
  return indexMemo
}

// Narrow API response types — only what we actually consume.

interface FixturesResponse { response: ApiFixture[] }
interface ApiFixture {
  fixture: { id: number; date: string; status: { short: string; elapsed: number | null } }
  league: { id: number; round: string }
  teams: {
    home: { id: number; name?: string; code?: string | null }
    away: { id: number; name?: string; code?: string | null }
  }
  goals: { home: number | null; away: number | null }
  score: { fulltime: { home: number | null; away: number | null } }
}

interface ApiFixturePlayersTeam {
  team: { id: number }
  players: ApiFixturePlayer[]
}
interface ApiFixturePlayer {
  player: { id: number; name: string }
  statistics: ApiPlayerStatistics[]
}
interface ApiPlayerStatistics {
  games: { minutes: number | null; rating: string | null }
  shots: { total: number | null; on: number | null }
  goals: { total: number | null; conceded: number | null; assists: number | null; saves: number | null }
  passes: { total: number | null; key: number | null; accuracy: number | string | null }
  tackles: { total: number | null; blocks: number | null; interceptions: number | null }
  duels: { total: number | null; won: number | null }
  dribbles: { attempts: number | null; success: number | null; past: number | null }
  fouls: { drawn: number | null; committed: number | null }
  cards: { yellow: number | null; red: number | null }
  penalty: { won: number | null; committed: number | null; scored: number | null; missed: number | null; saved: number | null }
}

interface ApiFixtureEvent {
  type: string                          // "Goal" | "Card" | "subst"
  detail: string                        // "Normal Goal" | "Penalty" | "Own Goal" | …
  player: { id: number | null; name: string | null }
  team: { id: number }
}

// Detail response shape for `/fixtures?id={id}` — same outer fixture
// shape as the list endpoint, but with events + players (and lineups +
// statistics, which we don't consume) embedded inline. The response
// array has exactly one entry per id passed.
interface FixtureDetailResponse {
  response: Array<{
    fixture: ApiFixture["fixture"]
    league: ApiFixture["league"]
    teams: ApiFixture["teams"]
    goals: ApiFixture["goals"]
    score: ApiFixture["score"]
    events: ApiFixtureEvent[]
    players: ApiFixturePlayersTeam[]
  }>
}

/** Map api-football's fixture.status.short → our 3 live-relevant
 *  statuses. Returns null for statuses we don't surface in the live
 *  feed (scheduled/postponed/cancelled — those belong in the base
 *  tournament bundle, not a live delta). */
function mapLiveStatus(short: string): "live" | "ht" | "ft" | null {
  // In-play codes — all map to "live" in our domain.
  // 1H = first half, 2H = second half, ET = extra time,
  // BT = break time (between regulation + ET), P = penalty shootout,
  // SUSP / INT = suspended / interrupted (still in-play from the
  // client's POV — keep the row pulsing).
  if (short === "1H" || short === "2H" || short === "ET" || short === "BT" ||
      short === "P"  || short === "SUSP" || short === "INT") return "live"
  if (short === "HT") return "ht"
  // FT / AET / PEN — match just finished, last reading of live=all
  // before it drops off. Let the UI flip to final state without a
  // full bundle refetch.
  if (short === "FT" || short === "AET" || short === "PEN") return "ft"
  return null
}

// Stat fields the API leaves us with (when we DO have data) —
// inverse of REAL_STAT_FIELDS for THIS provider only. Used by
// callers to label points-breakdown rows honestly.

const ESTIMATED_FOR_API_FOOTBALL: (keyof RawMatchStats)[] = [
  "clearances",
  "chancesCreated",
  "throughBalls",
  "bigChancesMissed",
  "bigChancesCreated",
  "errorsLeadingToGoal",
  "goalsInBox",
  "goalsOutsideBox",
  "freekickGoals",
  "goalLineClearances",
]

// Provider implementation

export class ApiFootballProvider implements MatchDataProvider {
  name = "api-football" as const

  isConfigured(): boolean {
    return Boolean(process.env.API_FOOTBALL_KEY)
  }

  private async fetchPath<T>(path: string): Promise<T> {
    const key = process.env.API_FOOTBALL_KEY
    if (!key) throw new Error("API_FOOTBALL_KEY missing")
    const res = await fetchWithTimeout(`${API_BASE}${path}`, {
      headers: { "x-apisports-key": key },
      next: { revalidate: 300 },
      timeoutMs: 20_000,
    })
    if (!res.ok) {
      throw new Error(`api-football ${res.status} ${res.statusText} ${path}`)
    }
    return (await res.json()) as T
  }

  /**
   * Finished fixtures in the scored competitions, bounded by date.
   *
   * One request per league, so six for a full sweep. The date bound is
   * what keeps this affordable: without it every run re-fetches the
   * whole season to discover the handful of fixtures played since the
   * last one.
   *
   * A league that fails is logged and skipped rather than failing the
   * sweep — one league's outage should not stop the other four
   * scoring.
   */
  async getCompletedFixtures({
    sinceDaysAgo = DEFAULT_WINDOW_DAYS,
    leagueIds,
  }: { sinceDaysAgo?: number; leagueIds?: number[] } = {}): Promise<FixtureSummary[]> {
    const now = Date.now()
    const from = new Date(now - sinceDaysAgo * 86_400_000).toISOString().slice(0, 10)
    // Tomorrow, not today: API-Football's date filter is inclusive on
    // the fixture's own local date, and a late kickoff can be filed on
    // the following day.
    const to = new Date(now + 86_400_000).toISOString().slice(0, 10)

    const out: FixtureSummary[] = []
    // One request per league, so scoping this matters: six a run at
    // hourly cadence is 144 requests a day against a 100/day free-tier
    // cap. The pipeline passes only the leagues with something to
    // score.
    const targets = leagueIds?.length ? leagueIds : SCORED_LEAGUE_IDS

    for (const leagueId of targets) {
      try {
        const data = await this.fetchPath<FixturesResponse>(
          `/fixtures?league=${leagueId}&season=${SEASON_YEAR}&status=FT&from=${from}&to=${to}`,
        )
        for (const f of data.response) {
          out.push({
            id: String(f.fixture.id),
            leagueId: f.league.id,
            matchday: matchdayFromRound(f.league.round),
            homeTeamId: f.teams.home.id,
            awayTeamId: f.teams.away.id,
            homeTeamName: f.teams.home.name ?? "",
            awayTeamName: f.teams.away.name ?? "",
            homeScore: f.goals.home ?? f.score.fulltime.home ?? 0,
            awayScore: f.goals.away ?? f.score.fulltime.away ?? 0,
            completedAt: f.fixture.date,
          })
        }
      } catch (err) {
        logger.warn("[api-football] completed-fixture fetch failed for one league", {
          leagueId,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }

    return out
  }

  /**
   * Currently in-play fixtures across the scored competitions.
   *
   * `live=all` is API-Football's in-play filter; the ids scope it to
   * our leagues. One request covers all six, unlike the completed
   * sweep — the live endpoint accepts a league list.
   */
  async getLiveFixtures(): Promise<LiveFixtureUpdate[]> {
    const data = await this.fetchPath<FixturesResponse>(
      `/fixtures?league=${SCORED_LEAGUE_IDS.join("-")}&season=${SEASON_YEAR}&live=all`,
    )
    const out: LiveFixtureUpdate[] = []
    for (const f of data.response) {
      const status = mapLiveStatus(f.fixture.status.short)
      if (!status) continue
      out.push({
        id: String(f.fixture.id),
        status,
        minute: status === "live" ? f.fixture.status.elapsed ?? 0 : null,
        homeScore: f.goals.home ?? 0,
        awayScore: f.goals.away ?? 0,
        homeTeamId: f.teams.home.id,
        awayTeamId: f.teams.away.id,
      })
    }
    return out
  }

  async getFixturePlayerStats(
    fixture: FixtureSummary,
    players: PlayerLookup[],
  ): Promise<PlayerMatchStatsResult[]> {
    // Single `/fixtures?id=X` call returns events + players embedded
    // inline. Halves the per-fixture quota vs the prior two-call form
    // (`/fixtures/players` + `/fixtures/events`) and keeps the data
    // self-consistent — both arrays come from the same response cycle.
    const detail = await this.fetchPath<FixtureDetailResponse>(`/fixtures?id=${fixture.id}`)
    const block = detail.response[0]
    if (!block) {
      logger.warn("[api-football] fixture detail empty", { fixtureId: fixture.id })
      return []
    }

    // Tally penalty goals + own goals per API-Football player id from
    // the events feed. Per-player stats only give a single `goals.total`
    // — we need the breakdown for Cristiano's scoring.
    type EventAcc = { penaltyGoals: number; ownGoals: number }
    const eventsByApiId = new Map<number, EventAcc>()
    for (const e of block.events) {
      const apiId = e.player?.id
      if (!apiId || e.type !== "Goal") continue
      const acc = eventsByApiId.get(apiId) ?? { penaltyGoals: 0, ownGoals: 0 }
      if (e.detail === "Penalty") acc.penaltyGoals++
      else if (e.detail === "Own Goal") acc.ownGoals++
      eventsByApiId.set(apiId, acc)
    }

    const results: PlayerMatchStatsResult[] = []
    const ratingByPlayerId = new Map<string, number>()

    const index = getIndex()

    // The fixture's two clubs. Everything else is rejected.
    const allowedClubs = new Set([String(fixture.homeTeamId), String(fixture.awayTeamId)])
    // Only players the caller asked about — the pipeline passes the
    // ones actually on somebody's squad, so a 30-man matchday squad
    // doesn't cost 30 rows nobody reads.
    const wanted = new Set(players.map((p) => p.playerId))

    for (const teamBlock of block.players) {
      for (const apiPlayer of teamBlock.players) {
        const matched = resolveApiPlayer(
          apiPlayer.player.id,
          apiPlayer.player.name,
          teamBlock.team.id,
          allowedClubs,
          index,
        )
        if (!matched) continue
        if (wanted.size > 0 && !wanted.has(matched.playerId)) continue
        const stat = apiPlayer.statistics[0]
        if (!stat) continue

        const minutes = stat.games.minutes ?? 0
        // Which side the player is on decides clean sheets and goals
        // conceded. Taken from the roster's club id rather than from
        // the response's team block, so a player listed under the
        // wrong side upstream doesn't quietly earn a clean sheet.
        const isHome = matched.clubId === String(fixture.homeTeamId)
        const teamConceded = isHome ? fixture.awayScore : fixture.homeScore
        const eventAcc = eventsByApiId.get(apiPlayer.player.id) ?? { penaltyGoals: 0, ownGoals: 0 }
        const rating = Number(stat.games.rating) || 0
        if (rating > 0) ratingByPlayerId.set(matched.playerId, rating)

        const raw: RawMatchStats = {
          playerId: matched.playerId,
          matchId: fixture.id,
          position: matched.position,
          minutesPlayed: minutes,
          goals: stat.goals.total ?? 0,
          assists: stat.goals.assists ?? 0,
          yellowCards: stat.cards.yellow ?? 0,
          redCards: stat.cards.red ?? 0,
          ownGoals: eventAcc.ownGoals,
          cleanSheet: minutes >= 60 && teamConceded === 0,
          saves: stat.goals.saves ?? 0,
          goalsConceded: stat.goals.conceded ?? 0,
          penaltySaves: stat.penalty.saved ?? 0,
          tacklesWon: stat.tackles.total ?? 0,
          interceptions: stat.tackles.interceptions ?? 0,
          blocks: stat.tackles.blocks ?? 0,
          // Not in API-Football — FBref scrape backfills these.
          clearances: 0,
          chancesCreated: 0,
          keyPasses: stat.passes.key ?? 0,
          throughBalls: 0,
          dribblesCompleted: stat.dribbles.success ?? 0,
          passCompletionPct: Number(stat.passes.accuracy) || 0,
          shotsOnTarget: stat.shots.on ?? 0,
          bigChancesMissed: 0,
          dribbledPast: stat.dribbles.past ?? 0,
          errorsLeadingToGoal: 0,
          manOfTheMatch: false,                                  // patched after the loop
          goalsInBox: 0,
          goalsOutsideBox: 0,
          freekickGoals: 0,
          penaltyGoals: eventAcc.penaltyGoals,
          bigChancesCreated: 0,
          goalLineClearances: 0,
        }

        results.push({
          stats: raw,
          // Clone the constant — callers may filter / extend per-row,
          // and we don't want one mutation to leak across results.
          estimatedFields: [...ESTIMATED_FOR_API_FOOTBALL],
          providerName: this.name,
        })
      }
    }

    // MOTM derived from highest API-Football per-match rating. The
    // scoring engine no longer reads this flag (MOTM bonus dropped —
    // see scoring.ts) but the field stays populated so the DB column
    // and downstream ledger increments remain coherent if a future
    // admin tool wires real FIFA MOTM and revives the bonus.
    if (ratingByPlayerId.size > 0) {
      let topPlayerId: string | null = null
      let topRating = 0
      for (const [pid, r] of ratingByPlayerId) {
        if (r > topRating) { topRating = r; topPlayerId = pid }
      }
      if (topPlayerId) {
        const motmRow = results.find((r) => r.stats.playerId === topPlayerId)
        if (motmRow) motmRow.stats.manOfTheMatch = true
      }
    }

    return results
  }
}

// Player matching
//
// Two-strategy resolver:
//   1. ID match — if seed Player.apiFootballId is populated
//      (one-time pre-WC mapping script writes this), match
//      against it. Reliable.
//   2. Normalised-name fallback — strip diacritics + lowercase
//      and compare against the seed name. Used when the ID
//      mapping isn't ready yet (early-build, partial data).
//
// Either way, the resolver returns a PlayerLookup (with our
// playerId + position + teamCode) so the caller can attach raw
// stats without re-fetching the seed.


