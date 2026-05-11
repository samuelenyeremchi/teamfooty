import { NextRequest, NextResponse } from "next/server"
import { getAnonClient, getServiceClient } from "@/lib/supabase-server"
import { ALL_PLAYERS } from "@/data/players"
import type { Player, Position } from "@/types"
import { logger } from "@/lib/logger"
import { enforceRateLimit } from "@/lib/rate-limit"
import { WORLD_CUP_START } from "@/lib/utils"

// Real WC matchdays live in [1, 8]. Practice slots use [0, 93]. Post-
// kickoff we filter so practice rows don't bleed into Top Rated.
const WC_MATCHDAY_MAX = 8

// GET /api/players/top-stats?axis=goals|assists|saves|cards|setpiece|defense|passing
//                            &period=all|last-round&limit=12
//
// Returns the top N players ranked by a per-axis aggregate of their
// match_scores rows, weighted by position so a goalkeeper doesn't out-
// score forwards on the "goals" axis just by virtue of clean-sheet
// minutes etc.
//
// Drives the home dashboard's "Top rated" rail. Each axis maps to one
// or more match_scores stat columns:
//   goals     SUM(goals)
//   assists   SUM(assists)
//   saves     SUM(saves)
//   cards     SUM(yellow_cards) + SUM(red_cards)
//   setpiece  SUM(freekick_goals) + SUM(penalty_goals)
//   defense   SUM(tackles_won) + SUM(interceptions) + SUM(clearances)
//   passing   SUM(chances_created) + SUM(key_passes)
//
// Position weight is multiplied at the end so the ranking biases
// toward positions where the stat actually matters. Mirrors the
// weights in src/components/dashboard/dashboard-data.ts so the visible
// rail order matches the design intent.
//
// period=all (default) aggregates every matchday the player has rows
//   for. period=last-round filters to MAX(matchday) per player.

type Axis = "goals" | "assists" | "saves" | "cards" | "setpiece" | "defense" | "passing"

const POSITION_WEIGHTS: Record<Axis, Record<Position, number>> = {
  goals:    { FWD: 1.0, MID: 0.7, DEF: 0.3, GK: 0.1 },
  assists:  { MID: 1.0, FWD: 0.9, DEF: 0.7, GK: 0.1 },
  saves:    { GK: 1.0, DEF: 0, MID: 0, FWD: 0 },
  cards:    { DEF: 1.0, MID: 0.9, FWD: 0.5, GK: 0.2 },
  setpiece: { MID: 1.0, FWD: 0.7, DEF: 0.4, GK: 0.1 },
  defense:  { DEF: 1.0, MID: 0.8, FWD: 0.2, GK: 0.1 },
  passing:  { MID: 1.0, FWD: 0.8, DEF: 0.5, GK: 0.1 },
}

interface AxisRow {
  player_id: string
  matchday: number
  goals: number
  assists: number
  saves: number
  yellow_cards: number
  red_cards: number
  tackles_won: number
  interceptions: number
  clearances: number
  chances_created: number
  key_passes: number
  freekick_goals: number
  penalty_goals: number
}

interface TopStatPlayer extends Player {
  axisScore: number        // Position-weighted aggregate (the rail's sort key)
  rawScore: number         // Unweighted aggregate (handy for debugging / future tiles)
}

function isAxis(s: string | null): s is Axis {
  return s === "goals" || s === "assists" || s === "saves" || s === "cards" ||
         s === "setpiece" || s === "defense" || s === "passing"
}

function rawScoreFor(axis: Axis, r: AxisRow): number {
  switch (axis) {
    case "goals":    return Number(r.goals) || 0
    case "assists":  return Number(r.assists) || 0
    case "saves":    return Number(r.saves) || 0
    case "cards":    return (Number(r.yellow_cards) || 0) + (Number(r.red_cards) || 0)
    case "setpiece": return (Number(r.freekick_goals) || 0) + (Number(r.penalty_goals) || 0)
    case "defense":  return (Number(r.tackles_won) || 0) + (Number(r.interceptions) || 0) + (Number(r.clearances) || 0)
    case "passing":  return (Number(r.chances_created) || 0) + (Number(r.key_passes) || 0)
  }
}

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "read")
  if (rl) return rl

  const axisParam = req.nextUrl.searchParams.get("axis")
  if (!isAxis(axisParam)) {
    return NextResponse.json({ error: "axis must be one of goals/assists/saves/cards/setpiece/defense/passing" }, { status: 400 })
  }
  const axis: Axis = axisParam
  const period = req.nextUrl.searchParams.get("period") === "last-round" ? "last-round" : "all"
  const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? "12")
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 50) : 12

  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ players: [], axis, period })

  try {
    // Explicit upper bound on rows pulled — defaults to 1000 in
    // PostgREST otherwise, which would silently truncate once
    // practice accumulates many slots × players. 50k is comfortably
    // above worst-case (250 players × 94 practice slots ≈ 23.5k).
    const wcLive = Date.now() >= WORLD_CUP_START.getTime()
    let query = db
      .from("match_scores")
      .select(
        "player_id, matchday, goals, assists, saves, yellow_cards, red_cards, " +
          "tackles_won, interceptions, clearances, chances_created, key_passes, " +
          "freekick_goals, penalty_goals",
      )
      .gt("minutes_played", 0)
    if (wcLive) {
      query = query.gte("matchday", 1).lte("matchday", WC_MATCHDAY_MAX)
    }
    const { data: rows, error } = await query.range(0, 49_999)
    if (error) {
      logger.error("[top-stats] match_scores fetch failed", { error: error.message })
      return NextResponse.json({ players: [], axis, period })
    }

    const allRows = ((rows ?? []) as unknown) as AxisRow[]

    // For period=last-round, narrow each player's rows to their own
    // most recent matchday. Same logic as /api/player-stats — different
    // players may have different "last rounds".
    let scoped = allRows
    if (period === "last-round") {
      const maxByPlayer = new Map<string, number>()
      for (const r of allRows) {
        const cur = maxByPlayer.get(r.player_id) ?? -1
        if (r.matchday > cur) maxByPlayer.set(r.player_id, r.matchday)
      }
      scoped = allRows.filter((r) => r.matchday === maxByPlayer.get(r.player_id))
    }

    const rawByPlayer = new Map<string, number>()
    for (const r of scoped) {
      rawByPlayer.set(r.player_id, (rawByPlayer.get(r.player_id) ?? 0) + rawScoreFor(axis, r))
    }

    const playerById = new Map(ALL_PLAYERS.map((p) => [p.id, p]))
    const weights = POSITION_WEIGHTS[axis]
    const ranked: TopStatPlayer[] = Array.from(rawByPlayer.entries())
      .map(([playerId, rawScore]) => {
        const player = playerById.get(playerId)
        if (!player) return null
        const weight = weights[player.position]
        const axisScore = rawScore * weight
        return { ...player, axisScore: Math.round(axisScore * 10) / 10, rawScore }
      })
      .filter((p): p is TopStatPlayer => p !== null && p.axisScore > 0)
      .sort((a, b) => b.axisScore - a.axisScore)
      .slice(0, limit)

    return NextResponse.json(
      { players: ranked, axis, period, limit },
      // Cron writes every 30 min; the per-axis ranking changes slowly.
      // Mirror /api/players/in-form's cache so dashboard mounts share
      // a CDN hit when the axis dropdown toggles.
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } },
    )
  } catch (err) {
    logger.error("[top-stats] GET error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ players: [], axis, period })
  }
}
