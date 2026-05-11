import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { WORLD_CUP_START } from "@/lib/utils"

// Real WC matchdays live in [1, 8]. Once the WC kicks off, the match
// log shows only real matches; pre-WC it shows the practice slot rows.
const WC_MATCHDAY_MAX = 8

// GET /api/match-log?playerId=<player_id>
//
// Returns the per-fixture match log for a player — backs the composite
// modal's Match Log slide. Empty array pre-tournament. Public read-only;
// the data is non-sensitive (it's the same stat sheet you'd see on any
// stats site for the WC).
//
// We compute a derived "rating" per match from the real stats we have
// (goals/assists/clean sheet/MOTM/cards) since the free-tier match data
// provider doesn't supply one. When a paid provider lands the rating
// becomes a real Opta/WhoScored number — same field name, no UI change.
export async function GET(req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ matches: [] })

  const playerId = req.nextUrl.searchParams.get("playerId")
  if (!playerId) return NextResponse.json({ matches: [] })

  try {
    const wcLive = Date.now() >= WORLD_CUP_START.getTime()
    let q = db
      .from("match_scores")
      .select("match_id, matchday, opponent_tla, opponent_name, goals, assists, minutes_played, clean_sheet, yellow_cards, red_cards, man_of_the_match, total_points, chances_created, key_passes, pass_completion_pct, saves, goals_conceded, tackles_won, interceptions, blocks, clearances")
      .eq("player_id", playerId)
    if (wcLive) q = q.gte("matchday", 1).lte("matchday", WC_MATCHDAY_MAX)
    const { data: rows } = await q.order("matchday", { ascending: false })

    const matches = (rows ?? []).map((r) => {
      const goals = Number(r.goals ?? 0)
      const assists = Number(r.assists ?? 0)
      const minutes = Number(r.minutes_played ?? 0)
      const cleanSheet = !!r.clean_sheet
      const motm = !!r.man_of_the_match
      const yellow = Number(r.yellow_cards ?? 0)
      const red = Number(r.red_cards ?? 0)
      const points = Number(r.total_points ?? 0)
      return {
        matchId: r.match_id,
        matchday: Number(r.matchday),
        opponentTla: r.opponent_tla ?? null,
        opponentName: r.opponent_name ?? null,
        goals,
        assists,
        minutesPlayed: minutes,
        cleanSheet,
        manOfTheMatch: motm,
        yellowCards: yellow,
        redCards: red,
        totalPoints: points,
        // Aggregable per-position stats. Surfaced for the Stats slide's
        // season "Key stats" block (chances created, pass completion %,
        // saves, etc). Match Log slide doesn't render these directly.
        chancesCreated: Number(r.chances_created ?? 0),
        keyPasses: Number(r.key_passes ?? 0),
        passCompletionPct: r.pass_completion_pct == null ? null : Number(r.pass_completion_pct),
        saves: Number(r.saves ?? 0),
        goalsConceded: Number(r.goals_conceded ?? 0),
        tacklesWon: Number(r.tackles_won ?? 0),
        interceptions: Number(r.interceptions ?? 0),
        blocks: Number(r.blocks ?? 0),
        clearances: Number(r.clearances ?? 0),
        // Derived: estimate-rating until a paid provider supplies a real one.
        // Same field name later when real ratings land — UI doesn't change.
        rating: deriveMatchRating({ goals, assists, cleanSheet, motm, yellow, red, minutes }),
      }
    })

    return NextResponse.json({ matches })
  } catch (err) {
    logger.error("match-log GET error", { playerId, error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ matches: [] })
  }
}

// Pseudo-rating from real stats. Tuned so a clean-sheet defender lands
// around 7.5, a brace+MOTM forward around 9.0, a 0-pt benched player
// stays at the floor. Replaces the hash-noise rating that the seeded
// MatchLog used. When a paid provider lands this becomes the provider's
// number and `deriveMatchRating` is dropped.
function deriveMatchRating({
  goals, assists, cleanSheet, motm, yellow, red, minutes,
}: {
  goals: number; assists: number; cleanSheet: boolean; motm: boolean;
  yellow: number; red: number; minutes: number;
}): number {
  if (minutes <= 0) return 6.0
  let r = 6.5
  r += goals * 0.45
  r += assists * 0.30
  if (cleanSheet) r += 0.45
  if (motm) r += 0.55
  r -= yellow * 0.15
  r -= red * 0.80
  return Math.max(6.0, Math.min(9.5, Math.round(r * 10) / 10))
}
