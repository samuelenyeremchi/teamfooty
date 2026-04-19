import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { isAdminSecretValid, logAdminAction, auditAdminCall } from "@/lib/admin-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { invalidateTournamentStateCache } from "@/lib/burn"
import { ALL_PLAYERS } from "@/data/players"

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
//     autoComputeFromScores?: boolean // if true + phase in knockouts: compute
//                                    //   eliminated/advancing from match_scores.
//                                    //   Ignored if either list is explicitly passed.
//   }
//
// Absent vs empty: a field that's ABSENT from the body leaves the DB row's
// corresponding column untouched. An explicit `[]` CLEARS the list. This
// distinction lets the admin roll back to pre-start cleanly.

const VALID_PHASES = new Set(["pre-start", "group", "ro32", "ro16", "qf", "sf", "final", "complete"])

// Build the valid nationality code set once at module load. Any team code
// the admin passes must belong to a player we actually know about.
const VALID_NATIONALITY_CODES: Set<string> = new Set(
  ALL_PLAYERS.map((p) => p.nationalityCode),
)

function normalizeTeamCodes(
  input: unknown,
): { provided: boolean; codes: string[]; invalid: string[] } {
  if (input === undefined) return { provided: false, codes: [], invalid: [] }
  if (!Array.isArray(input)) return { provided: true, codes: [], invalid: [] }
  const codes: string[] = []
  const invalid: string[] = []
  for (const raw of input) {
    if (typeof raw !== "string") continue
    const code = raw.trim().toUpperCase()
    if (!code) continue
    if (VALID_NATIONALITY_CODES.has(code)) codes.push(code)
    else invalid.push(raw)
  }
  return { provided: true, codes, invalid }
}

// Knockout phases where auto-compute makes sense. In group stage the
// tournament isn't over yet; in pre-start / complete there's nothing to
// compute.
const AUTOCOMPUTE_PHASES = new Set(["ro32", "ro16", "qf", "sf", "final", "complete"])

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

    const eliminated = normalizeTeamCodes(body?.eliminatedTeams)
    const advancing = normalizeTeamCodes(body?.advancingTeams)

    if (eliminated.invalid.length > 0 || advancing.invalid.length > 0) {
      return NextResponse.json(
        {
          error: "Unknown nationality codes",
          invalidEliminated: eliminated.invalid,
          invalidAdvancing: advancing.invalid,
          hint: "Codes must match a player nationality code in our roster (e.g., 'BRA', 'ARG', 'FRA').",
        },
        { status: 400 },
      )
    }

    let autoComputed = false
    if (
      body?.autoComputeFromScores === true &&
      AUTOCOMPUTE_PHASES.has(phase) &&
      !eliminated.provided &&
      !advancing.provided
    ) {
      const computed = await computeTeamsFromScores(db)
      if (computed) {
        eliminated.codes = computed.eliminated
        eliminated.provided = true
        advancing.codes = computed.advancing
        advancing.provided = true
        autoComputed = true
        logger.info("set-tournament-phase auto-computed team lists", {
          tournamentId,
          phase,
          eliminated: computed.eliminated.length,
          advancing: computed.advancing.length,
        })
      } else {
        return NextResponse.json(
          {
            error: "autoComputeFromScores requested but no match_scores data exists yet",
            code: "NO_SCORES",
          },
          { status: 409 },
        )
      }
    }

    // Build the update payload. "provided" means the client explicitly passed
    // the field (including []), so we write it; absent fields leave the DB
    // column untouched.
    const updatePayload: Record<string, unknown> = {
      phase,
      updated_at: new Date().toISOString(),
    }
    if (eliminated.provided) updatePayload.eliminated_teams = eliminated.codes
    if (advancing.provided) updatePayload.advancing_teams = advancing.codes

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
      eliminatedChanged: eliminated.provided,
      eliminatedCount: eliminated.codes.length,
      advancingChanged: advancing.provided,
      advancingCount: advancing.codes.length,
      autoComputed,
    })

    return NextResponse.json({
      success: true,
      tournament: updated,
      autoComputed,
    })
  })
}

// Compute eliminated/advancing team codes from group-stage match_scores.
// Sum total_points per player over matchdays 1–3, roll up by nationality
// (via the static ALL_PLAYERS lookup), rank nations, split top half vs
// bottom half. Returns null if no scores exist yet.
async function computeTeamsFromScores(
  db: ReturnType<typeof getServiceClient>,
): Promise<{ eliminated: string[]; advancing: string[] } | null> {
  if (!db) return null
  const { data: scores, error } = await db
    .from("match_scores")
    .select("player_id, matchday, total_points")
    .lte("matchday", 3)
  if (error) {
    logger.warn("auto-compute: match_scores read failed", { error: error.message })
    return null
  }
  if (!scores || scores.length === 0) return null

  const playerNationality: Map<string, string> = new Map(
    ALL_PLAYERS.map((p) => [p.id, p.nationalityCode]),
  )
  const pointsByNation: Map<string, number> = new Map()
  for (const s of scores) {
    const nat = playerNationality.get(s.player_id as string)
    if (!nat) continue
    const pts = Number(s.total_points) || 0
    pointsByNation.set(nat, (pointsByNation.get(nat) || 0) + pts)
  }

  if (pointsByNation.size === 0) return null

  const ranked = [...pointsByNation.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([nat]) => nat)

  // For a canonical WC 2026 knockout (32 teams from 48 group-stage), the top
  // 32 advance. For smaller computed sets (e.g., limited to teams we have
  // data for), take the top half and call the rest eliminated.
  const advancing = ranked.slice(0, Math.ceil(ranked.length / 2))
  const eliminated = ranked.slice(Math.ceil(ranked.length / 2))

  return { eliminated, advancing }
}
