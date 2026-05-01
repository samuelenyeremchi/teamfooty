import { NextRequest, NextResponse } from "next/server"
import { isAdminSecretValid, logAdminAction, auditAdminCall } from "@/lib/admin-auth"
import { processPayoutQueue } from "@/lib/payout-worker"
import { logger } from "@/lib/logger"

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
  const endpoint = "/api/admin/payout"

  let body: { secret?: string; batchSize?: number } = {}
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const secret = body.secret
  if (!isAdminSecretValid(secret)) {
    await logAdminAction({
      req, endpoint, payload: null, secret, status: 401, error: "Unauthorized",
    })
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  return auditAdminCall({ req, endpoint, body, secret }, async () => {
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
