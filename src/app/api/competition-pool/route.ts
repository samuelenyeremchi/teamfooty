import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { topNPaid } from "@/lib/payout-curve"

// GET /api/competition-pool?compId=X
//
// Returns the per-competition prize pool snapshot (accrued / paid /
// pending) plus the derived "places paid" tier for the current
// active-user count.
//
// Public read (no auth) — pool widgets render on Leaderboard and
// Team-page comp summary card. The number is a real-time sum of
// trade fees flowing in via the migration-047 trigger.

interface PoolRow {
  competition_id: string
  accrued_usdc: number | string
  paid_out_usdc: number | string
  pending_payout_usdc: number | string
  last_settled_at: string | null
}

export async function GET(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const url = new URL(req.url)
  const compId = url.searchParams.get("compId")
  if (!compId) {
    return NextResponse.json({ error: "compId required" }, { status: 400 })
  }

  // Pool row.
  const { data: pool, error: poolErr } = await db
    .from("competition_prize_pools")
    .select("competition_id, accrued_usdc, paid_out_usdc, pending_payout_usdc, last_settled_at")
    .eq("competition_id", compId)
    .maybeSingle<PoolRow>()

  if (poolErr) {
    logger.error("pool fetch failed", { error: poolErr.message, compId })
    return NextResponse.json({ error: "Failed to load pool" }, { status: 500 })
  }

  // Active-user count for this comp — distinct users with at least
  // one score row. Used to derive "Top N paid" via the stepped curve.
  const { data: scoreRows } = await db
    .from("competition_scores")
    .select("user_id")
    .eq("competition_id", compId)
    .gt("points", 0)

  const activeUsers = new Set((scoreRows ?? []).map((r) => r.user_id as string)).size
  const placesPaid = topNPaid(activeUsers)

  return NextResponse.json({
    compId,
    accruedUsdc: Number(pool?.accrued_usdc ?? 0),
    paidOutUsdc: Number(pool?.paid_out_usdc ?? 0),
    pendingPayoutUsdc: Number(pool?.pending_payout_usdc ?? 0),
    lastSettledAt: pool?.last_settled_at ?? null,
    activeUsers,
    placesPaid,
  })
}
