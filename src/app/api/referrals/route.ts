import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"

// Badge tier thresholds. Matches the copy in the invite UI. Thresholds
// here are the CANONICAL source — UI imports these constants rather than
// hardcoding the numbers in two places.
//
// TODO (post-sprint): tighten what "counts" as a referral. Production
// qualification should be: referee signed up AND claimed a pack AND
// built a squad AND earned their first point. That shields us from
// fake-account farming and gives the tier badges real meaning.
//
// For Season Zero launch we count on signup. The `first_trade_at` and
// `reward_delivered_at` columns on user_referrals exist for the tighter
// gate; the count query here will swap to WHERE first_point_at IS NOT
// NULL (or similar) when we wire it up.
export const REFERRAL_TIERS = [
  { count: 100, label: "Legend" },
  { count: 50,  label: "Captain" },
  { count: 10,  label: "Scout" },
  { count: 1,   label: "Rookie" },
] as const

function tierForCount(count: number): string | null {
  for (const t of REFERRAL_TIERS) {
    if (count >= t.count) return t.label
  }
  return null
}

// GET /api/referrals?userId=xxx
//
// Returns the caller's referral code, count of referees they've brought in,
// current tier badge, and progress toward the next tier. Auth-gated: users
// can only read their own stats.
export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
    if (!authUser || authUser.id !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
  }

  const { data: user } = await db.from("users").select("ref_code").eq("id", userId).single()
  if (!user?.ref_code) return NextResponse.json({ error: "No ref code — reload after migration 031" }, { status: 500 })

  const { count } = await db
    .from("user_referrals")
    .select("*", { count: "exact", head: true })
    .eq("referrer_id", userId)

  const totalRefs = count ?? 0
  const currentTier = tierForCount(totalRefs)
  // Next tier = first threshold above current count.
  const nextTier = [...REFERRAL_TIERS].reverse().find((t) => t.count > totalRefs)

  return NextResponse.json({
    refCode: user.ref_code,
    totalReferrals: totalRefs,
    currentTier,
    nextTier: nextTier ? { label: nextTier.label, count: nextTier.count } : null,
    tiers: REFERRAL_TIERS,
  })
}

// POST /api/referrals  { action: "record", refCode, refereeId }
//
// Called from the client immediately after a new user signs up, when a
// ?ref=<code> query param was captured from the landing URL. Validates
// the code, enforces no-self-referral, writes the user_referrals row
// (UNIQUE(referee_id) guarantees no double-count).
//
// Auth-gated so only the referee themselves can record their own entry.
export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mutation")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json()
    if (body?.action !== "record") {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    }
    const refCode = typeof body.refCode === "string" ? body.refCode.trim().toLowerCase() : ""
    const refereeId = typeof body.refereeId === "string" ? body.refereeId : ""
    if (!refCode || !refereeId) {
      return NextResponse.json({ error: "refCode + refereeId required" }, { status: 400 })
    }

    // Caller must BE the referee — you can only record your own referral.
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== refereeId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 })
      }
    }

    // Resolve the code → referrer user id.
    const { data: referrer } = await db
      .from("users")
      .select("id")
      .eq("ref_code", refCode)
      .maybeSingle()
    if (!referrer) {
      return NextResponse.json({ error: "Invalid referral code", code: "INVALID_CODE" }, { status: 404 })
    }
    if (referrer.id === refereeId) {
      return NextResponse.json({ error: "Can't refer yourself", code: "SELF_REFERRAL" }, { status: 400 })
    }

    // Insert. Unique constraint on referee_id blocks a second attempt —
    // return a clean "already recorded" instead of a generic 500.
    const { error: insErr } = await db.from("user_referrals").insert({
      referrer_id: referrer.id,
      referee_id: refereeId,
      ref_code: refCode,
    })

    if (insErr) {
      if (insErr.code === "23505") {
        return NextResponse.json(
          { success: false, code: "ALREADY_REFERRED", error: "Referral already recorded for this user" },
          { status: 409 },
        )
      }
      logger.error("referral insert failed", { error: insErr.message, refereeId })
      return NextResponse.json({ error: insErr.message }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
