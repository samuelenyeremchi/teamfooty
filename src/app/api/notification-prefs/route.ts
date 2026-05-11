import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import {
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
  type NotificationPrefs,
} from "@/lib/notification-prefs"

// /api/notification-prefs
//
// GET   — returns the caller's notification_prefs JSON. Empty
//         object means "all on" (default-on semantics; see
//         lib/notification-prefs.ts).
// PUT   — merges supplied { category: boolean } pairs into the
//         existing prefs. Unknown keys are silently dropped so a
//         client typo or a shape change can't poison the column.
//
// Both routes require auth — prefs are user-scoped. Rate-limited
// at 'mutation' on PUT (a flick of a settings toggle should rate
// well below 60/min for a normal user).

/**
 * Resolve users.id from the verified Privy id AND apply a per-user
 * rate limit (bucket keyed on privyId, not IP — otherwise two
 * signed-in users behind the same NAT share a bucket). Returns the
 * resolved userId or a Response to short-circuit the caller.
 */
async function authenticateAndRateLimit(req: NextRequest, preset: "read" | "mutation") {
  const auth = await verifyAuth(req)
  if (!auth.authenticated || !auth.privyId || auth.privyId === "unverified") {
    return { userId: null as string | null, errorResp: NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 }) }
  }
  const rl = await enforceRateLimit(req, preset, auth.privyId)
  if (rl) return { userId: null, errorResp: rl }
  const db = getServiceClient()
  if (!db) return { userId: null, errorResp: NextResponse.json({ error: "DB not configured" }, { status: 500 }) }
  const { data } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
  if (!data) return { userId: null, errorResp: NextResponse.json({ error: "User not found" }, { status: 404 }) }
  return { userId: data.id as string, errorResp: null }
}

export async function GET(req: NextRequest) {
  const { userId, errorResp } = await authenticateAndRateLimit(req, "read")
  if (errorResp) return errorResp

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { data, error } = await db
    .from("users")
    .select("notification_prefs")
    .eq("id", userId)
    .maybeSingle()

  if (error) {
    logger.error("notification-prefs GET failed", { userId, error: error.message })
    return NextResponse.json({ error: "Failed to load prefs" }, { status: 500 })
  }

  return NextResponse.json({ prefs: (data?.notification_prefs as NotificationPrefs) ?? {} })
}

export async function PUT(req: NextRequest) {
  const { userId, errorResp } = await authenticateAndRateLimit(req, "mutation")
  if (errorResp) return errorResp

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  // Filter to known categories only — defensive against client typos
  // and future schema rename. Unknown keys silently dropped.
  const allowed = new Set<string>(NOTIFICATION_CATEGORIES as readonly string[])
  const incoming = (body && typeof body === "object" ? body as Record<string, unknown> : {})
  const filtered: NotificationPrefs = {}
  for (const [key, value] of Object.entries(incoming)) {
    if (!allowed.has(key)) continue
    if (typeof value !== "boolean") continue
    filtered[key as NotificationCategory] = value
  }

  // Merge into existing column rather than replace — partial updates
  // (toggling one category) shouldn't wipe the others.
  const { data: existing } = await db
    .from("users")
    .select("notification_prefs")
    .eq("id", userId)
    .maybeSingle()

  const next: NotificationPrefs = {
    ...((existing?.notification_prefs as NotificationPrefs) ?? {}),
    ...filtered,
  }

  const { error: updateErr } = await db
    .from("users")
    .update({ notification_prefs: next })
    .eq("id", userId)

  if (updateErr) {
    logger.error("notification-prefs PUT failed", { userId, error: updateErr.message })
    return NextResponse.json({ error: "Failed to save prefs" }, { status: 500 })
  }

  return NextResponse.json({ prefs: next })
}
