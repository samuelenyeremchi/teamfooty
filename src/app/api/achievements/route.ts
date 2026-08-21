// /api/achievements — list the full catalog joined with the user's
// unlock state, so the profile gallery can render unlocked vs
// locked tiles in one read.
//
// GET ?userId=xxx → {
//   achievements: [
//     { id, title, description, pointsReward, category, displayOrder,
//       unlocked: bool, unlockedAt: iso | null }, ...
//   ],
//   unlockedCount,
//   totalCount,
// }

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { errorResponse } from "@/lib/api-errors"

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

  const db = getServiceClient()
  if (!db) return NextResponse.json({ achievements: [], unlockedCount: 0, totalCount: 0 })

  // Ownership check — mirrors /api/points and /api/balance.
  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
    if (!authUser || authUser.id !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
  }

  try {
    // Catalog (all active rows).
    const { data: catalog, error: catErr } = await db
      .from("achievements")
      .select("id, title, description, points_reward, category, display_order, is_active")
      .eq("is_active", true)
      .order("display_order", { ascending: true })

    if (catErr) {
      return NextResponse.json({ error: catErr.message }, { status: 500 })
    }

    // Unlock state for this user. user_achievements rows exist iff
    // the user has unlocked the achievement (or claimed a repeatable
    // instance of it). Build a map: achievement_id → earliest unlock.
    const { data: unlocks, error: unlockErr } = await db
      .from("user_achievements")
      .select("achievement_id, unlocked_at")
      .eq("user_id", userId)

    if (unlockErr) {
      return NextResponse.json({ error: unlockErr.message }, { status: 500 })
    }

    const unlockedMap = new Map<string, string>()
    for (const row of unlocks ?? []) {
      const id = row.achievement_id as string
      const at = row.unlocked_at as string
      // Keep earliest unlock if multiple rows exist (repeatables).
      if (!unlockedMap.has(id) || (unlockedMap.get(id)! > at)) {
        unlockedMap.set(id, at)
      }
    }

    const achievements = (catalog ?? []).map((a) => ({
      id: a.id as string,
      title: a.title as string,
      description: a.description as string,
      pointsReward: Number(a.points_reward ?? 0),
      category: a.category as string,
      displayOrder: Number(a.display_order ?? 0),
      unlocked: unlockedMap.has(a.id as string),
      unlockedAt: unlockedMap.get(a.id as string) ?? null,
    }))

    return NextResponse.json({
      achievements,
      unlockedCount: achievements.filter((a) => a.unlocked).length,
      totalCount: achievements.length,
    })
  } catch (err) {
    return errorResponse(err, "Achievements read failed", { userId })
  }
}
