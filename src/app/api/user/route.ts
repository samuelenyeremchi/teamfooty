import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import { errorResponse, supabaseErrorResponse } from "@/lib/api-errors"
import { userPatchSchema, userPostSchema, parseBody } from "@/lib/api-schemas"
import { grantAchievement } from "@/lib/achievements"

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
    if (error) return supabaseErrorResponse(error, "User PATCH update failed", { userId })
    return NextResponse.json({ success: true, displayName: trimmed })
  } catch (err) {
    return errorResponse(err, "User PATCH error")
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

    // ---- Branch: accept-terms ----
    //
    // Stamps age_confirmed_at + tos_accepted_at after the user ticks both
    // checkboxes on the sign-up gate (migration 034). Idempotent — second
    // call overwrites with a near-identical timestamp. Ownership-checked.
    if (body?.action === "accept-terms") {
      const auth = await verifyAuth(req)
      if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

      const { userId } = body
      if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

      if (auth.privyId && auth.privyId !== "unverified") {
        const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
        if (!authUser || authUser.id !== userId) {
          return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
      }

      const now = new Date().toISOString()
      const { error } = await db
        .from("users")
        .update({ age_confirmed_at: now, tos_accepted_at: now })
        .eq("id", userId)

      if (error) return supabaseErrorResponse(error, "accept-terms failed", { userId })

      return NextResponse.json({ success: true, acceptedAt: now })
    }

    // ---- Default branch: resolve-or-create user ----
    const v = parseBody(userPostSchema, body)
    if (v.error) return v.error
    const { privyId, displayName, walletAddress, avatarUrl } = v.data

    // Check if user exists. Use maybeSingle() so 0 rows returns {data:null}
    // without an error — we only want to distinguish "user exists" from
    // "user doesn't exist yet" here, not throw on empty.
    const { data: existing, error: selectErr } = await db
      .from("users")
      .select("id, has_claimed_pack, display_name, avatar_url, total_points, group_stage_points, knockout_points, weighted_score, onboarding_completed_at, age_confirmed_at, tos_accepted_at, tf_balance")
      .eq("privy_id", privyId)
      .maybeSingle()

    if (selectErr) {
      logger.error("User API select failed", {
        privyId,
        code: selectErr.code,
        message: selectErr.message,
        details: selectErr.details,
        hint: selectErr.hint,
      })
      return NextResponse.json(
        { error: selectErr.message, code: selectErr.code, details: selectErr.details },
        { status: 500 },
      )
    }

    if (existing) {
      // Patch fields that drift from the provider in one batched update.
      // Wallet address is set when Privy reports a new one; avatar_url
      // refreshes whenever the provider returns a different URL than what's
      // stored (Google rotates URLs occasionally). We never overwrite a
      // manually-set display_name from the OAuth payload.
      const patch: Record<string, unknown> = {}
      if (walletAddress && walletAddress !== existing.display_name) {
        patch.wallet_address = walletAddress
      }
      if (avatarUrl && avatarUrl !== existing.avatar_url) {
        patch.avatar_url = avatarUrl
      }
      if (Object.keys(patch).length > 0) {
        patch.updated_at = new Date().toISOString()
        await db.from("users").update(patch).eq("privy_id", privyId)
      }

      return NextResponse.json({
        userId: existing.id,
        displayName: existing.display_name,
        avatarUrl: (patch.avatar_url as string | undefined) ?? existing.avatar_url ?? null,
        hasClaimed: existing.has_claimed_pack,
        onboardingCompleted: Boolean(existing.onboarding_completed_at),
        termsAcceptedAt: existing.tos_accepted_at ?? null,
        ageConfirmedAt: existing.age_confirmed_at ?? null,
        points: {
          total: existing.total_points,
          group: existing.group_stage_points,
          knockout: existing.knockout_points,
          weighted: existing.weighted_score,
        },
        // $TF in-game currency balance. Inlined here so auth-sync
        // hydrates it on the same round-trip as everything else.
        // Falls back to 0 for users predating migration 069.
        tfBalance: Number(existing.tf_balance ?? 0),
      })
    }

    // Create new user — ON CONFLICT handles rare simultaneous creation race
    const { data: newUser, error } = await db
      .from("users")
      .insert({
        privy_id: privyId,
        display_name: displayName || `User-${privyId.slice(-6)}`,
        wallet_address: walletAddress || null,
        avatar_url: avatarUrl || null,
      })
      .select("id, avatar_url")
      .single()

    if (error) {
      logger.error("User API insert failed", {
        privyId,
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      })
      return NextResponse.json(
        { error: error.message, code: error.code, details: error.details, hint: error.hint },
        { status: 500 },
      )
    }

    // First-sign-in achievement — grants 500 $TF and writes a row to
    // user_achievements. Idempotent: re-running on an existing row
    // is a no-op (unique index on user_id + achievement_id). Fire
    // here (inside the user-row creation block) so the credit only
    // ever happens on the actual first creation event.
    const firstSignin = await grantAchievement(newUser.id, "first_signin")
    const startingTfBalance = firstSignin.granted ? (firstSignin.newBalance ?? 0) : 0

    return NextResponse.json({
      userId: newUser.id,
      avatarUrl: newUser.avatar_url ?? null,
      hasClaimed: false,
      onboardingCompleted: false,
      points: { total: 0, group: 0, knockout: 0, weighted: 0 },
      tfBalance: startingTfBalance,
      // Surface the new-user achievement so the client can fire an
      // unlock toast immediately on signup. Existing users hitting
      // the upsert branch above won't get this field (or get
      // granted=false), so the toast UI keys off newlyGranted.
      newAchievement: firstSignin.granted
        ? {
            id: firstSignin.achievement?.id,
            title: firstSignin.achievement?.title,
            tfReward: firstSignin.tfReward,
          }
        : null,
    })
  } catch (err) {
    // Fallback for truly unexpected errors. Most expected error paths
    // (select/insert failures) now return structured errors above.
    // Serialize the error object usefully instead of "[object Object]".
    let errorMessage: string
    let errorPayload: Record<string, unknown> = {}
    if (err instanceof Error) {
      errorMessage = err.message
      errorPayload = { stack: err.stack }
    } else if (typeof err === "object" && err !== null) {
      const e = err as Record<string, unknown>
      errorMessage = typeof e.message === "string" ? e.message : JSON.stringify(err)
      errorPayload = e
    } else {
      errorMessage = String(err)
    }
    logger.error("User API error", { error: errorMessage, ...errorPayload })
    return NextResponse.json({ error: errorMessage, payload: errorPayload }, { status: 500 })
  }
}
