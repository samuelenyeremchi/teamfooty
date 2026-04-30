import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { logger } from "@/lib/logger"

// GET /api/collection?userId=xxx — view a user's public card collection
//
// Returns the user's basic identity (display name + season totals) +
// their collection. Used by:
//   * Settings drawer / hot pages that need a lightweight user lookup
//   * The PublicProfile component (/u/[userId]) which uses this as
//     its single fetch.
//
// `lastRoundPoints` is computed on demand: sum of starters'
// total_points on the most recent matchday in their match_scores.
// 0 pre-tournament. Captain bonus intentionally not applied here —
// the surface is a "what they scored last round" headline, not a
// strict-leaderboard recompute.

const STARTER_KEYS = [
  "gk_card_id",
  "def1_card_id", "def2_card_id", "def3_card_id", "def4_card_id",
  "mid1_card_id", "mid2_card_id", "mid3_card_id", "mid4_card_id",
  "fwd1_card_id", "fwd2_card_id", "fwd3_card_id",
] as const

export async function GET(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ cards: [], user: null })

  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ cards: [], user: null })

  try {
    // User identity + season totals
    const { data: user } = await db
      .from("users")
      .select("id, display_name, avatar_url, total_points, weighted_score")
      .eq("id", userId)
      .single()

    // Their cards
    const { data: dbCards } = await db
      .from("player_cards")
      .select("id, player_id, is_listed, list_price")
      .eq("owner_id", userId)
      .order("acquired_at", { ascending: false })

    const cards = (dbCards || []).map((c) => {
      const player = getPlayerById(c.player_id)
      if (!player) return null
      return {
        id: c.id,
        playerId: c.player_id,
        playerName: player.shortName,
        playerFullName: player.name,
        position: player.position,
        nationality: player.nationality,
        nationalityCode: player.nationalityCode,
        rank: player.rank,
        rating: player.rating,
        isListed: c.is_listed,
        listPrice: c.list_price,
      }
    }).filter(Boolean)

    // Last-round points — sum of starters' total_points on the user's
    // most recent matchday. Two short queries: squad → match_scores.
    let lastRoundPoints = 0
    let formation = "1-3-3-1"
    const { data: squad } = await db
      .from("squads")
      .select("formation_id, gk_card_id, def1_card_id, def2_card_id, def3_card_id, def4_card_id, mid1_card_id, mid2_card_id, mid3_card_id, mid4_card_id, fwd1_card_id, fwd2_card_id, fwd3_card_id")
      .eq("user_id", userId)
      .eq("competition_id", "wc2026")
      .single()

    if (squad) {
      formation = squad.formation_id ?? "1-3-3-1"
      const starterCardIds = STARTER_KEYS
        .map((k) => squad[k] as string | null | undefined)
        .filter((id): id is string => !!id)
      if (starterCardIds.length > 0) {
        const { data: starterCards } = await db
          .from("player_cards")
          .select("id, player_id")
          .in("id", starterCardIds)
        const playerIds = (starterCards ?? []).map((c) => c.player_id)
        if (playerIds.length > 0) {
          const { data: scores } = await db
            .from("match_scores")
            .select("matchday, total_points")
            .in("player_id", playerIds)
          const rows = scores ?? []
          if (rows.length > 0) {
            const maxMd = Math.max(...rows.map((s) => Number(s.matchday)))
            const total = rows
              .filter((s) => Number(s.matchday) === maxMd)
              .reduce((sum, s) => sum + Number(s.total_points ?? 0), 0)
            lastRoundPoints = Math.round(total * 10) / 10
          }
        }
      }
    }

    return NextResponse.json({
      user: user
        ? {
            id: user.id,
            displayName: user.display_name,
            avatarUrl: user.avatar_url ?? null,
            totalPoints: Math.round((Number(user.total_points) || 0) * 10) / 10,
            lastRoundPoints,
            weightedScore: Math.round((Number(user.weighted_score) || 0) * 10) / 10,
            formation,
          }
        : null,
      cards,
      cardCount: cards.length,
    })
  } catch (err) {
    logger.error("Collection API error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ cards: [], user: null })
  }
}
