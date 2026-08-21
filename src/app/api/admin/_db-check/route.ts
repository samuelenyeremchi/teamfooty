// One-shot diagnostic — exposes which Supabase project the deployed
// app's service client is hitting + a few quick counts so an operator
// can tell whether a migration actually landed in the DB the app uses
// (vs a different project they may have applied migrations to).
//
// Returns nothing sensitive: the URL hostname is already in the bundle
// via NEXT_PUBLIC_SUPABASE_URL; counts are unprivileged metadata.
//
// Auth: ADMIN_API_SECRET via x-admin-secret header or ?secret= query
// — same gate as every other /api/admin/* route. Remove after debug.

import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { isAdminSecretValid } from "@/lib/admin-auth"

export const dynamic = "force-dynamic"

function authorize(req: NextRequest): boolean {
  const header = req.headers.get("x-admin-secret")
  if (isAdminSecretValid(header)) return true
  const qs = req.nextUrl.searchParams.get("secret")
  if (isAdminSecretValid(qs)) return true
  return false
}

export async function GET(req: NextRequest) {
  if (!authorize(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ""
  let host: string | null = null
  try { host = supabaseUrl ? new URL(supabaseUrl).hostname : null } catch { host = null }

  const db = getServiceClient()
  if (!db) {
    return NextResponse.json({ supabaseHost: host, error: "service client not configured" })
  }

  // Cheap counts that pinpoint state drift.
  //
  // Practice-round and bot-account counts used to live here. Both are
  // gone with the practice tournament (078). What matters now is
  // whether the season has actually been seeded — an empty gameweek
  // calendar is the single most likely cause of "nothing is scoring".
  const [gameweeksRes, fixturesRes, competitionsRes, roundsRes] = await Promise.all([
    db.from("season_gameweeks").select("*", { count: "exact", head: true }),
    db.from("season_gameweek_fixtures").select("*", { count: "exact", head: true }),
    db.from("competitions").select("*", { count: "exact", head: true }).eq("is_active", true),
    db.from("competition_rounds").select("id").order("id").limit(5),
  ])

  return NextResponse.json({
    supabaseHost: host,
    gameweekCount: gameweeksRes.count ?? null,
    gameweekError: gameweeksRes.error?.message ?? null,
    fixtureCount: fixturesRes.count ?? null,
    activeCompetitions: competitionsRes.count ?? null,
    sampleRoundIds: (roundsRes.data ?? []).map((r) => r.id),
  })
}
