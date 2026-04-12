import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { logger } from "@/lib/logger"

// GET /api/collection?userId=xxx — view a user's public card collection
export async function GET(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ cards: [], user: null })

  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ cards: [], user: null })

  try {
    // Get user info
    const { data: user } = await db.from("users").select("id, display_name, total_points").eq("id", userId).single()

    // Get their cards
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

    return NextResponse.json({
      user: user ? { id: user.id, displayName: user.display_name, totalPoints: user.total_points } : null,
      cards,
      cardCount: cards.length,
    })
  } catch (err) {
    logger.error("Collection API error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ cards: [], user: null })
  }
}
