import { NextRequest, NextResponse } from "next/server"
import { getAnonClient, getServiceClient } from "@/lib/supabase-server"
import { ALL_PLAYERS } from "@/data/players"
import type { Player } from "@/types"
import { logger } from "@/lib/logger"
import { enforceRateLimit } from "@/lib/rate-limit"

// GET /api/players/in-form?slots=10&limit=12
//
// Returns the top N players by SUM(total_points) across the last
// `slots` matchdays in match_scores. Drives the home dashboard's
// "In Form This Week" rail.
//
// Pre-WC the practice cron writes match_scores rows tagged with
// matchday = slot index (0..93). "Last 10 slots" approximates "last
// 5 days of practice" since the cron advances ~2 slots/day. Once the
// real WC starts, matchday becomes 1..8 (MD1..F) and slots=3 maps
// cleanly to "the most recent matchday plus the two before it".
//
// Returns Player objects (lookup against ALL_PLAYERS) so the rail can
// render PlayerCardComponent + points chip without a second fetch.
// Players with zero/empty match_scores fall out — no padding with
// rating-based ranking.

interface InFormRow {
  player_id: string
  matchday: number
  total_points: number
}

interface InFormPlayer extends Player {
  formPoints: number       // Sum across the window — exposed for the +N pts chip
}

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "read")
  if (rl) return rl

  const slotsParam = Number(req.nextUrl.searchParams.get("slots") ?? "10")
  const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? "12")
  const windowSlots = Number.isFinite(slotsParam) && slotsParam > 0 ? Math.min(slotsParam, 30) : 10
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 50) : 12

  const db = getAnonClient() || getServiceClient()
  if (!db) {
    return NextResponse.json({ players: [], windowSlots, fromMatchday: null, toMatchday: null })
  }

  try {
    // Find the most recent matchday with rows. Cheap — single-row read.
    const { data: maxRow } = await db
      .from("match_scores")
      .select("matchday")
      .order("matchday", { ascending: false })
      .limit(1)
      .maybeSingle()
    const maxMatchday = (maxRow?.matchday as number | undefined) ?? null
    if (maxMatchday === null) {
      return NextResponse.json({ players: [], windowSlots, fromMatchday: null, toMatchday: null })
    }

    const fromMatchday = Math.max(0, maxMatchday - windowSlots + 1)

    // Pull all rows in the window. ~250 players × 10 slots ≈ 2.5k rows
    // — JS aggregation is fine at this scale. Explicit upper bound
    // belt-and-braces against PostgREST's default 1000 row cap.
    const { data: rows, error } = await db
      .from("match_scores")
      .select("player_id, matchday, total_points")
      .gte("matchday", fromMatchday)
      .lte("matchday", maxMatchday)
      .range(0, 49_999)
    if (error) {
      logger.error("[in-form] match_scores fetch failed", { error: error.message })
      return NextResponse.json({ players: [], windowSlots, fromMatchday, toMatchday: maxMatchday })
    }

    const byPlayer = new Map<string, number>()
    for (const r of (rows ?? []) as InFormRow[]) {
      const cur = byPlayer.get(r.player_id) ?? 0
      byPlayer.set(r.player_id, cur + (Number(r.total_points) || 0))
    }

    const playerById = new Map(ALL_PLAYERS.map((p) => [p.id, p]))
    const ranked: InFormPlayer[] = Array.from(byPlayer.entries())
      .map(([playerId, formPoints]) => {
        const player = playerById.get(playerId)
        if (!player) return null
        return { ...player, formPoints: Math.round(formPoints * 10) / 10 }
      })
      .filter((p): p is InFormPlayer => p !== null && p.formPoints > 0)
      .sort((a, b) => b.formPoints - a.formPoints)
      .slice(0, limit)

    return NextResponse.json(
      { players: ranked, windowSlots, fromMatchday, toMatchday: maxMatchday },
      // Practice cron writes new match_scores every 30 min; a 60s
      // CDN cache + 5min stale-while-revalidate keeps the dashboard
      // snappy without serving truly stale rankings.
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } },
    )
  } catch (err) {
    logger.error("[in-form] GET error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ players: [], windowSlots, fromMatchday: null, toMatchday: null })
  }
}
