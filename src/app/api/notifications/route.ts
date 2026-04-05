import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"

// GET /api/notifications?userId=xxx — fetch user's notifications
export async function GET(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ notifications: [] })

  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ notifications: [] })

  try {
    const { data } = await db
      .from("notifications")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50)

    return NextResponse.json({ notifications: data || [] })
  } catch {
    return NextResponse.json({ notifications: [] })
  }
}

// POST /api/notifications — mark as read or create notification
export async function POST(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  try {
    const { action, userId, notificationId, type, title, message, data: extraData } = await req.json()

    if (action === "mark-read" && notificationId) {
      await db.from("notifications").update({ read: true }).eq("id", notificationId)
      return NextResponse.json({ success: true })
    }

    if (action === "mark-all-read" && userId) {
      await db.from("notifications").update({ read: true }).eq("user_id", userId).eq("read", false)
      return NextResponse.json({ success: true })
    }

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
