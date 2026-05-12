// ApiFootballProvider — production wiring for the paid API-Football
// integration (https://www.api-football.com/documentation-v3).
//
// Endpoints used:
//   GET /fixtures?league=1&season=2026&status=FT
//     → finished WC fixtures + score + matchday round string
//   GET /fixtures?league=1&season=2026&live=all
//     → currently-live WC fixtures for the /api/tournament/live route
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
// Player matching: API-Football identifies players by their own
// numeric `player.id`. To map back to our seed we need the WC seed
// to include `apiFootballId` per player. Without that mapping (which
// runs as a one-time pre-WC script), name-based matching falls back
// — see resolveApiPlayer().

import "server-only"
import { logger } from "../logger"
import { fetchWithTimeout } from "../http"
import type { RawMatchStats } from "../scoring"
import { ALL_PLAYERS } from "@/data/players"
import {
  type MatchDataProvider,
  type FixtureSummary,
  type LiveFixtureUpdate,
  type PlayerLookup,
  type PlayerMatchStatsResult,
} from "./provider"

const API_BASE = "https://v3.football.api-sports.io"
const WC_LEAGUE_ID = 1                        // API-Football's WC entity id (stable across editions)
const WC_SEASON = 2026

// ============================================================
// Narrow API response types — only what we actually consume.
// ============================================================

interface FixturesResponse { response: ApiFixture[] }
interface ApiFixture {
  fixture: { id: number; date: string; status: { short: string; elapsed: number | null } }
  league: { round: string }
  teams: {
    home: { id: number; code?: string | null }
    away: { id: number; code?: string | null }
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

// ============================================================
// Round → matchday mapping
// ============================================================

function roundToMatchday(round: string): number {
  const r = round.toLowerCase()
  if (r.includes("group stage - 1")) return 1
  if (r.includes("group stage - 2")) return 2
  if (r.includes("group stage - 3")) return 3
  if (r.includes("round of 32")) return 4
  if (r.includes("round of 16")) return 5
  if (r.includes("quarter")) return 6
  if (r.includes("semi")) return 7
  if (r.includes("3rd place") || r.includes("third place")) return 8
  if (r.includes("final")) return 8
  return 0
}

function roundToStage(round: string): string {
  const r = round.toLowerCase()
  if (r.includes("group")) return "GROUP_STAGE"
  if (r.includes("round of 32")) return "LAST_32"
  if (r.includes("round of 16")) return "LAST_16"
  if (r.includes("quarter")) return "QUARTER_FINALS"
  if (r.includes("semi")) return "SEMI_FINALS"
  if (r.includes("3rd") || r.includes("third")) return "THIRD_PLACE"
  if (r.includes("final")) return "FINAL"
  return "GROUP_STAGE"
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

// ============================================================
// Stat fields the API leaves us with (when we DO have data) —
// inverse of REAL_STAT_FIELDS for THIS provider only. Used by
// callers to label points-breakdown rows honestly.
// ============================================================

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

// ============================================================
// Provider implementation
// ============================================================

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

  async getCompletedFixtures(): Promise<FixtureSummary[]> {
    const data = await this.fetchPath<FixturesResponse>(
      `/fixtures?league=${WC_LEAGUE_ID}&season=${WC_SEASON}&status=FT`,
    )
    const out: FixtureSummary[] = []
    for (const f of data.response) {
      const matchday = roundToMatchday(f.league.round)
      if (matchday === 0) {
        logger.warn("[api-football] unmapped round", { round: f.league.round, fixtureId: f.fixture.id })
        continue
      }
      out.push({
        id: String(f.fixture.id),
        stage: roundToStage(f.league.round),
        matchday,
        homeTeamCode: f.teams.home.code || "",
        awayTeamCode: f.teams.away.code || "",
        homeScore: f.goals.home ?? f.score.fulltime.home ?? 0,
        awayScore: f.goals.away ?? f.score.fulltime.away ?? 0,
        completedAt: f.fixture.date,
      })
    }
    return out
  }

  async getLiveFixtures(): Promise<LiveFixtureUpdate[]> {
    // `live=all` is api-football's filter for currently in-play matches.
    // Combining with league + season scopes it to WC '26. Returns 1H,
    // 2H, HT, ET, BT, P statuses among others — we only surface live /
    // ht to the client; anything else (incl. just-finished FT that
    // hasn't dropped off the live feed yet) is mapped to "ft" so the
    // UI can flip the row to the final-score template without waiting
    // for the next base-bundle fetch.
    const data = await this.fetchPath<FixturesResponse>(
      `/fixtures?league=${WC_LEAGUE_ID}&season=${WC_SEASON}&live=all`,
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
        homeTeamCode: f.teams.home.code || "",
        awayTeamCode: f.teams.away.code || "",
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

    for (const teamBlock of block.players) {
      for (const apiPlayer of teamBlock.players) {
        const matched = resolveApiPlayer(apiPlayer.player.id, apiPlayer.player.name, players)
        if (!matched) continue
        const stat = apiPlayer.statistics[0]
        if (!stat) continue

        const minutes = stat.games.minutes ?? 0
        const isHome = matched.teamCode === fixture.homeTeamCode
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

// ============================================================
// Player matching
// ============================================================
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

function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[.\-']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

let idMapMemo: Map<number, PlayerLookup> | null = null
let nameMapMemo: Map<string, PlayerLookup> | null = null

function buildLookups() {
  const byId = new Map<number, PlayerLookup>()
  const byName = new Map<string, PlayerLookup>()
  for (const p of ALL_PLAYERS) {
    const lookup: PlayerLookup = {
      playerId: p.id,
      position: p.position,
      teamCode: p.nationalityCode,
    }
    if (p.apiFootballId) byId.set(p.apiFootballId, lookup)
    byName.set(normalizeName(p.name), lookup)
    if (p.shortName) byName.set(normalizeName(p.shortName), lookup)
  }
  idMapMemo = byId
  nameMapMemo = byName
}

function resolveApiPlayer(
  apiId: number,
  apiName: string,
  players: PlayerLookup[],
): PlayerLookup | null {
  if (!idMapMemo || !nameMapMemo) buildLookups()
  // Restrict to the players the caller cares about (the fixture's
  // squads), so we don't accidentally match a same-named player on
  // another team. The caller passes the relevant subset.
  const allowedIds = new Set(players.map((p) => p.playerId))

  const byId = idMapMemo!.get(apiId)
  if (byId && allowedIds.has(byId.playerId)) return byId

  const byName = nameMapMemo!.get(normalizeName(apiName))
  if (byName && allowedIds.has(byName.playerId)) return byName

  return null
}
