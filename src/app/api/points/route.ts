// /api/points — points balance + transaction history read endpoint.
//
// GET ?userId=xxx               → current points balance for the authed user
// GET ?userId=xxx&history=1     → balance + last 50 ledger entries
//
// Writes (credit/debit) NEVER happen via this route. Earn surfaces
// (daily streak, achievements, season payouts) live in their own
// dedicated routes / cron jobs and call lib/points.ts directly.
// Spend surfaces (Forge ticket purchase, tournament entry) likewise.

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { getPointsBalance, getPointsHistory } from "@/lib/points"
import { errorResponse } from "@/lib/api-errors"

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ balance: 0 })

  const db = getServiceClient()
  if (!db) return NextResponse.json({ balance: 0 })

  // Verify ownership — userId must belong to the authenticated Privy id.
  // Matches the pattern in /api/balance.
  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
    if (!authUser || authUser.id !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
  }

  try {
    const balance = await getPointsBalance(userId)
    const includeHistory = req.nextUrl.searchParams.get("history") === "1"
    if (!includeHistory) return NextResponse.json({ balance })

    const history = await getPointsHistory(userId, 50)
    return NextResponse.json({ balance, history })
  } catch (err) {
    return errorResponse(err, "TF balance read failed", { userId })
  }
}
