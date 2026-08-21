// GET /api/pack/owned?userId= — which pack SKUs this account holds.
//
// The shop uses it to grey out a pack the user has already bought,
// instead of letting them start a checkout that the once-per-account
// index will refuse partway through.
//
// It reads the same rows that index guards, so the two cannot disagree
// about what "owned" means: a purchase counts unless it was refunded,
// failed, or expired — the three statuses that free the slot.

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { logger } from "@/lib/logger"

/** Statuses that do NOT count as owning the pack. Mirrors
 *  idx_pack_purchases_once_per_user in migration 076. */
const FREES_THE_SLOT = ["refunded", "failed", "expired"]

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ skus: [] })

  const db = getServiceClient()
  if (!db) return NextResponse.json({ skus: [] })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
  }

  // Ownership is not sensitive, but it is per-account, and answering
  // for an arbitrary userId would turn this into a way to enumerate
  // other people's purchases.
  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db
      .from("users")
      .select("id")
      .eq("privy_id", auth.privyId)
      .single()
    if (!authUser || authUser.id !== userId) {
      return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
    }
  }

  try {
    const { data, error } = await db
      .from("pack_purchases")
      .select("sku, status, week_key")
      .eq("user_id", userId)
      .not("status", "in", `(${FREES_THE_SLOT.join(",")})`)

    if (error) {
      logger.warn("pack owned lookup failed", { userId, error: error.message })
      return NextResponse.json({ skus: [] })
    }

    const rows = (data ?? []) as Array<{ sku: string; status: string; week_key: string | null }>
    return NextResponse.json({
      // Only the once-per-account SKUs are "owned" in a way that
      // closes the shop. The Transfer Booster comes round again every
      // Thursday, so a past purchase says nothing about this week.
      skus: [...new Set(rows.filter((r) => r.sku !== "transfer").map((r) => r.sku))],
      purchases: rows.length,
    })
  } catch (err) {
    logger.error("pack owned error", {
      userId,
      error: err instanceof Error ? err.message : String(err),
    })
    return NextResponse.json({ skus: [] })
  }
}
