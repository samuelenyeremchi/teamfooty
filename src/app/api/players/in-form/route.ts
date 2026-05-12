// In Form This Week — the dashboard's first rail of player tiles.
//
// Ranks players by Vicente's total_points scored on the latest played
// matchday. Sibling to /api/players/top-stats, which ranks by a
// specific stat axis (goals / assists / saves / cards / defense); In
// Form ranks by the headline "who scored the most fantasy points
// last week" signal instead.
//
// Returns the top N player IDs + their last-round points. The
// dashboard maps the IDs back to Player records via ALL_PLAYERS and
// then fetches per-row stats from /api/player-stats?period=last-round
// for the tile rendering (rating + nationality + position chips +
// per-stat breakdown).
//
// Pre-tournament the latest matchday has no rows, so this returns
// an empty list. The rail renders its empty state until practice
// MD1 fires.

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"

export const dynamic = "force-dynamic"
export const revalidate = 0

interface MatchScoreRow {
  player_id: string
  matchday: number
  total_points: number | string
}

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "read")
  if (rl) return rl

  const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit")) || 10, 1), 50)

  const db = getServiceClient()
  if (!db) return NextResponse.json({ players: [], matchday: null })

  // Find the latest matchday with any played fixtures. Skip rows
  // where minutes_played=0 (DNPs don't count toward "in form").
  const { data: latest, error: latestErr } = await db
    .from("match_scores")
    .select("matchday")
    .gt("minutes_played", 0)
    .order("matchday", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (latestErr) {
    logger.warn("[in-form] latest matchday lookup failed", { error: latestErr.message })
  }
  const matchday = (latest?.matchday as number | null) ?? null
  if (matchday === null) {
    return NextResponse.json({ players: [], matchday: null })
  }

  // Sum total_points per player for the latest matchday. A player
  // may appear in more than one fixture on the same matchday during
  // the practice tournament (impossible in real WC; defensive sum).
  const { data, error } = await db
    .from("match_scores")
    .select("player_id, matchday, total_points")
    .eq("matchday", matchday)
    .gt("minutes_played", 0)

  if (error) {
    logger.error("[in-form] fetch failed", { error: error.message })
    return NextResponse.json({ error: "fetch failed" }, { status: 500 })
  }

  const totals = new Map<string, number>()
  for (const row of (data ?? []) as MatchScoreRow[]) {
    const pts = Number(row.total_points) || 0
    if (pts <= 0) continue
    totals.set(row.player_id, (totals.get(row.player_id) ?? 0) + pts)
  }

  const players = Array.from(totals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([playerId, points]) => ({ playerId, points: Math.round(points * 10) / 10 }))

  return NextResponse.json({ players, matchday })
}
