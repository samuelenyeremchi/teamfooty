import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { type PlayerBrowseStats, EMPTY_BROWSE_STATS } from "@/lib/player-browse-stats"
import { WORLD_CUP_START } from "@/lib/utils"

// Real WC matchdays live in [1, 8]. Practice slots use [0, 93]. Once
// the WC kicks off, post-WC reads must clamp matchday or the
// period=last-round MAX(matchday) derivation would lock onto practice
// slot 93 forever instead of the real Final.
const WC_MATCHDAY_MAX = 8

// GET /api/player-stats?ids=playerId1,playerId2,...&period=all|last-round
//
// Aggregates per-player tournament stats from `match_scores`. Powers
// the marketplace browse rows — each row surfaces 3 sort/position-
// relevant stat cells beside the mini card (goals/assists/points for
// FWD by default, tackles/interceptions/points for DEF, etc.).
//
// period=all (default) returns sums across every matchday the player
//   has appeared in.
// period=last-round filters to MAX(matchday) only — the most recent
//   completed round.
//
// Public read-only — same scope as /api/avg-points and /api/match-log.
//
// Pre-tournament every player returns null fields; the UI renders
// "—" for those cells.
//
// Scaffold-only fields (shot_attempts, fouls_made, recoveries) are
// NOT computed here — the underlying source doesn't track them yet.
// The row UI carries placeholders that will light up once the data
// feed lands.

interface ScoreRow {
  player_id: string
  matchday: number
  minutes_played: number
  goals: number
  assists: number
  yellow_cards: number
  red_cards: number
  clean_sheet: boolean
  saves: number
  goals_conceded: number
  tackles_won: number
  interceptions: number
  clearances: number
  chances_created: number
  key_passes: number
  pass_completion_pct: number
  shots_on_target: number
  total_points: number
}

export async function GET(req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ stats: {} })

  const idsParam = req.nextUrl.searchParams.get("ids")
  if (!idsParam) return NextResponse.json({ stats: {} })

  // Cap input list size — defensive against abuse / runaway queries.
  // Browse rows visible at once are bounded by `displayCount` (default
  // 24, max 100ish via "load more"); 200 covers any reasonable batch.
  const ids = idsParam
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 200)
  if (ids.length === 0) return NextResponse.json({ stats: {} })

  const period = req.nextUrl.searchParams.get("period") === "last-round" ? "last-round" : "all"

  try {
    const wcLive = Date.now() >= WORLD_CUP_START.getTime()
    let query = db
      .from("match_scores")
      .select(
        "player_id, matchday, minutes_played, goals, assists, yellow_cards, red_cards, " +
          "clean_sheet, saves, goals_conceded, tackles_won, interceptions, clearances, " +
          "chances_created, key_passes, pass_completion_pct, shots_on_target, total_points",
      )
      .in("player_id", ids)
      .gt("minutes_played", 0)
    if (wcLive) query = query.gte("matchday", 1).lte("matchday", WC_MATCHDAY_MAX)
    const { data: rows, error } = await query

    if (error) {
      logger.error("player-stats fetch failed", { error: error.message })
      return NextResponse.json({ stats: {} })
    }

    const allRows = ((rows ?? []) as unknown) as ScoreRow[]
    // For period=last-round, filter each player's rows to their own
    // most-recent matchday. Different players may have different
    // "last rounds" if one team has played an extra game — using a
    // global MAX across all rows would zero out everyone whose last
    // game wasn't on that matchday.
    let scopedRows = allRows
    if (period === "last-round") {
      const maxByPlayer = new Map<string, number>()
      for (const r of allRows) {
        const cur = maxByPlayer.get(r.player_id) ?? -1
        if (r.matchday > cur) maxByPlayer.set(r.player_id, r.matchday)
      }
      scopedRows = allRows.filter((r) => r.matchday === maxByPlayer.get(r.player_id))
    }

    // Aggregate sums + averages per player. pass_completion_pct is
    // averaged across rows (weighted by minutes would be more
    // accurate but the per-match figure is already minute-adjusted
    // by the data feed).
    interface Acc {
      goals: number
      assists: number
      points: number
      keyPasses: number
      chancesCreated: number
      tackles: number
      interceptions: number
      clearances: number
      saves: number
      cleanSheets: number
      goalsConceded: number
      yellowCards: number
      redCards: number
      shotsOnTarget: number
      passPctSum: number
      passPctCount: number
    }
    const sums = new Map<string, Acc>()
    for (const r of scopedRows) {
      const pid = r.player_id
      const acc = sums.get(pid) ?? {
        goals: 0,
        assists: 0,
        points: 0,
        keyPasses: 0,
        chancesCreated: 0,
        tackles: 0,
        interceptions: 0,
        clearances: 0,
        saves: 0,
        cleanSheets: 0,
        goalsConceded: 0,
        yellowCards: 0,
        redCards: 0,
        shotsOnTarget: 0,
        passPctSum: 0,
        passPctCount: 0,
      }
      acc.goals += Number(r.goals) || 0
      acc.assists += Number(r.assists) || 0
      acc.points += Number(r.total_points) || 0
      acc.keyPasses += Number(r.key_passes) || 0
      acc.chancesCreated += Number(r.chances_created) || 0
      acc.tackles += Number(r.tackles_won) || 0
      acc.interceptions += Number(r.interceptions) || 0
      acc.clearances += Number(r.clearances) || 0
      acc.saves += Number(r.saves) || 0
      acc.cleanSheets += r.clean_sheet ? 1 : 0
      acc.goalsConceded += Number(r.goals_conceded) || 0
      acc.yellowCards += Number(r.yellow_cards) || 0
      acc.redCards += Number(r.red_cards) || 0
      acc.shotsOnTarget += Number(r.shots_on_target) || 0
      const pct = Number(r.pass_completion_pct) || 0
      if (pct > 0) {
        acc.passPctSum += pct
        acc.passPctCount += 1
      }
      sums.set(pid, acc)
    }

    const stats: Record<string, PlayerBrowseStats> = {}
    for (const id of ids) {
      const acc = sums.get(id)
      if (!acc) {
        // Player has no rows yet (pre-tournament or hasn't played).
        stats[id] = { ...EMPTY_BROWSE_STATS }
        continue
      }
      stats[id] = {
        goals: acc.goals,
        assists: acc.assists,
        points: Math.round(acc.points * 10) / 10,
        keyPasses: acc.keyPasses,
        chancesCreated: acc.chancesCreated,
        tackles: acc.tackles,
        interceptions: acc.interceptions,
        clearances: acc.clearances,
        saves: acc.saves,
        cleanSheets: acc.cleanSheets,
        goalsConceded: acc.goalsConceded,
        yellowCards: acc.yellowCards,
        redCards: acc.redCards,
        passCompletionPct: acc.passPctCount > 0
          ? Math.round((acc.passPctSum / acc.passPctCount) * 10) / 10
          : null,
        shotsOnTarget: acc.shotsOnTarget,
        // Scaffold — no data source yet.
        shotAttempts: null,
        foulsMade: null,
        recoveries: null,
        spGoals: null,
        spAssists: null,
      }
    }

    return NextResponse.json({ stats, period })
  } catch (err) {
    logger.error("player-stats GET error", {
      error: err instanceof Error ? err.message : String(err),
    })
    return NextResponse.json({ stats: {} })
  }
}
