import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { enforceRateLimit } from "@/lib/rate-limit"
import { ALL_PLAYERS } from "@/data/players"
import { LEAGUES, SEASON_YEAR } from "@/data/leagues"
// The shared normaliser. There were three copies of this in the repo
// and two of them didn't transliterate Ø, ł or đ — so Ødegaard
// silently failed to match while the ingest's copy succeeded.
import { normalizeName } from "@/lib/player-ratings"

// /api/cron/player-status
//
// Syncs player availability (injuries, doubts, suspensions) from
// api-football into the `player_status` table. Drives:
//   - INJURED / SUSPENDED card overlays
//   - Injury + suspension entries in /api/news (home strip + News tab)
//
// Cadence: every 6h is plenty for routine injury news; closer to
// match days the GH Actions workflow can tighten that. The current
// vercel.json schedule is daily as a backup since Vercel Hobby caps
// sub-daily there.
//
// Source: api-football's GET /injuries?league=1&season=2026. Each row
// is fixture-scoped ('Player X is Missing Fixture Y'); we collapse
// down to one current row per player by taking the latest fixture
// they're listed in.
//
// Player mapping: api-football identifies players by numeric id. Our
// seed roster uses string ids (e-fwd-1, s-mid-7, ...). If a seed
// player has Player.apiFootballId set (from `ingest:rosters
// --link-ids`), we
// match by id. Otherwise we fall back to normalised-name matching
// against the player's full name + short name. The id mapping
// script remains the right long-term fix but the fallback keeps the
// sync useful while that lands.
//
// Auth: CRON_SECRET via Authorization header (Vercel cron) OR
// ?secret= query param (manual). Tight rate-limit on top.

export const maxDuration = 60

interface ApiInjuryRow {
  player: { id: number; name: string }
  team: { id: number; name: string }
  fixture: { id: number; date: string; timestamp: number }
  type: string    // 'Missing Fixture' | 'Questionable' | 'Suspended' | ...
  reason: string | null
}

interface ApiInjuriesResponse {
  response: ApiInjuryRow[]
  errors?: unknown
}

// Map api-football's 'type' field to our player_status.status enum.
// Unknown types fall through to 'doubtful' (the least-confident
// bucket) so a future label doesn't accidentally mark someone out.
function mapStatus(apiType: string): "out" | "doubtful" | "suspended" {
  const t = apiType.toLowerCase()
  if (t.includes("suspended")) return "suspended"
  if (t.includes("missing")) return "out"
  if (t.includes("questionable") || t.includes("doubt")) return "doubtful"
  return "doubtful"
}

interface PlayerMatch {
  id: string
  name: string
}

// Build (id-by-apiFootballId + name-by-normalized) lookups once per
// invocation. Reused across all injury rows in the same pass.
function buildPlayerLookups() {
  const byId = new Map<number, PlayerMatch>()
  const byName = new Map<string, PlayerMatch>()
  for (const p of ALL_PLAYERS) {
    const match: PlayerMatch = { id: p.id, name: p.name }
    if (p.apiFootballId) byId.set(p.apiFootballId, match)
    byName.set(normalizeName(p.name), match)
    if (p.shortName) byName.set(normalizeName(p.shortName), match)
  }
  return { byId, byName }
}

function resolveSeedPlayer(
  row: ApiInjuryRow,
  lookups: ReturnType<typeof buildPlayerLookups>,
): PlayerMatch | null {
  return lookups.byId.get(row.player.id) ?? lookups.byName.get(normalizeName(row.player.name)) ?? null
}

function authorize(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) return false
  const authHeader = req.headers.get("authorization")
  if (authHeader === `Bearer ${cronSecret}`) return true
  const qs = req.nextUrl.searchParams.get("secret")
  if (qs && qs === cronSecret) return true
  return false
}

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  if (!authorize(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const apiKey = process.env.API_FOOTBALL_KEY
  if (!apiKey) {
    logger.warn("player-status sync skipped: API_FOOTBALL_KEY not set")
    return NextResponse.json({ skipped: true, reason: "API_FOOTBALL_KEY not configured" })
  }

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  // Injuries across the five domestic leagues.
  //
  // This asked `league=1` — API-Football's World Cup — which has been
  // played. Every response was empty, so every player looked fit.
  //
  // One request per league. At six-hourly cadence that is 20 requests
  // a day against a 100/day free-tier cap, which is affordable
  // alongside the scoring pass because the scoring pass only spends
  // anything on days fixtures were actually played.
  //
  // A league that fails is skipped, not fatal: four leagues' worth of
  // injury data beats none.
  const rows: ApiInjuryRow[] = []
  const failedLeagues: number[] = []

  for (const league of LEAGUES) {
    try {
      const res = await fetch(
        `https://v3.football.api-sports.io/injuries?league=${league.id}&season=${SEASON_YEAR}`,
        {
          headers: { "x-apisports-key": apiKey },
          // Skip Next's built-in fetch cache so the cron always sees
          // fresh data; api-football's CDN is the rate-limit boundary.
          cache: "no-store",
        },
      )
      if (!res.ok) {
        logger.warn("api-football injuries fetch failed", { league: league.id, status: res.status })
        failedLeagues.push(league.id)
        continue
      }
      const body = (await res.json()) as ApiInjuriesResponse
      rows.push(...(body.response ?? []))
    } catch (err) {
      logger.warn("api-football injuries fetch threw", {
        league: league.id,
        error: err instanceof Error ? err.message : String(err),
      })
      failedLeagues.push(league.id)
    }
  }

  if (failedLeagues.length === LEAGUES.length) {
    return NextResponse.json({ error: "Upstream unreachable" }, { status: 502 })
  }
  const lookups = buildPlayerLookups()

  // Collapse to one row per seed player by taking the latest fixture
  // they're listed in. api-football returns one row per
  // (player, fixture) pair, so a player with two upcoming fixtures
  // shows up twice. Latest timestamp wins; that's the most recent
  // status assessment for them.
  type Pending = {
    playerId: string
    status: "out" | "doubtful" | "suspended"
    reason: string | null
    fixtureTimestamp: number
  }
  const byPlayer = new Map<string, Pending>()

  for (const row of rows) {
    const match = resolveSeedPlayer(row, lookups)
    if (!match) continue  // player isn't in our seed roster
    const next: Pending = {
      playerId: match.id,
      status: mapStatus(row.type),
      reason: row.reason,
      fixtureTimestamp: row.fixture.timestamp,
    }
    const existing = byPlayer.get(match.id)
    if (!existing || next.fixtureTimestamp > existing.fixtureTimestamp) {
      byPlayer.set(match.id, next)
    }
  }

  // Two-phase write:
  //   1. Delete api-football rows for players who NO LONGER appear
  //      in the feed (they recovered / suspension served).
  //   2. Upsert the new feed rows.
  // Manual rows (source = 'manual') are preserved across passes
  // even if the player isn't in the upstream feed — admin overrides
  // take precedence.
  const activeIds = Array.from(byPlayer.keys())
  let deleted = 0
  if (activeIds.length > 0) {
    const { count, error: delErr } = await db
      .from("player_status")
      .delete({ count: "exact" })
      .eq("source", "api-football")
      .not("player_id", "in", `(${activeIds.map((id) => `"${id}"`).join(",")})`)
    if (delErr) {
      logger.error("player-status delete-stale failed", { error: delErr.message })
    } else {
      deleted = count ?? 0
    }
  } else {
    // Feed empty — clean every api-football row (manual rows stay).
    const { count, error: delErr } = await db
      .from("player_status")
      .delete({ count: "exact" })
      .eq("source", "api-football")
    if (delErr) {
      logger.error("player-status full-delete failed", { error: delErr.message })
    } else {
      deleted = count ?? 0
    }
  }

  // Upsert the current feed. ON CONFLICT (player_id) DO UPDATE so a
  // player who shifts from out → doubtful (or vice versa) gets the
  // latest status without us needing to detect the diff.
  const upserts = Array.from(byPlayer.values()).map((p) => ({
    player_id: p.playerId,
    status: p.status,
    reason: p.reason,
    source: "api-football",
    updated_at: new Date().toISOString(),
  }))
  let upserted = 0
  if (upserts.length > 0) {
    const { error: upErr } = await db.from("player_status").upsert(upserts, { onConflict: "player_id" })
    if (upErr) {
      logger.error("player-status upsert failed", { error: upErr.message })
      return NextResponse.json({ error: "Upsert failed", upserted: 0, deleted }, { status: 500 })
    }
    upserted = upserts.length
  }

  logger.info("player-status sync complete", {
    feedRows: rows.length,
    upserted,
    deleted,
  })

  return NextResponse.json({
    feedRows: rows.length,
    upserted,
    deleted,
  })
}
