import { NextRequest, NextResponse } from "next/server"
import { logger } from "@/lib/logger"
import { requireAdmin } from "@/lib/admin-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { settleCompetition, settleAllActiveCompetitions, type SettlementStage } from "@/lib/settlement"

// POST /api/admin/settle
//
// Run settlement for a (comp, stage) pair, or for all active comps at
// once when compId is omitted. Idempotent: re-running for the same
// (comp, stage) returns alreadySettled=true with the existing payouts.
//
// Body:
//   {
//     secret: <ADMIN_API_SECRET or CRON_SECRET>,
//     stage: 'group' | 'final',
//     compId?: string  // omit to settle all 6 active comps
//   }
//
// Response:
//   - Single comp: SettlementResult
//   - All comps:   { results: SettlementResult[] }
//
// The payouts written here go straight to prize_distributions with
// status='queued'. The payout worker drains the queue via MockUSDC
// transfers. This endpoint does NOT push on-chain — clean separation
// between "compute and queue" and "execute".

export async function POST(req: NextRequest) {
  // Defense-in-depth: cap the call rate even with a valid admin/cron
  // secret so a runaway caller can't double-settle in a tight loop.
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  let body: { secret?: string; stage?: SettlementStage; compId?: string } = {}
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  return requireAdmin({ req, endpoint: "/api/admin/settle", body }, async () => {
    const stage = body.stage
    if (stage !== "group" && stage !== "final") {
      return NextResponse.json({ error: 'stage must be "group" or "final"' }, { status: 400 })
    }

    try {
      if (body.compId) {
        const result = await settleCompetition(body.compId, stage)
        return NextResponse.json(result)
      }
      const results = await settleAllActiveCompetitions(stage)
      const totalPaid = results.reduce((s, r) => s + r.totalPaidUsdc, 0)
      const totalPlaces = results.reduce((s, r) => s + r.placesPaid, 0)
      return NextResponse.json({
        stage,
        compsSettled: results.length,
        totalPaidUsdc: totalPaid,
        totalPlaces,
        results,
      })
    } catch (err) {
      logger.error("settle failed", { error: err instanceof Error ? err.message : String(err) })
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Settlement failed" },
        { status: 500 },
      )
    }
  })
}
