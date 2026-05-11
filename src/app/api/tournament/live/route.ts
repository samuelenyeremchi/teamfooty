import { NextRequest, NextResponse } from "next/server"
import { getMatchDataProvider } from "@/lib/match-data"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"

// GET /api/tournament/live
//
// Live-fixture delta feed. Polled by /fixtures' MatchesTab every 30s
// while the matches view is mounted, merged into the base bundle from
// /api/tournament by fixture id.
//
// Shape: { items: LiveFixtureUpdate[] } — one row per currently-live
// (or just-finished, in the brief window before the live=all endpoint
// drops the row) fixture. Empty array when no provider exposes live
// data (free-tier football-data), no live matches exist, or the
// upstream call fails — never 500. Better empty than blocking.
//
// Cache: short s-maxage so concurrent polls don't hammer api-football.
// The 30s polling cadence + 10s edge cache gives a worst-case 40s
// staleness which is fine for a scoreboard.

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "read")
  if (rl) return rl

  const provider = getMatchDataProvider()
  if (!provider?.getLiveFixtures) {
    return NextResponse.json(
      { items: [] },
      { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20" } },
    )
  }

  try {
    const items = await provider.getLiveFixtures()
    return NextResponse.json(
      { items },
      { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20" } },
    )
  } catch (err) {
    logger.warn("tournament/live failed", { err: String(err) })
    return NextResponse.json({ items: [] })
  }
}
