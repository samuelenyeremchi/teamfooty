import { NextRequest, NextResponse } from "next/server"
import { processNewMatches } from "@/lib/scoring-pipeline"

// POST /api/scoring — triggers scoring pipeline for completed matches
// Call this via cron job every 2-4 hours during the tournament
// Protected by a simple API secret

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization")
  const apiSecret = process.env.SCORING_API_SECRET

  if (apiSecret && authHeader !== `Bearer ${apiSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const scored = await processNewMatches()
    return NextResponse.json({
      success: true,
      matchesProcessed: scored.length,
      timestamp: new Date().toISOString(),
    })
  } catch (err) {
    console.error("Scoring pipeline error:", err)
    return NextResponse.json(
      { error: "Scoring pipeline failed", message: String(err) },
      { status: 500 }
    )
  }
}

// GET /api/scoring — health check
export async function GET() {
  return NextResponse.json({
    status: "ok",
    pipeline: "TeamFooty Scoring Pipeline",
    description: "POST to trigger scoring for completed matches",
  })
}
