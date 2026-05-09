import { NextRequest, NextResponse } from "next/server"
import { logger } from "@/lib/logger"
import { requireAdmin } from "@/lib/admin-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { settleWc2026Cycle } from "@/lib/cycle-settle"

// POST /api/admin/settle-cycle
//
// One-shot end-of-WC settlement. Snapshots the on-chain rewards-pool
// balance, splits it across the 6 active comps via the share-bps
// constants in src/lib/utils.ts (Vicente's 30%, each stat comp 10%,
// 20% to platform overflow for Juninho's + Sergio's), publishes one
// merkle root per comp through pool.settleCycle(), and writes
// prize_distributions rows with the per-user proofs the worker uses
// for auto-drop claims.
//
// Idempotent against partial failure: if some comps were settled in a
// previous attempt (visible via readCompAlloc), they're skipped and
// only the unsettled ones get re-published.
//
// Body:
//   {
//     secret: <ADMIN_API_SECRET or CRON_SECRET>,
//     platformWallet: "0x..."   // recipient of the 20% overflow slice
//   }
//
// Response:
//   {
//     success: boolean,
//     result: CycleSettleResult   // see src/lib/cycle-settle.ts
//   }

export async function POST(req: NextRequest) {
  // Defense-in-depth: cap the call rate even with a valid admin/cron
  // secret. A one-shot cycle settle should never be invoked more than
  // a handful of times per hour; the admin preset is plenty.
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  let body: { secret?: string; platformWallet?: string } = {}
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  return requireAdmin({ req, endpoint: "/api/admin/settle-cycle", body }, async () => {
    if (!body.platformWallet || !body.platformWallet.startsWith("0x")) {
      return NextResponse.json({ error: "platformWallet (0x-prefixed) is required" }, { status: 400 })
    }

    try {
      const result = await settleWc2026Cycle({ platformWallet: body.platformWallet })
      // Even when result.errors is non-empty, return 200 with the
      // payload so the admin sees per-comp progress. Hard failure
      // (no tx + no settled comps) → bubble the errors up.
      const hadProgress = result.txHash || result.alreadySettled || result.comps.length > 0
      return NextResponse.json(
        { success: hadProgress, result },
        { status: hadProgress ? 200 : 500 },
      )
    } catch (err) {
      logger.error("settle-cycle endpoint threw", { error: err instanceof Error ? err.message : String(err) })
      return NextResponse.json(
        { error: err instanceof Error ? err.message : String(err) },
        { status: 500 },
      )
    }
  })
}
