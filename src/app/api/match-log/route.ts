import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"

// GET /api/match-log?playerId=<player_id>
//
// Returns the per-fixture match log for a player — backs the composite
// modal's Match Log slide. Empty array pre-tournament. Public read-only;
// the data is non-sensitive (it's the same stat sheet you'd see on any
// stats site for the WC).
//
// No synthesised rating — the bar chart highlights standout fixtures
// off Vicente's total_points (≥ 8 = highlight) which is the real
// fantasy-points signal anyway. Per-match Opta/WhoScored ratings can
// land later as a separate field without touching this contract.

export async function GET(req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ matches: [] })

  const playerId = req.nextUrl.searchParams.get("playerId")
  if (!playerId) return NextResponse.json({ matches: [] })

  try {
    const { data: rows } = await db
      .from("match_scores")
      .select("match_id, matchday, opponent_tla, opponent_name, goals, assists, minutes_played, clean_sheet, yellow_cards, red_cards, total_points, key_passes, pass_completion_pct, saves, goals_conceded, tackles_won, interceptions, blocks, shots_on_target, dribbles_completed, penalty_goals")
      .eq("player_id", playerId)
      .order("matchday", { ascending: false })

    const matches = (rows ?? []).map((r) => {
      return {
        matchId: r.match_id,
        matchday: Number(r.matchday),
        opponentTla: r.opponent_tla ?? null,
        opponentName: r.opponent_name ?? null,
        goals: Number(r.goals ?? 0),
        assists: Number(r.assists ?? 0),
        minutesPlayed: Number(r.minutes_played ?? 0),
        cleanSheet: !!r.clean_sheet,
        yellowCards: Number(r.yellow_cards ?? 0),
        redCards: Number(r.red_cards ?? 0),
        totalPoints: Number(r.total_points ?? 0),
        keyPasses: Number(r.key_passes ?? 0),
        passCompletionPct: r.pass_completion_pct == null ? null : Number(r.pass_completion_pct),
        saves: Number(r.saves ?? 0),
        goalsConceded: Number(r.goals_conceded ?? 0),
        tacklesWon: Number(r.tackles_won ?? 0),
        interceptions: Number(r.interceptions ?? 0),
        blocks: Number(r.blocks ?? 0),
        shotsOnTarget: Number(r.shots_on_target ?? 0),
        dribblesCompleted: Number(r.dribbles_completed ?? 0),
        penaltyGoals: Number(r.penalty_goals ?? 0),
      }
    })

    return NextResponse.json({ matches })
  } catch (err) {
    logger.error("match-log GET error", { playerId, error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ matches: [] })
  }
}
