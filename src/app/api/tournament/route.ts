import { NextRequest, NextResponse } from "next/server"
import { getActiveTournament, getStandings } from "@/lib/tournament-data"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { WORLD_CUP_START } from "@/lib/utils"
import type { MatchFixture } from "@/types/fixtures"

// GET /api/tournament
//
// Returns the active tournament bundle plus computed standings in a
// single payload. Public read — fixtures/standings/bracket are not
// user-scoped and the dataset is small (~10 KB). Single fetch keeps
// the /fixtures page snappy; live updates land via a future
// /api/tournament/live route.
//
// Source today: WC '22 reference data baked into src/data/. As soon
// as the live provider key (api-football / football-data) lands and
// the mock-tourney cycle starts, tournament-data.ts will swap source
// without changing this route's contract.
//
// Pre-WC (phase = "pre"), the bundle's matches[] is empty by design.
// We hydrate it here with rows from practice_matches so the Matches
// tab surfaces the warmup round-robin. On June 11 the bundle flips
// to real WC fixtures and this DB-merge no-ops.

interface PracticeMatchRow {
  id: string
  slot: number
  home_code: string
  away_code: string
  home_goals: number
  away_goals: number
  kickoff_utc: string
  match_date: string
}

async function loadPracticeMatches(): Promise<MatchFixture[]> {
  const db = getServiceClient()
  if (!db) return []
  const { data, error } = await db
    .from("practice_matches")
    .select("id, slot, home_code, away_code, home_goals, away_goals, kickoff_utc, match_date")
    .order("slot", { ascending: true })
  if (error) {
    logger.error("[/api/tournament] practice_matches fetch failed", { error: error.message })
    return []
  }
  return ((data ?? []) as PracticeMatchRow[]).map((row) => ({
    id: row.id,
    stage: "group",
    // Group two 12-match slots per day (slot 0+1 = matchday 1, slot
    // 2+3 = matchday 2, ...) so the Matches tab's matchday slider
    // tops out at ~47 chips instead of 94. Each chip still shows
    // 24 matches grouped by date underneath.
    matchday: Math.floor(row.slot / 2) + 1,
    date: row.match_date,
    kickoffUtc: row.kickoff_utc,
    homeCode: row.home_code,
    awayCode: row.away_code,
    homeScore: row.home_goals,
    awayScore: row.away_goals,
    status: "ft",
  }))
}

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "read")
  if (rl) return rl

  const bundle = getActiveTournament()
  const standings = getStandings()

  // Practice matches augment the bundle when the real WC schedule is
  // still empty. Standings are computed from the bundle's matches
  // (not from practice rows), since practice matches don't slot into
  // the FIFA group structure.
  //
  // Two gates: bundle.matches must be empty (data-driven swap on June
  // 11 when real WC fixtures load) AND we must still be pre-kickoff
  // (defence in depth in case the operator forgets to populate the
  // real fixture list — better to show empty than to keep surfacing
  // stale practice matches post-launch).
  const preWc = Date.now() < WORLD_CUP_START.getTime()
  const practiceMatches =
    preWc && bundle.matches.length === 0 ? await loadPracticeMatches() : []

  return NextResponse.json(
    {
      tournament: bundle.tournament,
      teams: bundle.teams,
      groups: bundle.groups,
      matches: practiceMatches.length > 0 ? practiceMatches : bundle.matches,
      bracket: bundle.bracket,
      standings,
    },
    {
      headers: {
        // Static today; loosen when the cycle goes live.
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    },
  )
}
