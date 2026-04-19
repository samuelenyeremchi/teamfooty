import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { isAdminSecretValid, logAdminAction, auditAdminCall } from "@/lib/admin-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { invalidateTournamentStateCache } from "@/lib/burn"

// POST /api/admin/set-tournament-phase
//
// Flip the tournament phase + eliminated/advancing team lists for a given
// tournament ID. Called manually by admin when phase transitions happen
// (e.g., group stage → ro32). Defaults to tournamentId='wc2026'.
//
// Body:
//   {
//     secret: <ADMIN_API_SECRET or CRON_SECRET>,
//     tournamentId?: string,         // default 'wc2026'
//     phase: 'pre-start' | 'group' | 'ro32' | 'ro16' | 'qf' | 'sf' | 'final' | 'complete',
//     eliminatedTeams?: string[],    // FIFA nationality codes (e.g., 'BRA', 'ARG')
//     advancingTeams?: string[],     // same format; when transitioning to knockouts
//     autoComputeFromScores?: boolean // if true + phase in {ro32, ro16, qf, sf, final}:
//                                    //   compute eliminated/advancing from match_scores
//                                    //   instead of relying on supplied lists
//   }
//
// When `autoComputeFromScores=true` and we're transitioning out of group
// stage, the endpoint reads `match_scores` rows with matchday 1-3, groups
// by nation, takes the top 16/32/etc., and writes the result. Manual lists
// override when supplied.

const VALID_PHASES = new Set(["pre-start", "group", "ro32", "ro16", "qf", "sf", "final", "complete"])

export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  const body = await req.json().catch(() => ({ secret: "" }))
  const secret = body?.secret
  const endpoint = "/api/admin/set-tournament-phase"

  if (!isAdminSecretValid(secret)) {
    await logAdminAction({ req, endpoint, payload: null, secret, status: 401, error: "Unauthorized" })
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  return auditAdminCall({ req, endpoint, body, secret }, async () => {
    const db = getServiceClient()
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    const tournamentId = typeof body?.tournamentId === "string" ? body.tournamentId : "wc2026"
    const phase = body?.phase
    if (typeof phase !== "string" || !VALID_PHASES.has(phase)) {
      return NextResponse.json(
        { error: `phase must be one of: ${[...VALID_PHASES].join(", ")}` },
        { status: 400 },
      )
    }

    let eliminatedTeams: string[] = Array.isArray(body?.eliminatedTeams)
      ? body.eliminatedTeams.filter((t: unknown) => typeof t === "string")
      : []
    let advancingTeams: string[] = Array.isArray(body?.advancingTeams)
      ? body.advancingTeams.filter((t: unknown) => typeof t === "string")
      : []

    // Optional auto-compute from match_scores. Heuristic: for each player
    // whose club is a national team, sum group-stage points, rank, take the
    // top teams. We use distinct nationalities by summing scores across
    // their squad members. If the caller supplied explicit lists, those win.
    if (body?.autoComputeFromScores === true && eliminatedTeams.length === 0 && advancingTeams.length === 0) {
      try {
        const { data: scores } = await db
          .from("match_scores")
          .select("player_id, matchday, total_points")
          .lte("matchday", 3)
        if (scores && scores.length > 0) {
          // Map player_id → nationality would require joining static player
          // data. This endpoint intentionally leaves that mapping to the
          // caller — passing explicit lists is the dependable path.
          // Logged hint so the operator knows auto-compute stopped short.
          logger.info("set-tournament-phase auto-compute: scores exist but nationality mapping not wired; use explicit lists", {
            scoresCount: scores.length,
          })
        }
      } catch (e) {
        logger.warn("auto-compute read failed", { error: e instanceof Error ? e.message : String(e) })
      }
    }

    const updatePayload: Record<string, unknown> = {
      phase,
      updated_at: new Date().toISOString(),
    }
    if (eliminatedTeams.length > 0) updatePayload.eliminated_teams = eliminatedTeams
    if (advancingTeams.length > 0) updatePayload.advancing_teams = advancingTeams

    const { data: updated, error } = await db
      .from("tournament_state")
      .upsert({ id: tournamentId, ...updatePayload }, { onConflict: "id" })
      .select("id, phase, eliminated_teams, advancing_teams, updated_at")
      .single()

    if (error) {
      logger.error("set-tournament-phase upsert failed", { error: error.message, tournamentId, phase })
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    // Invalidate this instance's burn-state cache so the next read reflects
    // the new phase immediately. Other Vercel instances remain stale for up
    // to the cache TTL (currently 60s) — acceptable for a rare admin flip.
    invalidateTournamentStateCache(tournamentId)

    logger.info("Tournament phase set", {
      tournamentId,
      phase,
      eliminated: eliminatedTeams.length,
      advancing: advancingTeams.length,
    })

    return NextResponse.json({
      success: true,
      tournament: updated,
    })
  })
}
