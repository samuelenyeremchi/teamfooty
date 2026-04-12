import { NextRequest, NextResponse } from "next/server"
import { processNewMatches } from "@/lib/scoring-pipeline"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"

// Cleanup: expire old offers and open offers on each cron run
async function cleanupExpiredOffers() {
  const db = getServiceClient()
  if (!db) return { expired: 0 }

  // Expire card-level offers past their expires_at
  const { data: expiredOffers } = await db
    .from("offers")
    .update({ status: "expired" })
    .eq("status", "pending")
    .lt("expires_at", new Date().toISOString())
    .select("id")

  const count = expiredOffers?.length || 0
  if (count > 0) logger.info("Expired stale offers", { count })
  return { expired: count }
}

// GET /api/scoring — Vercel cron hits this daily
// Also accepts POST for manual triggers
export async function GET(req: NextRequest) {
  const cronSecret = req.headers.get("authorization")
  const apiSecret = process.env.SCORING_API_SECRET
  const vercelCronSecret = process.env.CRON_SECRET

  const isVercelCron = vercelCronSecret && cronSecret === `Bearer ${vercelCronSecret}`
  const isManualTrigger = apiSecret && cronSecret === `Bearer ${apiSecret}`

  if (!isVercelCron && !isManualTrigger) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    // Run cleanup alongside scoring
    const [result, cleanup] = await Promise.all([
      processNewMatches(false),
      cleanupExpiredOffers(),
    ])
    return NextResponse.json({ success: true, mode: "live", ...result, cleanup, timestamp: new Date().toISOString() })
  } catch (err) {
    logger.error("Scoring cron error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

// POST /api/scoring — manual trigger from dev page
export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization")
  const apiSecret = process.env.SCORING_API_SECRET

  if (!apiSecret || authHeader !== `Bearer ${apiSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const useMock = req.nextUrl.searchParams.get("mock") === "true"

  try {
    const result = await processNewMatches(useMock)
    return NextResponse.json({ success: true, mode: useMock ? "mock" : "live", ...result, timestamp: new Date().toISOString() })
  } catch (err) {
    logger.error("Scoring pipeline error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
