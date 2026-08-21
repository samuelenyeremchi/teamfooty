// Reading the equalized calendar back out.
//
// `src/lib/gameweeks.ts` builds the calendar; the seed script writes
// it to `season_gameweeks` and `season_gameweek_fixtures`. This is the
// read side, used by scoring (which fixture scores into which round)
// and by the picks UI (which gameweek is open, when does it lock).
//
// Everything here is server-side — it needs the service client — and
// deliberately cheap: the calendar is at most ~25 rows and ~1,800
// fixtures for a whole season, so a full load is a single query rather
// than a per-fixture round trip.

import { getServiceClient } from "./supabase-server"
import { SEASON_ID } from "@/data/leagues"

export interface GameweekRow {
  gameweek: number
  firstKickoffAt: Date
  lastKickoffAt: Date
  lockAt: Date
  /** league id → the matchday that league contributes. */
  leagueMatchdays: Record<string, number>
}

interface RawGameweek {
  gameweek: number
  first_kickoff_at: string
  last_kickoff_at: string
  lock_at: string
  league_matchdays: Record<string, number> | null
}

function toRow(r: RawGameweek): GameweekRow {
  return {
    gameweek: r.gameweek,
    firstKickoffAt: new Date(r.first_kickoff_at),
    lastKickoffAt: new Date(r.last_kickoff_at),
    lockAt: new Date(r.lock_at),
    leagueMatchdays: r.league_matchdays ?? {},
  }
}

/** The whole calendar, in gameweek order. Empty if the seed hasn't
 *  run — callers should treat that as "no rounds yet", not an error. */
export async function loadGameweeks(seasonId = SEASON_ID): Promise<GameweekRow[]> {
  const db = getServiceClient()
  if (!db) return []
  const { data, error } = await db
    .from("season_gameweeks")
    .select("gameweek, first_kickoff_at, last_kickoff_at, lock_at, league_matchdays")
    .eq("season_id", seasonId)
    .order("gameweek", { ascending: true })
  if (error || !data) return []
  return (data as RawGameweek[]).map(toRow)
}

/**
 * fixture id → gameweek number, for every fixture in the season.
 *
 * Loaded whole rather than queried per fixture. A scoring pass touches
 * every finished fixture since the last run, and the map is small
 * enough that one query beats N.
 */
export async function loadFixtureGameweekMap(
  seasonId = SEASON_ID,
): Promise<Map<number, number>> {
  const db = getServiceClient()
  if (!db) return new Map()
  const { data, error } = await db
    .from("season_gameweek_fixtures")
    .select("fixture_id, gameweek")
    .eq("season_id", seasonId)
  if (error || !data) return new Map()
  return new Map(
    (data as Array<{ fixture_id: number; gameweek: number }>).map((r) => [
      Number(r.fixture_id),
      r.gameweek,
    ]),
  )
}

/**
 * Which gameweek a single fixture scores into, or null.
 *
 * Null is the normal answer for a domestic cup tie, or for a league
 * fixture in a week equalization skipped. Those fixtures are played
 * and finished and simply score nowhere — the competition sat that
 * week out. Callers must not treat null as a lookup failure.
 */
export async function gameweekForFixture(
  fixtureId: number,
  seasonId = SEASON_ID,
): Promise<number | null> {
  const db = getServiceClient()
  if (!db) return null
  const { data, error } = await db
    .from("season_gameweek_fixtures")
    .select("gameweek")
    .eq("season_id", seasonId)
    .eq("fixture_id", fixtureId)
    .maybeSingle()
  if (error || !data) return null
  return (data as { gameweek: number }).gameweek
}

/**
 * The gameweek picks are currently open for: the earliest one whose
 * lock is still in the future.
 *
 * Between a lock and the next gameweek's opening there is no open
 * gameweek, which is a real state and not a gap to paper over — during
 * a skipped week that stretch can be a fortnight.
 */
export async function openGameweek(
  now = new Date(),
  seasonId = SEASON_ID,
): Promise<GameweekRow | null> {
  const all = await loadGameweeks(seasonId)
  return all.find((gw) => gw.lockAt.getTime() > now.getTime()) ?? null
}

/**
 * The gameweek currently being played: locked, but its last fixture
 * hasn't kicked off yet.
 */
export async function liveGameweek(
  now = new Date(),
  seasonId = SEASON_ID,
): Promise<GameweekRow | null> {
  const t = now.getTime()
  const all = await loadGameweeks(seasonId)
  return (
    all.find((gw) => gw.lockAt.getTime() <= t && t <= gw.lastKickoffAt.getTime() + 3 * 60 * 60 * 1000) ??
    null
  )
}
