import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { logger } from "@/lib/logger"

// POST /api/squad — save squad (supports all formations)
export async function POST(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json()
    const { userId, squad } = body
    if (!userId || !squad) return NextResponse.json({ error: "userId and squad required" }, { status: 400 })

    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== userId) return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
    }

    // Validate card ownership — all card IDs must belong to this user
    const cardIds = [
      squad.gk, squad.def1, squad.def2, squad.def3, squad.def4,
      squad.mid1, squad.mid2, squad.mid3, squad.mid4,
      squad.fwd1, squad.fwd2, squad.fwd3,
      ...(squad.bench || []),
      squad.captainCardId,
    ].filter(Boolean) as string[]

    if (cardIds.length > 0) {
      const { data: ownedCards } = await db
        .from("player_cards")
        .select("id")
        .eq("owner_id", userId)
        .in("id", cardIds)
      const ownedIds = new Set(ownedCards?.map((c) => c.id) || [])
      const unowned = cardIds.filter((id) => !ownedIds.has(id))
      if (unowned.length > 0) {
        return NextResponse.json({ error: `You don't own ${unowned.length} of the selected cards` }, { status: 403 })
      }
    }

    await db.from("squads").upsert({
      user_id: userId,
      formation_id: squad.formationId || "1-3-3-1",
      gk_card_id: squad.gk || null,
      def1_card_id: squad.def1 || null,
      def2_card_id: squad.def2 || null,
      def3_card_id: squad.def3 || null,
      def4_card_id: squad.def4 || null,
      mid1_card_id: squad.mid1 || null,
      mid2_card_id: squad.mid2 || null,
      mid3_card_id: squad.mid3 || null,
      mid4_card_id: squad.mid4 || null,
      fwd1_card_id: squad.fwd1 || null,
      fwd2_card_id: squad.fwd2 || null,
      fwd3_card_id: squad.fwd3 || null,
      bench1_card_id: squad.bench?.[0] || null,
      bench2_card_id: squad.bench?.[1] || null,
      bench3_card_id: squad.bench?.[2] || null,
      captain_card_id: squad.captainCardId || null,
    }, { onConflict: "user_id" })

    return NextResponse.json({ success: true })
  } catch (err) {
    logger.error("Squad save error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: err instanceof Error ? err.message : JSON.stringify(err) }, { status: 500 })
  }
}
