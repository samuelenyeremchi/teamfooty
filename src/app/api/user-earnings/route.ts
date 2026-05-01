import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { getCompMeta } from "@/lib/competitions-meta"
import { topNPaid } from "@/lib/payout-curve"

// GET /api/user-earnings?userId=X
//
// Returns the user's settlement history grouped by stage. Drives the
// Profile "Earnings this season" sub-section and the in-modal
// settlement detail.
//
// Public read (no auth) — settlement payouts are public records.

interface DistRow {
  id: string
  competition_id: string | null
  phase: string
  rank: number
  amount_usdc: number | string | null
  status: string
  delivered_at: string | null
  awarded_at: string
  tx_hash: string | null
  wallet_address: string | null
}

export async function GET(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const url = new URL(req.url)
  const userId = url.searchParams.get("userId")
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

  try {
    const { data: distRows, error } = await db
      .from("prize_distributions")
      .select("id, competition_id, phase, rank, amount_usdc, status, delivered_at, awarded_at, tx_hash, wallet_address")
      .eq("user_id", userId)
      .eq("reward_type", "usdc")
      .order("phase", { ascending: true })
      .order("rank", { ascending: true })

    if (error) {
      logger.error("user-earnings fetch", { error: error.message, userId })
      return NextResponse.json({ error: "Failed to load earnings" }, { status: 500 })
    }

    const rows = (distRows ?? []) as DistRow[]

    // Active-user counts per comp — needed for the "Top X paid"
    // tag on each settlement detail. One query per distinct comp.
    const compIds = Array.from(new Set(rows.map((r) => r.competition_id).filter((c): c is string => Boolean(c))))
    const totalActiveByComp = new Map<string, number>()
    for (const compId of compIds) {
      const { data: scoreRows } = await db
        .from("competition_scores")
        .select("user_id")
        .eq("competition_id", compId)
        .gt("points", 0)
      totalActiveByComp.set(compId, new Set((scoreRows ?? []).map((r) => r.user_id as string)).size)
    }

    const items = rows.map((r) => {
      const compMeta = r.competition_id ? getCompMeta(r.competition_id) : null
      const totalEntries = r.competition_id ? totalActiveByComp.get(r.competition_id) ?? 0 : 0
      const placesPaid = totalEntries > 0 ? topNPaid(totalEntries) : 0
      const amount = Number(r.amount_usdc) || 0
      return {
        id: r.id,
        compId: r.competition_id,
        compName: compMeta?.name ?? r.competition_id ?? "—",
        compShortName: compMeta?.shortName ?? "—",
        phase: r.phase as "group" | "final",
        rank: r.rank,
        amountUsdc: amount,
        status: r.status,
        deliveredAt: r.delivered_at,
        awardedAt: r.awarded_at,
        txHash: r.tx_hash,
        walletAddress: r.wallet_address,
        totalEntries,
        placesPaid,
      }
    })

    const groupTotal = items.filter((i) => i.phase === "group").reduce((s, i) => s + i.amountUsdc, 0)
    const finalTotal = items.filter((i) => i.phase === "final").reduce((s, i) => s + i.amountUsdc, 0)

    return NextResponse.json({
      userId,
      items,
      totals: {
        group: Math.round(groupTotal * 100) / 100,
        final: Math.round(finalTotal * 100) / 100,
        season: Math.round((groupTotal + finalTotal) * 100) / 100,
      },
    })
  } catch (err) {
    logger.error("user-earnings error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: "Failed" }, { status: 500 })
  }
}
