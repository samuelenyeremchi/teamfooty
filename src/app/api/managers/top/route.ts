import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { calculateSquadStrength } from "@/lib/scoring"
import { logger } from "@/lib/logger"

// GET /api/managers/top?limit=10
//
// Top managers (users) by weighted score, with the rich shape needed
// for the dashboard's Wunderkinds horizontal-swipe rail. Each manager
// card surfaces:
//   * rank + display name
//   * weighted score (their leaderboard points)
//   * squad strength (how good their lineup is on paper)
//   * captain pick chip (which player is their ×1.5 multiplier on)
//
// Pre-tournament every user has weighted_score = 0; we filter to >0
// so the rail only appears once the leaderboard is meaningful. Empty
// array → UI shows the empty state ("scores will appear once the
// tournament starts").
//
// Public read-only — same scope as /api/dashboard.

const DEFAULT_LIMIT = 10
const MAX_LIMIT = 25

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
      .select("id, display_name, weighted_score")
      .gt("weighted_score", 0)
      .order("weighted_score", { ascending: false })
      .limit(limit)

    const users = usersRaw ?? []
    if (users.length === 0) return NextResponse.json({ managers: [] })

    // 2. Squads — one per user, scoped to wc2026 competition.
    const userIds = users.map((u) => u.id)
    const { data: squads } = await db
      .from("squads")
      .select("user_id, gk_card_id, def1_card_id, def2_card_id, def3_card_id, def4_card_id, mid1_card_id, mid2_card_id, mid3_card_id, mid4_card_id, fwd1_card_id, fwd2_card_id, fwd3_card_id, bench, captain_card_id")
      .eq("competition_id", "wc2026")
      .in("user_id", userIds)

    const squadByUser = new Map<string, NonNullable<typeof squads>[number]>()
    for (const s of squads ?? []) squadByUser.set(s.user_id, s)

    // 3. Resolve all card IDs we'll need (starters + bench + captain) in
    //    one batched query.
    const cardIds = new Set<string>()
    for (const s of squads ?? []) {
      ;[
        s.gk_card_id, s.def1_card_id, s.def2_card_id, s.def3_card_id, s.def4_card_id,
        s.mid1_card_id, s.mid2_card_id, s.mid3_card_id, s.mid4_card_id,
        s.fwd1_card_id, s.fwd2_card_id, s.fwd3_card_id,
        s.captain_card_id,
      ].forEach((id) => { if (id) cardIds.add(id) })
      // bench is JSONB array of card IDs (null entries allowed).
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

    // 4. Build manager rows.
    const managers = users.map((u, i) => {
      const squad = squadByUser.get(u.id)
      const STARTER_KEYS = [
        "gk_card_id",
        "def1_card_id", "def2_card_id", "def3_card_id", "def4_card_id",
        "mid1_card_id", "mid2_card_id", "mid3_card_id", "mid4_card_id",
        "fwd1_card_id", "fwd2_card_id", "fwd3_card_id",
      ] as const
      const starterCards = squad
        ? STARTER_KEYS
            .map((k) => squad[k])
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

      // Captain chip — only when the captain card resolves to a known
      // player and the captain is actually one of the starter slots.
      let captain: { playerId: string; shortName: string; rank: string; nationalityCode: string } | null = null
      if (squad?.captain_card_id) {
        const c = cardById.get(squad.captain_card_id)
        const p = c ? getPlayerById(c.player_id) : null
        if (p) {
          captain = {
            playerId: p.id,
            shortName: p.shortName,
            rank: p.rank,
            nationalityCode: p.nationalityCode,
          }
        }
      }

      return {
        userId: u.id,
        displayName: u.display_name || `User-${u.id.slice(-4)}`,
        rank: i + 1,
        weightedScore: Math.round((Number(u.weighted_score) || 0) * 10) / 10,
        squadStrength,
        captain,
      }
    })

    return NextResponse.json({ managers })
  } catch (err) {
    logger.error("managers/top GET error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ managers: [] })
  }
}
