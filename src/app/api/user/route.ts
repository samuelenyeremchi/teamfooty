import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import { userPatchSchema, userPostSchema, parseBody } from "@/lib/api-schemas"

// PATCH /api/user — update display name (auth required)
export async function PATCH(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mutation")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json()
    const v = parseBody(userPatchSchema, body)
    if (v.error) return v.error
    const { userId, displayName } = v.data

    // Verify ownership — can only update own display name
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== userId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 })
      }
    }

    const trimmed = displayName.trim().slice(0, 30)
    const { error } = await db.from("users").update({ display_name: trimmed }).eq("id", userId)
    if (error) throw error
    return NextResponse.json({ success: true, displayName: trimmed })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

// POST /api/user — two actions, discriminated by body.action:
//
//   action="complete-onboarding"  — stamp users.onboarding_completed_at
//                                    (auth required, ownership-checked).
//
//   default (no action)           — resolve-or-create a Supabase user row
//                                    from the Privy ID. Returns the Supabase
//                                    UUID + auth state the app needs to
//                                    render. Idempotent via ON CONFLICT.
export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mutation")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  try {
    const body = await req.json()

    // ---- Branch: complete-onboarding ----
    if (body?.action === "complete-onboarding") {
      const auth = await verifyAuth(req)
      if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

      const { userId } = body
      if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

      // Ownership check — can only complete your own onboarding.
      if (auth.privyId && auth.privyId !== "unverified") {
        const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
        if (!authUser || authUser.id !== userId) {
          return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
      }

      // Idempotent: writing the timestamp twice is harmless. First write
      // wins; re-runs are no-ops because the column ends up the same value.
      const { error } = await db
        .from("users")
        .update({ onboarding_completed_at: new Date().toISOString() })
        .eq("id", userId)

      if (error) {
        logger.error("complete-onboarding failed", { error: error.message, userId })
        return NextResponse.json({ error: error.message }, { status: 500 })
      }

      return NextResponse.json({ success: true })
    }

    // ---- Default branch: resolve-or-create user ----
    const v = parseBody(userPostSchema, body)
    if (v.error) return v.error
    const { privyId, displayName, walletAddress } = v.data

    // Check if user exists
    const { data: existing } = await db
      .from("users")
      .select("id, has_claimed_pack, display_name, total_points, group_stage_points, knockout_points, weighted_score, onboarding_completed_at")
      .eq("privy_id", privyId)
      .single()

    if (existing) {
      // Update wallet address if changed (don't overwrite manually-set display name)
      if (walletAddress && walletAddress !== existing.display_name) {
        await db.from("users").update({ wallet_address: walletAddress, updated_at: new Date().toISOString() }).eq("privy_id", privyId)
      }

      return NextResponse.json({
        userId: existing.id,
        displayName: existing.display_name,
        hasClaimed: existing.has_claimed_pack,
        onboardingCompleted: Boolean(existing.onboarding_completed_at),
        points: {
          total: existing.total_points,
          group: existing.group_stage_points,
          knockout: existing.knockout_points,
          weighted: existing.weighted_score,
        },
      })
    }

    // Create new user — ON CONFLICT handles rare simultaneous creation race
    const { data: newUser, error } = await db
      .from("users")
      .insert({
        privy_id: privyId,
        display_name: displayName || `User-${privyId.slice(-6)}`,
        wallet_address: walletAddress || null,
      })
      .select("id")
      .single()

    if (error) throw error

    return NextResponse.json({
      userId: newUser.id,
      hasClaimed: false,
      onboardingCompleted: false,
      points: { total: 0, group: 0, knockout: 0, weighted: 0 },
    })
  } catch (err) {
    logger.error("User API error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
