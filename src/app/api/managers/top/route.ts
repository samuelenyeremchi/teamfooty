import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { calculateSquadStrength } from "@/lib/scoring"
import { logger } from "@/lib/logger"
import { WORLD_CUP_START } from "@/lib/utils"

// Real WC matchdays live in [1, 8]. The "most-recent matchday played"
// derivation must clamp here post-kickoff so practice slot 93 (highest
// matchday number in match_scores pre-WC) doesn't masquerade as a real
// matchday post-launch.
const WC_MATCHDAY_MAX = 8

// GET /api/managers/top?limit=10
//
// Top managers (users) by weighted score for the dashboard's
// Wunderkinds horizontal-swipe rail. Each card surfaces:
//   * gaffer (display name)
//   * last-round points (sum of starters' total_points from the most
//     recent matchday they played)
//   * squad strength
//   * formation
//
// Pre-tournament every user has weighted_score = 0; we filter to >0
// so the rail only appears once the leaderboard is meaningful.
//
// Public read-only — same scope as /api/dashboard.

const DEFAULT_LIMIT = 10
const MAX_LIMIT = 25

const STARTER_KEYS = [
  "gk_card_id",
  "def1_card_id", "def2_card_id", "def3_card_id", "def4_card_id",
  "mid1_card_id", "mid2_card_id", "mid3_card_id", "mid4_card_id",
  "fwd1_card_id", "fwd2_card_id", "fwd3_card_id",
] as const

export async function GET(req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ managers: [] })

  const limitParam = req.nextUrl.searchParams.get("limit")
  const parsed = limitParam ? parseInt(limitParam, 10) : DEFAULT_LIMIT
  const limit = Math.max(1, Math.min(MAX_LIMIT, Number.isFinite(parsed) ? parsed : DEFAULT_LIMIT))

  try {
    // 1. Top users by weighted_score (>0 only — pre-tournament noise filter)
    const { data: usersRaw } = await db
      .from("users")
      .select("id, display_name, weighted_score, total_points")
      .gt("weighted_score", 0)
      .order("weighted_score", { ascending: false })
      .limit(limit)

    const users = usersRaw ?? []
    if (users.length === 0) return NextResponse.json({ managers: [] })

    // 2. Squads — one per user, scoped to wc2026 competition.
    const userIds = users.map((u) => u.id)
    const { data: squads } = await db
      .from("squads")
      .select("user_id, formation_id, gk_card_id, def1_card_id, def2_card_id, def3_card_id, def4_card_id, mid1_card_id, mid2_card_id, mid3_card_id, mid4_card_id, fwd1_card_id, fwd2_card_id, fwd3_card_id, bench, captain_card_id")
      .eq("competition_id", "wc2026")
      .in("user_id", userIds)

    type SquadRow = NonNullable<typeof squads>[number]
    const squadByUser = new Map<string, SquadRow>()
    for (const s of squads ?? []) squadByUser.set(s.user_id, s)

    // 3. Resolve all card IDs for starters + bench in a single batched query.
    const cardIds = new Set<string>()
    for (const s of squads ?? []) {
      for (const k of STARTER_KEYS) {
        const id = s[k] as string | null | undefined
        if (id) cardIds.add(id)
      }
      const bench = Array.isArray(s.bench) ? s.bench : []
      bench.forEach((id) => { if (typeof id === "string" && id) cardIds.add(id) })
    }

    const { data: cardRows } = cardIds.size > 0
      ? await db
          .from("player_cards")
          .select("id, player_id")
          .in("id", Array.from(cardIds))
      : { data: [] }

    const cardById = new Map<string, { id: string; player_id: string }>()
    for (const c of cardRows ?? []) cardById.set(c.id, c)

    // 4. Last-round points per user — single batched match_scores
    //    fetch over all starter player_ids, then pick each user's
    //    max-matchday total client-side.
    const lastRoundByUser = await getLastRoundPoints(db, squadByUser, cardById)

    // 5. Build manager rows.
    const managers = users.map((u) => {
      const squad = squadByUser.get(u.id)
      const starterCards = squad
        ? STARTER_KEYS
            .map((k) => squad[k] as string | null | undefined)
            .filter((id): id is string => !!id)
            .map((id) => {
              const c = cardById.get(id)
              if (!c) return null
              const p = getPlayerById(c.player_id)
              if (!p) return null
              return { id: c.id, player: { rating: p.rating } }
            })
            .filter((x): x is { id: string; player: { rating: number } } => !!x)
        : []
      const benchIds = (squad?.bench && Array.isArray(squad.bench)) ? squad.bench : []
      const benchCards = benchIds
        .filter((id): id is string => typeof id === "string" && !!id)
        .map((id) => {
          const c = cardById.get(id)
          if (!c) return null
          const p = getPlayerById(c.player_id)
          if (!p) return null
          return { id: c.id, player: { rating: p.rating } }
        })
        .filter((x): x is { id: string; player: { rating: number } } => !!x)
      const squadStrength = calculateSquadStrength(starterCards, benchCards, squad?.captain_card_id ?? null)

      return {
        userId: u.id,
        displayName: u.display_name || `User-${u.id.slice(-4)}`,
        weightedScore: Math.round((Number(u.weighted_score) || 0) * 10) / 10,
        totalPoints: Math.round((Number(u.total_points) || 0) * 10) / 10,
        lastRoundPoints: lastRoundByUser.get(u.id) ?? 0,
        squadStrength,
        formation: squad?.formation_id ?? "1-3-3-1",
      }
    })

    return NextResponse.json({ managers })
  } catch (err) {
    logger.error("managers/top GET error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ managers: [] })
  }
}

// Compute each user's last-round points: sum of total_points across
// their current starter squad on the most-recent matchday in
// match_scores. Single batched fetch; aggregation in JS to avoid
// needing a custom SQL RPC for what's effectively a top-of-list
// dashboard read.
//
// Captain bonus is intentionally NOT applied here — the manager-card
// surface is a "what they scored last round" headline, not a
// strict-leaderboard recompute. Adds clarity (the value matches what
// users will see when they look at their own match log) without the
// complexity of cross-referencing each user's captain_card_id.
async function getLastRoundPoints(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any,
  squadByUser: Map<string, Record<string, unknown>>,
  cardById: Map<string, { id: string; player_id: string }>,
): Promise<Map<string, number>> {
  const result = new Map<string, number>()
  const playerIdsByUser = new Map<string, string[]>()
  const allPlayerIds = new Set<string>()

  for (const [userId, squad] of squadByUser) {
    const ids: string[] = []
    for (const k of STARTER_KEYS) {
      const cardId = squad[k] as string | null | undefined
      if (!cardId) continue
      const c = cardById.get(cardId)
      if (c) {
        ids.push(c.player_id)
        allPlayerIds.add(c.player_id)
      }
    }
    playerIdsByUser.set(userId, ids)
  }

  if (allPlayerIds.size === 0) return result

  const wcLive = Date.now() >= WORLD_CUP_START.getTime()
  let scoreQuery = db
    .from("match_scores")
    .select("player_id, matchday, total_points")
    .in("player_id", Array.from(allPlayerIds))
  if (wcLive) scoreQuery = scoreQuery.gte("matchday", 1).lte("matchday", WC_MATCHDAY_MAX)
  const { data: scores } = await scoreQuery

  type ScoreRow = { player_id: string; matchday: number | string; total_points: number | string }
  const allScores: ScoreRow[] = scores ?? []

  for (const [userId, playerIds] of playerIdsByUser) {
    if (playerIds.length === 0) {
      result.set(userId, 0)
      continue
    }
    const playerSet = new Set(playerIds)
    const userScores = allScores.filter((s) => playerSet.has(s.player_id))
    if (userScores.length === 0) {
      result.set(userId, 0)
      continue
    }
    const maxMd = Math.max(...userScores.map((s) => Number(s.matchday)))
    const lastRound = userScores
      .filter((s) => Number(s.matchday) === maxMd)
      .reduce((sum, s) => sum + Number(s.total_points ?? 0), 0)
    result.set(userId, Math.round(lastRound * 10) / 10)
  }

  return result
}
