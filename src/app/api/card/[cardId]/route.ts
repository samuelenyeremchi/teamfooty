import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { logger } from "@/lib/logger"

// GET /api/card/[cardId]
//
// Returns a single card's metadata plus the static Player payload. Used by
// the composite modal when it needs to render a card the viewer doesn't own
// (e.g. Dashboard Recent Sales, a notification deep-link for a card they
// already sold). Kept public read-only so unauthenticated visitors can land
// on a shareable card view later.
export async function GET(req: NextRequest, ctx: { params: Promise<{ cardId: string }> }) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ card: null })

  const { cardId } = await ctx.params
  if (!cardId) return NextResponse.json({ card: null })

  try {
    const { data: row } = await db
      .from("player_cards")
      .select("id, player_id, mint_number, owner_id, is_listed, list_price, list_expires_at, acquired_at, captained_count, captain_bonus_points, motm_count, best_round_points, best_round_opponent, qualified_to_knockouts_at, acquisition_price, pack_ordinal")
      .eq("id", cardId)
      .single()

    if (!row) return NextResponse.json({ card: null }, { status: 404 })

    const player = getPlayerById(row.player_id)
    if (!player) return NextResponse.json({ card: null }, { status: 404 })

    // Shape matches PlayerCard on the client so CompositeCardModal can
    // consume it directly without a second normalize step.
    return NextResponse.json({
      card: {
        id: row.id,
        playerId: row.player_id,
        player,
        mintNumber: row.mint_number,
        ownerId: row.owner_id,
        isListed: !!row.is_listed,
        listPrice: row.list_price,
        listExpiresAt: row.list_expires_at ?? null,
        acquiredAt: row.acquired_at,
        captainedCount: row.captained_count ?? 0,
        captainBonusPoints: row.captain_bonus_points == null ? 0 : Number(row.captain_bonus_points),
        motmCount: row.motm_count ?? 0,
        bestRoundPoints: row.best_round_points == null ? null : Number(row.best_round_points),
        bestRoundOpponent: row.best_round_opponent ?? null,
        qualifiedToKnockoutsAt: row.qualified_to_knockouts_at ?? null,
        acquisitionPrice: row.acquisition_price == null ? null : Number(row.acquisition_price),
        packOrdinal: row.pack_ordinal == null ? null : Number(row.pack_ordinal),
      },
    })
  } catch (err) {
    logger.error("Card GET error", { cardId, error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ card: null }, { status: 500 })
  }
}
