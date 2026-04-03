import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"

// POST /api/squad — save squad
export async function POST(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  try {
    const body = await req.json()
    const { userId, squad } = body
    if (!userId || !squad) return NextResponse.json({ error: "userId and squad required" }, { status: 400 })

    await db.from("squads").upsert({
      user_id: userId,
      gk_card_id: squad.gk || null,
      def1_card_id: squad.def1 || null,
      def2_card_id: squad.def2 || null,
      def3_card_id: squad.def3 || null,
      mid1_card_id: squad.mid1 || null,
      mid2_card_id: squad.mid2 || null,
      mid3_card_id: squad.mid3 || null,
      fwd1_card_id: squad.fwd1 || null,
      bench1_card_id: squad.bench?.[0] || null,
      bench2_card_id: squad.bench?.[1] || null,
      bench3_card_id: squad.bench?.[2] || null,
      captain_card_id: squad.captainCardId || null,
    }, { onConflict: "user_id" })

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error("Squad save error:", err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
