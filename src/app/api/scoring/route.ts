import { NextRequest, NextResponse } from "next/server"
import { processNewMatches } from "@/lib/scoring-pipeline"

// POST /api/scoring — triggers scoring pipeline
// Query params:
//   ?mock=true  — use mock tournament data (for testing)
// Header:
//   Authorization: Bearer <SCORING_API_SECRET>

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization")
  const apiSecret = process.env.SCORING_API_SECRET

  if (apiSecret && authHeader !== `Bearer ${apiSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const useMock = req.nextUrl.searchParams.get("mock") === "true"

  try {
    const result = await processNewMatches(useMock)
    return NextResponse.json({
      success: true,
      mode: useMock ? "mock" : "live",
      ...result,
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

export async function GET() {
  return NextResponse.json({
    status: "ok",
    pipeline: "TeamFooty Scoring Pipeline",
    usage: "POST with Authorization header. Add ?mock=true for test data.",
  })
}
