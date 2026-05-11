import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import { tierFromLegacyRewardType } from "@/lib/rewards-tiers"
import type { UiReward } from "@/types/rewards"

// POST /api/rewards/claim
// Body: { rewardId: string }
//
// Closes the leader-claim loop for pack-style rewards. The admin
// /api/admin/distribute-prizes pipeline writes prize_distributions
// rows with status='queued' for every winning rank. ClaimPack renders
// a hold-to-claim CTA against those queued rows; on release it fires
// `onClaim`, which posts here.
//
// State machine
// -------------
// queued     → delivered   (this endpoint — pack is in the wallet,
//                           sealed, awaiting S26/27 kickoff)
// delivered  → opened      (separate flow at S26/27 kickoff)
//
// Why pack rewards don't open immediately: WC '26 is Season Zero —
// rewards live as sealed packs in the wallet until the 2026/27 club
// season starts. Opening = burning the seal + minting the underlying
// cards into player_cards (handled by a future worker, not this
// endpoint).
//
// Authorisation: the reward's user_id MUST match the authenticated
// Privy user's resolved user_id. The .eq("user_id", authUserId)
// clause on the UPDATE enforces it server-side, so spoofed rewardIds
// can't cross-claim someone else's pack.
//
// Idempotency: the WHERE clause includes status='queued', so re-
// firing on a row that's already delivered returns null data and we
// respond 409 — the UI's optimistic flip stays consistent.

const PACK_REWARD_TYPES = ["pack", "elite_card", "elite_bundle"] as const
type LegacyRewardType = (typeof PACK_REWARD_TYPES)[number]

// Hardcoded S26/27 unlock for WC '26 pack rewards. Mirrors the value
// in /api/rewards/list — should move onto tournament_state when the
// post-WC scheduling flow lands.
const S26_27_KICKOFF_ISO = "2026-08-15T00:00:00Z"

interface DistRow {
  id: string
  tournament_id: string
  competition_id: string | null
  phase: "group" | "final"
  rank: number
  user_id: string
  reward_type: LegacyRewardType | "usdc"
  status: "queued" | "delivered" | "cancelled"
  awarded_at: string
  delivered_at: string | null
}

export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mutation")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
  }

  let body: { rewardId?: string; userId?: string }
  try {
    body = (await req.json()) as { rewardId?: string; userId?: string }
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const rewardId = body.rewardId?.trim()
  if (!rewardId) {
    return NextResponse.json({ error: "rewardId required" }, { status: 400 })
  }

  // Resolve the Privy session to an internal users.id. Dev mode skips
  // this check by accepting a body.userId; production verifies the
  // mapping or 403s.
  let authUserId: string | null = null
  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db
      .from("users")
      .select("id")
      .eq("privy_id", auth.privyId)
      .single()
    if (!authUser) {
      return NextResponse.json({ error: "User not found" }, { status: 403 })
    }
    authUserId = authUser.id as string
  } else if (body.userId) {
    authUserId = body.userId
  }
  if (!authUserId) {
    return NextResponse.json({ error: "Auth context missing user" }, { status: 401 })
  }

  // Single-statement WHERE+UPDATE — eliminates the read-modify-write
  // race that a fetch-then-update would expose. The .eq filters
  // guarantee:
  //   * id matches (rewardId)
  //   * the row belongs to the authenticated user
  //   * it's still queued (idempotency / replay protection)
  //   * it's a pack-style reward, not a USDC distribution (those
  //     flow through /api/admin/payout, not this endpoint)
  const nowIso = new Date().toISOString()
  const { data: updated, error: updErr } = await db
    .from("prize_distributions")
    .update({ status: "delivered", delivered_at: nowIso })
    .eq("id", rewardId)
    .eq("user_id", authUserId)
    .eq("status", "queued")
    .in("reward_type", PACK_REWARD_TYPES as unknown as string[])
    .select(
      "id, tournament_id, competition_id, phase, rank, user_id, reward_type, status, awarded_at, delivered_at",
    )
    .maybeSingle<DistRow>()

  if (updErr) {
    logger.error("rewards/claim update failed", {
      error: updErr.message,
      rewardId,
      userId: authUserId,
    })
    return NextResponse.json({ error: "Failed to claim reward" }, { status: 500 })
  }

  if (!updated) {
    // No matching queued row — either the id is wrong, belongs to
    // someone else, was already delivered, or is a USDC type. All
    // three are indistinguishable to the client by design; we don't
    // leak which row exists.
    return NextResponse.json(
      { error: "Reward not claimable" },
      { status: 409 },
    )
  }

  const uiReward: UiReward = {
    id: updated.id,
    managerId: updated.user_id,
    tournamentId: updated.tournament_id,
    competitionId: updated.competition_id,
    rank: updated.rank,
    tier: tierFromLegacyRewardType(updated.reward_type as LegacyRewardType, updated.rank),
    status: "sealed",
    awardedAt: updated.awarded_at,
    claimedAt: updated.delivered_at,
    unlocksAt: S26_27_KICKOFF_ISO,
  }

  return NextResponse.json({ reward: uiReward, unlocksAt: S26_27_KICKOFF_ISO })
}
