import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import { errorResponse } from "@/lib/api-errors"

// GET /api/notifications?userId=xxx — fetch own notifications (auth required)
export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ notifications: [] })

  const db = getServiceClient()
  if (!db) return NextResponse.json({ notifications: [] })

  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ notifications: [] })

  // Verify ownership
  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
    if (!authUser || authUser.id !== userId) {
      return NextResponse.json({ notifications: [] })
    }
  }

  try {
    const { data } = await db
      .from("notifications")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50)

    return NextResponse.json({ notifications: data || [] })
  } catch (err) {
    logger.error("Notifications GET error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ notifications: [] })
  }
}

// POST /api/notifications — mark as read (auth required) or create (server-internal)
export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mutation")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  try {
    const { action, userId, notificationId } = await req.json()

    // User-facing actions require auth
    if (action === "mark-read" || action === "mark-all-read") {
      const auth = await verifyAuth(req)
      if (!auth.authenticated) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

      // Verify ownership
      if (auth.privyId && auth.privyId !== "unverified" && userId) {
        const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
        if (!authUser || authUser.id !== userId) {
          return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
      }

      if (action === "mark-read" && notificationId) {
        // Scope by user_id even though we already verified the body's
        // userId matches auth — without it, a user can pass their own
        // userId (passes the ownership check) plus another user's
        // notificationId and silently flip its `read` flag. With the
        // extra .eq, the UPDATE matches 0 rows on a foreign id and
        // becomes a safe no-op.
        await db
          .from("notifications")
          .update({ read: true })
          .eq("id", notificationId)
          .eq("user_id", userId)
        return NextResponse.json({ success: true })
      }

      if (action === "mark-all-read" && userId) {
        await db.from("notifications").update({ read: true }).eq("user_id", userId).eq("read", false)
        return NextResponse.json({ success: true })
      }
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 })
  } catch (err) {
    return errorResponse(err, "Notifications POST error")
  }
}
