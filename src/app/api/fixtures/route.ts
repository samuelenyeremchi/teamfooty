// GET /api/fixtures — the season's gameweeks and their matches.
//
// Replaces /api/tournament, which served a 48-nation World Cup draw
// merged with rows from a simulated practice tournament. Both are gone:
// the World Cup has been played, and the simulation was scaffolding for
// a launch that didn't happen.
//
// A club season has no groups, no bracket and no knockout stage, so
// none of that vocabulary survives. What it has is a gameweek calendar
// — see src/lib/gameweeks.ts for why "gameweek" and not "matchday" —
// and a list of fixtures inside each one.
//
// Public and unauthenticated: fixtures aren't user-scoped. One query
// for the calendar and one for the requested gameweek's matches, both
// small, both edge-cached.
//
//   /api/fixtures            the current gameweek
//   /api/fixtures?gw=12      a specific one
//   /api/fixtures?gw=all     every fixture in the season

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import { SEASON_ID, SEASON_LABEL, getLeague } from "@/data/leagues"
import type { GameweekSummary, SeasonFixture, FixturesBundle } from "@/types/fixtures"

interface GameweekRow {
  gameweek: number
  first_kickoff_at: string
  last_kickoff_at: string
  lock_at: string
  league_matchdays: Record<string, number> | null
}

interface FixtureRow {
  fixture_id: number
  gameweek: number
  league_id: number
  matchday: number
  kickoff_at: string
  home_team_id: number | null
  away_team_id: number | null
  home_team_name: string | null
  away_team_name: string | null
  home_team_logo: string | null
  away_team_logo: string | null
  home_goals: number | null
  away_goals: number | null
  status_short: string
  minute: number | null
}

/**
 * API-Football's short codes → what the UI needs to know.
 *
 * Anything unrecognised becomes "scheduled" HERE rather than in the
 * database, where the raw code is kept. A new code showing as
 * "scheduled" in one release is recoverable; a database that already
 * threw the original away is not.
 */
function toStatus(short: string): SeasonFixture["status"] {
  switch (short) {
    case "1H":
    case "2H":
    case "ET":
    case "P":
    case "LIVE":
      return "live"
    case "HT":
      return "ht"
    case "FT":
    case "AET":
    case "PEN":
      return "ft"
    case "PST":
      return "postponed"
    case "CANC":
    case "ABD":
    case "AWD":
    case "WO":
      return "cancelled"
    default:
      return "scheduled"
  }
}

function toFixture(row: FixtureRow): SeasonFixture {
  const league = getLeague(row.league_id)
  return {
    id: String(row.fixture_id),
    gameweek: row.gameweek,
    leagueId: row.league_id,
    leagueName: league?.shortName ?? String(row.league_id),
    matchday: row.matchday,
    kickoffUtc: row.kickoff_at,
    home: {
      id: row.home_team_id,
      name: row.home_team_name ?? "TBC",
      logo: row.home_team_logo,
    },
    away: {
      id: row.away_team_id,
      name: row.away_team_name ?? "TBC",
      logo: row.away_team_logo,
    },
    homeGoals: row.home_goals,
    awayGoals: row.away_goals,
    status: toStatus(row.status_short),
    minute: row.minute,
  }
}

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "read")
  if (rl) return rl

  const db = getServiceClient() ?? getAnonClient()
  const empty: FixturesBundle = {
    seasonLabel: SEASON_LABEL,
    gameweeks: [],
    currentGameweek: null,
    fixtures: [],
  }
  if (!db) return NextResponse.json(empty)

  const gwParam = req.nextUrl.searchParams.get("gw")

  try {
    const { data: gwData, error: gwErr } = await db
      .from("season_gameweeks")
      .select("gameweek, first_kickoff_at, last_kickoff_at, lock_at, league_matchdays")
      .eq("season_id", SEASON_ID)
      .order("gameweek", { ascending: true })

    if (gwErr) {
      logger.warn("fixtures: gameweek read failed", { error: gwErr.message })
      return NextResponse.json(empty)
    }

    const rows = (gwData ?? []) as GameweekRow[]

    // No calendar means the seed hasn't run. An empty bundle is the
    // honest answer — the page says so rather than rendering a
    // half-built season.
    if (rows.length === 0) return NextResponse.json(empty)

    const now = Date.now()
    const gameweeks: GameweekSummary[] = rows.map((r) => ({
      number: r.gameweek,
      lockAt: r.lock_at,
      firstKickoffUtc: r.first_kickoff_at,
      lastKickoffUtc: r.last_kickoff_at,
      leagueMatchdays: r.league_matchdays ?? {},
    }))

    // "Current" is the one being played if any, otherwise the next one
    // to lock, otherwise the last of the season. Between a lock and the
    // next gameweek there is genuinely nothing open — during a skipped
    // week that gap can be a fortnight — so this deliberately falls
    // back to what is most recently relevant rather than to null.
    const live = gameweeks.find(
      (g) =>
        Date.parse(g.lockAt) <= now && now <= Date.parse(g.lastKickoffUtc) + 3 * 60 * 60 * 1000,
    )
    const next = gameweeks.find((g) => Date.parse(g.lockAt) > now)
    const current = live ?? next ?? gameweeks[gameweeks.length - 1] ?? null

    const requested =
      gwParam === "all"
        ? null
        : gwParam && /^\d+$/.test(gwParam)
          ? Number(gwParam)
          : (current?.number ?? null)

    let query = db
      .from("season_gameweek_fixtures")
      .select(
        "fixture_id, gameweek, league_id, matchday, kickoff_at, home_team_id, away_team_id, home_team_name, away_team_name, home_team_logo, away_team_logo, home_goals, away_goals, status_short, minute",
      )
      .eq("season_id", SEASON_ID)
      .order("kickoff_at", { ascending: true })

    if (requested !== null) query = query.eq("gameweek", requested)

    const { data: fxData, error: fxErr } = await query
    if (fxErr) {
      logger.warn("fixtures: fixture read failed", { error: fxErr.message })
      return NextResponse.json({ ...empty, gameweeks, currentGameweek: current?.number ?? null })
    }

    const bundle: FixturesBundle = {
      seasonLabel: SEASON_LABEL,
      gameweeks,
      currentGameweek: current?.number ?? null,
      fixtures: ((fxData ?? []) as FixtureRow[]).map(toFixture),
    }

    return NextResponse.json(bundle, {
      headers: {
        // Short, because a live score in the payload goes stale fast.
        // Longer than the page's own poll so a burst of viewers doesn't
        // multiply into database reads.
        "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
      },
    })
  } catch (err) {
    logger.error("fixtures route error", {
      error: err instanceof Error ? err.message : String(err),
    })
    return NextResponse.json(empty)
  }
}
