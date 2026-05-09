import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { logger } from "@/lib/logger"
import { tierFromLegacyRewardType } from "@/lib/rewards-tiers"
import type { UiReward, RewardStatus } from "@/types/rewards"

// GET /api/rewards/list?userId=<uuid>
//
// Returns the user's queued and delivered (sealed) WC reward packs in
// the canonical UiReward shape that ClaimPack and WalletRewards
// consume. Auth-required; the Privy token must resolve to the same
// user_id passed in the query.
//
// Why query param + auth instead of just auth: matches the codebase
// convention (see /api/picks). The token is the trust anchor; the
// userId is just routing.
//
// Rewards filter
// --------------
// status IN ('queued', 'delivered')        -- excludes cancelled
// reward_type IN ('pack', 'elite_card', 'elite_bundle')  -- excludes usdc
//                                              (those flow through
//                                              /api/user-earnings instead)
//
// Status mapping (DB → UI):
//   queued    → "queued"   (user hasn't claimed yet — show CTA)
//   delivered → "sealed"   (claimed; pack is in wallet, locked until
//                           S26/27 kickoff opens it)
//
// The DB schema doesn't yet have a separate "sealed" state; until the
// pack-opening worker for S26/27 runs, every delivered row is by
// definition sealed (the pack hasn't been opened into cards). When
// that worker ships, it will flip status to a new 'opened' value and
// this endpoint will map ('opened' → 'delivered') instead.

const PACK_REWARD_TYPES = ["pack", "elite_card", "elite_bundle"] as const
type LegacyRewardType = (typeof PACK_REWARD_TYPES)[number]

// S26/27 kickoff — when sealed packs open. Hardcoded for WC '26
// rewards; later this should come off tournament_state or a config
// table keyed by tournament_id.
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

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
  }

  const url = new URL(req.url)
  const userId = url.searchParams.get("userId")
  if (!userId) {
    return NextResponse.json({ error: "userId required" }, { status: 400 })
  }

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  // Confirm the auth token resolves to the same user we're reading
  // for. Privy unverified mode (dev) skips this check.
  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db
      .from("users")
      .select("id")
      .eq("privy_id", auth.privyId)
      .single()
    if (!authUser || authUser.id !== userId) {
      return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
    }
  }

  const { data, error } = await db
    .from("prize_distributions")
    .select("id, tournament_id, competition_id, phase, rank, user_id, reward_type, status, awarded_at, delivered_at")
    .eq("user_id", userId)
    .in("status", ["queued", "delivered"])
    .in("reward_type", PACK_REWARD_TYPES as unknown as string[])
    .order("awarded_at", { ascending: false })

  if (error) {
    logger.error("rewards/list fetch failed", { error: error.message, userId })
    return NextResponse.json({ error: "Failed to load rewards" }, { status: 500 })
  }

  const rows = (data ?? []) as DistRow[]
  const rewards: UiReward[] = rows.map((r) => ({
    id: r.id,
    managerId: r.user_id,
    tournamentId: r.tournament_id,
    competitionId: r.competition_id,
    rank: r.rank,
    tier: tierFromLegacyRewardType(r.reward_type as LegacyRewardType, r.rank),
    status: dbStatusToUiStatus(r.status),
    awardedAt: r.awarded_at,
    claimedAt: r.delivered_at,
    unlocksAt: S26_27_KICKOFF_ISO,
  }))

  return NextResponse.json({ rewards, unlocksAt: S26_27_KICKOFF_ISO })
}

function dbStatusToUiStatus(status: "queued" | "delivered" | "cancelled"): RewardStatus {
  if (status === "queued") return "queued"
  if (status === "delivered") return "sealed"
  // 'cancelled' is filtered out at the query — defensive default.
  return "queued"
}
