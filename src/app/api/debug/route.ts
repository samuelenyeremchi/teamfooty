import { NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"

// GET /api/debug — development diagnostics only
// Disabled in production to prevent information disclosure
export async function GET() {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not available in production" }, { status: 404 })
  }

  const diagnostics: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    env: {
      SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ? "SET" : "MISSING",
      SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ? "SET" : "MISSING",
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ? "SET" : "MISSING",
      PRIVY_APP_ID: process.env.NEXT_PUBLIC_PRIVY_APP_ID ? "SET" : "MISSING",
      PRIVY_APP_SECRET: process.env.PRIVY_APP_SECRET ? "SET" : "MISSING",
      SCORING_API_SECRET: process.env.SCORING_API_SECRET ? "SET" : "MISSING",
    },
    serviceClient: null as string | null,
    anonClient: null as string | null,
    dbTest: null as string | null,
    userCount: null as number | null,
    cardCount: null as number | null,
  }

  // Test service client
  const db = getServiceClient()
  diagnostics.serviceClient = db ? "CONNECTED" : "NULL (check SUPABASE_SERVICE_ROLE_KEY)"

  // Test anon client
  const anon = getAnonClient()
  diagnostics.anonClient = anon ? "CONNECTED" : "NULL"

  // Test actual query
  if (db) {
    try {
      const { count: userCount, error: userErr } = await db
        .from("users")
        .select("id", { count: "exact", head: true })

      if (userErr) {
        diagnostics.dbTest = `QUERY ERROR: ${userErr.message}`
      } else {
        diagnostics.dbTest = "OK"
        diagnostics.userCount = userCount
      }

      const { count: cardCount } = await db
        .from("player_cards")
        .select("id", { count: "exact", head: true })
      diagnostics.cardCount = cardCount
    } catch (err) {
      diagnostics.dbTest = `EXCEPTION: ${err}`
    }
  }

  return NextResponse.json(diagnostics, { status: 200 })
}
