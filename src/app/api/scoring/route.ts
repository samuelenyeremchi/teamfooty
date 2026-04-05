import { NextRequest, NextResponse } from "next/server"
import { processNewMatches } from "@/lib/scoring-pipeline"

// GET /api/scoring — Vercel cron hits this every 4 hours
// Also accepts POST for manual triggers
export async function GET(req: NextRequest) {
  // Verify cron secret (Vercel sets this header) or API secret
  const cronSecret = req.headers.get("authorization")
  const apiSecret = process.env.SCORING_API_SECRET
  const vercelCronSecret = process.env.CRON_SECRET

  const isVercelCron = cronSecret === `Bearer ${vercelCronSecret}`
  const isManualTrigger = cronSecret === `Bearer ${apiSecret}`

  if (!isVercelCron && !isManualTrigger && apiSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const result = await processNewMatches(false) // live mode
    return NextResponse.json({ success: true, mode: "live", ...result, timestamp: new Date().toISOString() })
  } catch (err) {
    console.error("Scoring cron error:", err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

// POST /api/scoring — manual trigger from dev page
export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization")
  const apiSecret = process.env.SCORING_API_SECRET

  if (apiSecret && authHeader !== `Bearer ${apiSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const useMock = req.nextUrl.searchParams.get("mock") === "true"

  try {
    const result = await processNewMatches(useMock)
    return NextResponse.json({ success: true, mode: useMock ? "mock" : "live", ...result, timestamp: new Date().toISOString() })
  } catch (err) {
    console.error("Scoring pipeline error:", err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
