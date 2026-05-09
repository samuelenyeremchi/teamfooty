import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { processPayoutQueue } from "@/lib/payout-worker"
import { logger } from "@/lib/logger"
import { adminPayoutSchema, parseBody } from "@/lib/api-schemas"

// POST /api/admin/payout
//
// Drain queued mock-USDC payouts from prize_distributions onto the
// chain. Idempotent — only rows with status='queued' are processed,
// and failures leave rows queued for retry.
//
// Body:
//   { secret: <ADMIN_API_SECRET or CRON_SECRET>, batchSize?: number }
//
// Response: PayoutWorkerResult — per-comp aggregation of delivered
// amounts + per-row error log.
//
// Operational pattern:
//   1. Admin runs /api/admin/settle (queues rows, no on-chain).
//   2. Admin runs /api/admin/payout (drains queue onto chain).
//   3. Repeat step 2 until considered=0 (queue drained).
//
// Splitting compute from execution lets settlement bugs be reverted
// before any chain call lands.

export async function POST(req: NextRequest) {
  // Defense-in-depth: even with a valid admin/cron secret, cap the
  // call rate so a bug in a caller (runaway cron, misconfigured loop)
  // can't drain the queue 100× faster than intended.
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const v = parseBody(adminPayoutSchema, rawBody)
  if (v.error) return v.error
  const body = v.data

  return requireAdmin({ req, endpoint: "/api/admin/payout", body }, async () => {
    try {
      const result = await processPayoutQueue({ batchSize: body.batchSize })
      return NextResponse.json(result)
    } catch (err) {
      logger.error("payout-worker error", { error: err instanceof Error ? err.message : String(err) })
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Payout failed" },
        { status: 500 },
      )
    }
  })
}
