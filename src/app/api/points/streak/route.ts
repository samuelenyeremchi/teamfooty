// /api/points/streak — daily sign-in streak peek + claim.
//
// GET  ?userId=xxx → current streak state (peek; no side effects)
// POST { userId }  → claim today's reward (idempotent per UTC day)
//
// Both auth-gated. Ownership verified the same way as /api/balance
// and /api/points — userId must belong to the Privy id on the request.
//
// The streak claim is the user's most visible daily earn surface,
// so the response includes everything the UI needs to render the
// post-claim state without a second round-trip: new points balance,
// new streak position, the reward credited, and any milestone
// achievement that got crossed.

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { peekStreak, claimStreak } from "@/lib/streak"
import { errorResponse } from "@/lib/api-errors"

async function verifyOwnership(req: NextRequest, userId: string) {
  const auth = await verifyAuth(req)
  if (!auth.authenticated) {
    return { ok: false as const, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) }
  }
  const db = getServiceClient()
  if (!db) {
    return { ok: false as const, response: NextResponse.json({ error: "DB not configured" }, { status: 500 }) }
  }
  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
    if (!authUser || authUser.id !== userId) {
      return { ok: false as const, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) }
    }
  }
  return { ok: true as const, db }
}

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

  const check = await verifyOwnership(req, userId)
  if (!check.ok) return check.response

  try {
    const state = await peekStreak(userId)
    return NextResponse.json(state)
  } catch (err) {
    return errorResponse(err, "Streak peek failed", { userId })
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const userId: string | undefined = body && typeof body.userId === "string" ? body.userId : undefined
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

  // Rate-limit bucketed by userId so a forgetful UI calling claim
  // twice in quick succession doesn't get blocked by per-IP limits
  // for legitimate users on shared networks (Egypt, Nigeria, etc.
  // common case). Using the generic mutation preset (60/min) which
  // is more than enough for a once-per-day-per-user claim.
  const rl = await enforceRateLimit(req, "mutation", userId)
  if (rl) return rl

  const check = await verifyOwnership(req, userId)
  if (!check.ok) return check.response

  try {
    const result = await claimStreak(userId)
    if (!result.success) {
      return NextResponse.json({ error: result.error || "Claim failed" }, { status: 500 })
    }
    return NextResponse.json(result)
  } catch (err) {
    return errorResponse(err, "Streak claim failed", { userId })
  }
}
