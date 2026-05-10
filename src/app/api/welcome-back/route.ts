import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { logger } from "@/lib/logger"
import { enforceRateLimit } from "@/lib/rate-limit"

// /api/welcome-back
//
// GET ?userId=X
//   Returns { shouldShow, daysAway, items[] } where items are up to 5
//   recent notifications since the user's last_seen_at. shouldShow
//   is true only when the user has been idle >7 days.
//
// POST { userId, action: "dismiss" }
//   Bumps last_seen_at to now so the popup doesn't re-fire next visit.
//   Idempotent — repeat dismiss calls just refresh the timestamp.

const IDLE_THRESHOLD_DAYS = 7

interface NotificationRow {
  id: string
  type: string
  title: string
  message: string
  data: Record<string, unknown> | null
  created_at: string
  read_at: string | null
}

export interface WelcomeBackItem {
  id: string
  type: string
  title: string
  message: string
  glyph: "settlement" | "alert" | "warning" | "trade" | "info"
}

function glyphForType(type: string): WelcomeBackItem["glyph"] {
  if (type === "settlement_paid") return "settlement"
  if (type === "round_lock_approaching") return "warning"
  if (type === "offer_received" || type === "trade_sold" || type === "trade_bought") return "trade"
  if (type === "captain_scored" || type === "scoring_update") return "alert"
  return "info"
}

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "read")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  const url = new URL(req.url)
  const userId = url.searchParams.get("userId")
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

  // Auth ownership check.
  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
    if (!authUser || authUser.id !== userId) {
      return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
    }
  }

  const { data: user, error: userErr } = await db
    .from("users")
    .select("last_seen_at")
    .eq("id", userId)
    .maybeSingle<{ last_seen_at: string | null }>()

  if (userErr) {
    logger.error("welcome-back: user fetch", { error: userErr.message })
    return NextResponse.json({ error: "Failed to load user" }, { status: 500 })
  }

  const lastSeenIso = user?.last_seen_at ?? null
  if (!lastSeenIso) {
    // First-ever visit — no welcome-back. Set last_seen_at so the
    // next request doesn't fire either.
    await db.from("users").update({ last_seen_at: new Date().toISOString() }).eq("id", userId)
    return NextResponse.json({ shouldShow: false, daysAway: 0, items: [] })
  }

  const lastSeenMs = new Date(lastSeenIso).getTime()
  const ageMs = Date.now() - lastSeenMs
  const daysAway = Math.floor(ageMs / (24 * 60 * 60_000))
  const shouldShow = daysAway >= IDLE_THRESHOLD_DAYS

  if (!shouldShow) {
    // Bump last_seen_at on every signed-in fetch so it stays current
    // without needing middleware. The user is here right now.
    await db.from("users").update({ last_seen_at: new Date().toISOString() }).eq("id", userId)
    return NextResponse.json({ shouldShow: false, daysAway, items: [] })
  }

  // Pull up to 5 notifications since last_seen_at — these are the
  // "what changed" line items. Sorted newest-first, capped at 5.
  const { data: notes } = await db
    .from("notifications")
    .select("id, type, title, message, data, created_at, read_at")
    .eq("user_id", userId)
    .gt("created_at", lastSeenIso)
    .order("created_at", { ascending: false })
    .limit(5)

  const items: WelcomeBackItem[] = ((notes ?? []) as NotificationRow[]).map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    message: n.message,
    glyph: glyphForType(n.type),
  }))

  return NextResponse.json({ shouldShow: true, daysAway, items })
}

export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mutation")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  let body: { userId?: string; action?: string } = {}
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  if (!body.userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
    if (!authUser || authUser.id !== body.userId) {
      return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
    }
  }

  const { error } = await db
    .from("users")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("id", body.userId)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ success: true })
}
