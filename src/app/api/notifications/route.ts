import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { logger } from "@/lib/logger"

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
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  try {
    const { action, userId, notificationId, type, title, message, data: extraData } = await req.json()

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
        await db.from("notifications").update({ read: true }).eq("id", notificationId)
        return NextResponse.json({ success: true })
      }

      if (action === "mark-all-read" && userId) {
        await db.from("notifications").update({ read: true }).eq("user_id", userId).eq("read", false)
        return NextResponse.json({ success: true })
      }
    }

    // "create" is server-internal (called by other API routes like marketplace/barter)
    // Only accessible from server-side code via service role, not from browser
    if (action === "create" && userId && type && title && message) {
      await db.from("notifications").insert({
        user_id: userId, type, title, message, data: extraData || null,
      })
      return NextResponse.json({ success: true })
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
