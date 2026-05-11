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

  // Active-user count for this comp — distinct users who have picks
  // (stat comps) or a saved squad (Vicente's). Using picks rather than
  // points-bearing scores ensures a comp like Cristiano's, where points
  // only land on goal events, still surfaces as populated when matches
  // haven't produced scoring picks yet. Pre-WC this also keeps the
  // carousel honest while practice fixtures are sparse.
  let activeUsers = 0
  if (compId === "wc2026-vicentes") {
    const { data: squadUsers } = await db
      .from("squads")
      .select("user_id")
      .eq("competition_id", "wc2026")  // legacy umbrella id (migration 027 seed)
    activeUsers = new Set((squadUsers ?? []).map((r) => r.user_id as string)).size
  } else {
    const { data: pickUsers } = await db
      .from("competition_picks")
      .select("user_id")
      .eq("competition_id", compId)
    activeUsers = new Set((pickUsers ?? []).map((r) => r.user_id as string)).size
  }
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
