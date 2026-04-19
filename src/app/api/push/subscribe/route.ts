import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import { isPushConfigured } from "@/lib/push-server"

// POST /api/push/subscribe
//
// Called from the client after the browser grants notification permission
// and PushManager.subscribe() returns a PushSubscription. Persists the
// endpoint + keys so the server-side dispatcher can send pushes to this
// device.
//
// Body:
//   {
//     userId: string,
//     subscription: {
//       endpoint: string,
//       keys: { p256dh: string, auth: string }
//     }
//   }
//
// Upserts on endpoint — if the same browser re-subscribes with the same
// endpoint but a fresh auth key (happens on permission reset), we take
// the new keys rather than carrying stale ones.

export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mutation")
  if (rl) return rl

  if (!isPushConfigured()) {
    return NextResponse.json(
      { error: "Push notifications are not configured on this server" },
      { status: 503 },
    )
  }

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json().catch(() => ({}))
    const { userId, subscription } = body
    if (!userId || !subscription?.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) {
      return NextResponse.json({ error: "userId + subscription with endpoint + keys required" }, { status: 400 })
    }

    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== userId) {
        return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
      }
    }

    const userAgent = req.headers.get("user-agent")?.slice(0, 500) || null

    const { error } = await db.from("user_push_subscriptions").upsert({
      user_id: userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      user_agent: userAgent,
      disabled_at: null,
      created_at: new Date().toISOString(),
    }, { onConflict: "endpoint" })

    if (error) {
      logger.error("push/subscribe insert failed", { error: error.message, userId })
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    logger.error("push/subscribe error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

// DELETE /api/push/subscribe?endpoint=<url>
//
// Soft-disable a subscription (sets disabled_at). Called when the user
// revokes permission client-side or toggles notifications off in settings.
export async function DELETE(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mutation")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  const endpoint = req.nextUrl.searchParams.get("endpoint")
  if (!endpoint) return NextResponse.json({ error: "endpoint required" }, { status: 400 })

  try {
    // Ownership check: only the subscription's owner may disable it.
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser) return NextResponse.json({ error: "User not found" }, { status: 403 })
      const { data: sub } = await db
        .from("user_push_subscriptions")
        .select("user_id")
        .eq("endpoint", endpoint)
        .maybeSingle()
      if (!sub) return NextResponse.json({ error: "Subscription not found" }, { status: 404 })
      if (sub.user_id !== authUser.id) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    await db
      .from("user_push_subscriptions")
      .update({ disabled_at: new Date().toISOString() })
      .eq("endpoint", endpoint)

    return NextResponse.json({ success: true })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
