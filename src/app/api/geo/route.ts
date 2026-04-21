import { NextRequest, NextResponse } from "next/server"

// GET /api/geo
//
// Returns the Vercel-injected geo-IP headers for the caller so the
// client-side GeoBanner can decide whether to show a region-specific
// notice. Zero PII — just {country, region, city} (city often empty).
//
// Outside of Vercel's edge (e.g. localhost dev), these headers are absent
// and we return null fields; the banner no-ops.

export async function GET(req: NextRequest) {
  const country = req.headers.get("x-vercel-ip-country") || null
  const region = req.headers.get("x-vercel-ip-country-region") || null
  const city = req.headers.get("x-vercel-ip-city") || null

  return NextResponse.json(
    { country, region, city },
    {
      // Short-lived cache: headers are per-request but we don't want the
      // client hammering this on every route change. 5 min balances
      // freshness against edge-fn invocations.
      headers: {
        "Cache-Control": "private, max-age=300",
      },
    },
  )
}
