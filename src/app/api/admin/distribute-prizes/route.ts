import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { isAdminSecretValid, logAdminAction, auditAdminCall } from "@/lib/admin-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { notifyUser } from "@/lib/notifications"

// POST /api/admin/distribute-prizes
//
// Snapshot the leaderboard at a given phase and queue Season Zero rewards
// into prize_distributions. Rewards are queued (status='queued') not
// delivered — a separate user-triggered claim flow mints the actual packs /
// Elite cards. This split lets admins re-run the computation safely if
// scoring data gets corrected before anyone has redeemed.
//
// Idempotent: if a user already has a queued row for this tournament +
// phase, they are skipped. Re-running with a different reward tier would
// require manually cancelling the existing queued rows first.
//
// Body:
//   {
//     secret: <ADMIN_API_SECRET or CRON_SECRET>,
//     tournamentId?: string,          // default 'wc2026'
//     phase: 'group' | 'final',
//     dryRun?: boolean                // preview without inserting
//   }
//
// Tiers (Season Zero, non-cash):
//   Top 10%        → Elite Bundle (free pack + guaranteed Elite card)
//   Next 5%        → Elite Card
//   Next 15%       → Free Pack
//   All remaining  → Starter Pack (delivered when phase === 'final')

type RewardType = "pack" | "elite_card" | "elite_bundle"

interface TierConfig {
  label: string
  rewardType: RewardType
  /** Fraction of total ranked users eligible. Cumulative — calculated outside. */
  sliceEnd: number
}

// Cumulative cutoffs. 0.10 = top 10%. 0.15 = top 15% (so tier-2 is 10-15).
const TIERS: TierConfig[] = [
  { label: "Top 10%", rewardType: "elite_bundle", sliceEnd: 0.10 },
  { label: "Next 5%", rewardType: "elite_card",   sliceEnd: 0.15 },
  { label: "Next 15%", rewardType: "pack",        sliceEnd: 0.30 },
]

function rewardLabel(type: RewardType): string {
  if (type === "elite_bundle") return "Elite Bundle (pack + guaranteed Elite)"
  if (type === "elite_card") return "guaranteed Elite card"
  return "free pack"
}

export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  const body = await req.json().catch(() => ({ secret: "" }))
  const secret = body?.secret
  const endpoint = "/api/admin/distribute-prizes"

  if (!isAdminSecretValid(secret)) {
    await logAdminAction({ req, endpoint, payload: null, secret, status: 401, error: "Unauthorized" })
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  return auditAdminCall({ req, endpoint, body, secret }, async () => {
    const db = getServiceClient()
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    const tournamentId = typeof body?.tournamentId === "string" ? body.tournamentId : "wc2026"
    const phase = body?.phase
    const dryRun = body?.dryRun === true

    if (phase !== "group" && phase !== "final") {
      return NextResponse.json({ error: "phase must be 'group' or 'final'" }, { status: 400 })
    }

    // Tournament must exist so we're not queuing rewards for a ghost.
    const { data: tournament } = await db
      .from("tournament_state")
      .select("id, phase")
      .eq("id", tournamentId)
      .maybeSingle()
    if (!tournament) {
      return NextResponse.json({ error: `Tournament '${tournamentId}' not found` }, { status: 404 })
    }

    // Leaderboard snapshot. Use weighted_score as the canonical ranking; ties
    // break on total_points then id (deterministic).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: users } = await (db.from("users") as any)
      .select("id, display_name, weighted_score, total_points")
      .order("weighted_score", { ascending: false })
      .order("total_points", { ascending: false })
      .order("id", { ascending: true })

    if (!users || users.length === 0) {
      return NextResponse.json({ error: "No users to rank" }, { status: 400 })
    }

    const total = users.length
    const topUserScore = Number(users[0].weighted_score) || 0
    const scoresAllZero = topUserScore === 0

    // Guard against ranking on zero-scores. With every user at 0, the
    // deterministic tiebreaker falls through to id (UUID order), which is
    // arbitrary. Operator must acknowledge via confirmZeroScores: true.
    if (scoresAllZero && body?.confirmZeroScores !== true) {
      return NextResponse.json(
        {
          error: "Every user has weighted_score = 0 — ranking would be by UUID order, not merit.",
          code: "ZERO_SCORES",
          hint: "Run the scoring pipeline first, or pass confirmZeroScores: true to force.",
          totalUsers: total,
        },
        { status: 409 },
      )
    }

    if (scoresAllZero) {
      logger.warn("distribute-prizes running with zero weighted_scores (operator-forced)", {
        tournamentId,
        phase,
        totalUsers: total,
      })
    }

    // Users who already have a queued row for this tournament + phase are
    // skipped. Admin can cancel + re-run if tiers need to change.
    const { data: alreadyQueued } = await db
      .from("prize_distributions")
      .select("user_id")
      .eq("tournament_id", tournamentId)
      .eq("phase", phase)
      .eq("status", "queued")
    const skip = new Set((alreadyQueued || []).map((r) => r.user_id as string))

    type Distribution = {
      userId: string
      displayName: string
      rank: number
      rewardType: RewardType
      tierLabel: string
    }
    const planned: Distribution[] = []

    for (let i = 0; i < users.length; i++) {
      const u = users[i]
      if (skip.has(u.id)) continue

      const pct = (i + 1) / total  // cumulative position (0, 1]
      let tier: TierConfig | undefined
      for (const t of TIERS) {
        if (pct <= t.sliceEnd) {
          tier = t
          break
        }
      }
      if (!tier) {
        // "All remaining" gets a starter pack — only at final phase, not group.
        if (phase === "final") {
          planned.push({
            userId: u.id,
            displayName: u.display_name || "Player",
            rank: i + 1,
            rewardType: "pack",
            tierLabel: "Participation Pack",
          })
        }
        continue
      }

      planned.push({
        userId: u.id,
        displayName: u.display_name || "Player",
        rank: i + 1,
        rewardType: tier.rewardType,
        tierLabel: tier.label,
      })
    }

    if (dryRun) {
      return NextResponse.json({
        dryRun: true,
        tournamentId,
        phase,
        totalRanked: total,
        queueable: planned.length,
        skippedAlreadyQueued: skip.size,
        preview: planned.slice(0, 20),
      })
    }

    // Bulk insert in chunks to stay under row-limit for any single batch.
    const CHUNK = 500
    let inserted = 0
    const errors: Array<{ userId: string; error: string }> = []

    for (let i = 0; i < planned.length; i += CHUNK) {
      const chunk = planned.slice(i, i + CHUNK)
      const rows = chunk.map((p) => ({
        tournament_id: tournamentId,
        phase,
        rank: p.rank,
        user_id: p.userId,
        reward_type: p.rewardType,
        reward_ref: null,
        status: "queued" as const,
      }))

      const { error } = await db.from("prize_distributions").insert(rows)
      if (error) {
        logger.error("prize_distributions insert chunk failed", {
          error: error.message,
          chunkStart: i,
          chunkSize: chunk.length,
        })
        for (const p of chunk) errors.push({ userId: p.userId, error: error.message })
        continue
      }
      inserted += chunk.length

      // Fire notifications after successful insert so we don't notify users
      // whose insert rolled back. Parallel but bounded per chunk.
      await Promise.all(chunk.map((p) =>
        notifyUser(
          p.userId,
          "reward_queued",
          `Season Zero reward unlocked`,
          `You finished ${phase === "group" ? "the group stage" : "the tournament"} ranked #${p.rank}. You've earned ${rewardLabel(p.rewardType)}.`,
          { phase, rank: p.rank, rewardType: p.rewardType, tier: p.tierLabel },
        )
      ))
    }

    return NextResponse.json({
      success: true,
      tournamentId,
      phase,
      totalRanked: total,
      inserted,
      skippedAlreadyQueued: skip.size,
      errors: errors.length > 0 ? errors : undefined,
    })
  })
}
