// Top-stats endpoint — powers the Dashboard's "Top Rated" rail.
//
// Returns the top N players per axis (goals / assists / saves /
// cards / defense), aggregating from match_scores. The dashboard
// renders one rail per axis, switching via dropdown.
//
// Axes (mirrors src/components/dashboard/dashboard-data.ts):
//   - goals    SUM(goals)
//   - assists  SUM(assists)
//   - saves    SUM(saves)
//   - cards    SUM(yellow_cards + red_cards * 3)
//              (reds weighted heavier — same shape as Sergio's
//              scoring; gives a "card-magnet" rail)
//   - defense  SUM(tackles_won + interceptions + blocks)
//              (same composition as Ngolo's scorer)
//
// Period:
//   - last-round: filter to MAX(matchday) (latest played round)
//   - all:        sum across every match
//
// DNPs (minutes_played = 0) are excluded so the rail can't be
// gamed by players who never took the field.
//
// Response shape mirrors what the dashboard renders + what
// /api/player-stats serves: the caller turns the playerId list
// into a Player[] via ALL_PLAYERS lookup, then fetches per-row
// stats from /api/player-stats for display.

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"

export const dynamic = "force-dynamic"
export const revalidate = 0

type Axis = "goals" | "assists" | "saves" | "cards" | "defense"
const VALID_AXES: Axis[] = ["goals", "assists", "saves", "cards", "defense"]

type Period = "all" | "last-round"

interface MatchScoreRow {
  player_id: string
  matchday: number
  minutes_played: number
  goals: number
  assists: number
  saves: number
  yellow_cards: number
  red_cards: number
  tackles_won: number
  interceptions: number
  blocks: number
}

function valueFor(axis: Axis, row: MatchScoreRow): number {
  switch (axis) {
    case "goals":   return row.goals
    case "assists": return row.assists
    case "saves":   return row.saves
    case "cards":   return row.yellow_cards + row.red_cards * 3
    case "defense": return row.tackles_won + row.interceptions + row.blocks
  }
}

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "read")
  if (rl) return rl

  const sp = req.nextUrl.searchParams
  const axisParam = (sp.get("axis") ?? "goals") as Axis
  if (!VALID_AXES.includes(axisParam)) {
    return NextResponse.json({ error: `axis must be one of ${VALID_AXES.join("|")}` }, { status: 400 })
  }
  const periodParam = (sp.get("period") ?? "last-round") as Period
  if (periodParam !== "all" && periodParam !== "last-round") {
    return NextResponse.json({ error: "period must be 'all' or 'last-round'" }, { status: 400 })
  }
  const limit = Math.min(Math.max(Number(sp.get("limit")) || 10, 1), 50)

  const db = getServiceClient()
  if (!db) return NextResponse.json({ players: [] })

  // Resolve the matchday filter. Last-round = max matchday in the
  // match_scores table (across all comps); all = no filter.
  let matchdayFilter: number | null = null
  if (periodParam === "last-round") {
    const { data: maxRow, error: maxErr } = await db
      .from("match_scores")
      .select("matchday")
      .order("matchday", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (maxErr) {
      logger.warn("[top-stats] matchday lookup failed", { error: maxErr.message })
    }
    matchdayFilter = (maxRow?.matchday as number | null) ?? null
    if (matchdayFilter === null) {
      // No fixtures played yet — empty rail is correct.
      return NextResponse.json({ players: [], axis: axisParam, period: periodParam })
    }
  }

  // Pull the columns we need only. Bounded to active matchday for
  // last-round (cheap) or full table for all (acceptable at WC scale —
  // 1500 players × ~9 matchdays × 22 starters/match ≈ 30k rows max).
  const cols = "player_id, matchday, minutes_played, goals, assists, saves, yellow_cards, red_cards, tackles_won, interceptions, blocks"
  let q = db.from("match_scores").select(cols).gt("minutes_played", 0)
  if (matchdayFilter !== null) q = q.eq("matchday", matchdayFilter)

  const { data, error } = await q
  if (error) {
    logger.error("[top-stats] fetch failed", { error: error.message })
    return NextResponse.json({ error: "fetch failed" }, { status: 500 })
  }

  const rows = (data ?? []) as MatchScoreRow[]
  if (rows.length === 0) {
    return NextResponse.json({ players: [], axis: axisParam, period: periodParam })
  }

  // Aggregate per player.
  const totals = new Map<string, number>()
  for (const row of rows) {
    const v = valueFor(axisParam, row)
    if (v === 0) continue                   // skip zero-stat rows
    totals.set(row.player_id, (totals.get(row.player_id) ?? 0) + v)
  }

  const sorted = Array.from(totals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([playerId, value]) => ({ playerId, value }))

  return NextResponse.json({
    players: sorted,
    axis: axisParam,
    period: periodParam,
    matchday: matchdayFilter,
  })
}
