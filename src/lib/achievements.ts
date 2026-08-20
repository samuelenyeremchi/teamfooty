// Achievement grant helpers — server-only.
//
// Achievements are defined in the `achievements` catalog table
// (seeded by migration 069). When a user triggers an achievement
// (e.g. opens their first pack), the relevant API route calls
// `grantAchievement(userId, achievementId)` from here.
//
// Granting is idempotent for one-time achievements: the unique
// index on (user_id, achievement_id, period_key) means a duplicate
// insert is a no-op silent failure (we catch and return
// `alreadyGranted: true`). The points reward is awarded in the same
// pass via `creditTf`, and only when the insert succeeds — so
// re-triggers can't double-pay.
//
// For repeatable achievements (none yet in the launch catalog),
// callers pass an explicit `periodKey` (e.g. "2026-W19" for a
// weekly repeatable) so each period gets its own row + reward.

import "server-only"

import { getServiceClient } from "./supabase-server"
import { awardPoints } from "./points"
import { logger } from "./logger"

export type AchievementId =
  | "first_signin"
  | "first_pack"
  | "first_squad"
  | "first_marketplace"
  | "first_forge"
  | "streak_d3"
  | "streak_d7"
  | "streak_d14"
  | "streak_d30"
  | "first_comp_win"
  | "collection_10"
  | "collection_22"

export interface GrantResult {
  success: boolean
  /** TRUE if the achievement was newly granted on this call. FALSE if
   *  the user already had it (idempotent retry) — the caller should
   *  treat this as a normal "nothing to do" outcome, not an error. */
  granted: boolean
  /** TF amount credited on this grant. Zero if not newly granted. */
  pointsReward: number
  /** Achievement metadata so the caller can fire a toast / unlock
   *  notification. Null if the achievement isn't in the catalog. */
  achievement: {
    id: string
    title: string
    description: string
  } | null
  newBalance?: number
  error?: string
}

/**
 * Grant an achievement to a user. Idempotent for one-time
 * achievements (default `periodKey = ""`). For repeatable
 * achievements, pass a period discriminator.
 *
 * Sequence:
 *   1. Look up the achievement catalog row (title, points_reward)
 *   2. Insert into user_achievements — relies on unique index for
 *      idempotency. Catches unique_violation as a success-but-not-
 *      newly-granted signal.
 *   3. If newly granted, award the points_reward via awardPoints (which
 *      writes the ledger row atomically).
 */
export async function grantAchievement(
  userId: string,
  achievementId: AchievementId,
  periodKey = "",
): Promise<GrantResult> {
  const db = getServiceClient()
  if (!db) {
    return { success: false, granted: false, pointsReward: 0, achievement: null, error: "Service client unavailable" }
  }

  // Look up the catalog entry. If the achievement isn't seeded
  // (e.g. someone passes a stale id after a catalog edit), bail
  // cleanly — don't write a user_achievements row for an unknown
  // achievement_id (FK would reject it anyway).
  const { data: catalog, error: catalogErr } = await db
    .from("achievements")
    .select("id, title, description, points_reward, is_active")
    .eq("id", achievementId)
    .maybeSingle()

  if (catalogErr) {
    logger.warn("achievement catalog read failed", { error: catalogErr.message, achievementId })
    return { success: false, granted: false, pointsReward: 0, achievement: null, error: catalogErr.message }
  }
  if (!catalog || !catalog.is_active) {
    return { success: false, granted: false, pointsReward: 0, achievement: null, error: "Achievement not found or inactive" }
  }

  // Insert the user_achievements row. On unique-violation (user
  // already has this achievement for this period), short-circuit
  // with granted=false. Any other error bubbles as a failure.
  const { error: insertErr } = await db.from("user_achievements").insert({
    user_id: userId,
    achievement_id: achievementId,
    period_key: periodKey,
    claimed: true,                  // we credit TF immediately below
    claimed_at: new Date().toISOString(),
  })

  if (insertErr) {
    // Postgres unique_violation. Idempotent re-trigger → already granted.
    if (insertErr.code === "23505") {
      return {
        success: true,
        granted: false,
        pointsReward: 0,
        achievement: {
          id: catalog.id as string,
          title: catalog.title as string,
          description: catalog.description as string,
        },
      }
    }
    logger.warn("user_achievement insert failed", { error: insertErr.message, userId, achievementId })
    return { success: false, granted: false, pointsReward: 0, achievement: null, error: insertErr.message }
  }

  // Insert succeeded. Award the points reward (idempotent at the
  // grant-attempt level — we only credit on a NEW grant, never on
  // a re-trigger that landed in the unique-violation branch above).
  const pointsReward = Number(catalog.points_reward ?? 0)
  if (pointsReward > 0) {
    const credit = await awardPoints(
      userId,
      pointsReward,
      `achievement:${achievementId}`,
      { achievementId, periodKey },
    )
    if (!credit.success) {
      // Edge case: insert landed, credit failed. Log loudly — we
      // could either roll back the achievement row (compensating
      // delete) or leave it as "earned but uncredited" and run a
      // reconciler. Leaving it for manual reconcile is safer than
      // deleting the unique row that prevents re-grant.
      logger.error("achievement credited but TF credit failed", {
        userId, achievementId, pointsReward, error: credit.error,
      })
      return {
        success: false,
        granted: true,
        pointsReward,
        achievement: {
          id: catalog.id as string,
          title: catalog.title as string,
          description: catalog.description as string,
        },
        error: credit.error,
      }
    }
    return {
      success: true,
      granted: true,
      pointsReward,
      achievement: {
        id: catalog.id as string,
        title: catalog.title as string,
        description: catalog.description as string,
      },
      newBalance: credit.newBalance,
    }
  }

  // Zero-reward achievement (cosmetic / status-only). Mark granted
  // without crediting.
  return {
    success: true,
    granted: true,
    pointsReward: 0,
    achievement: {
      id: catalog.id as string,
      title: catalog.title as string,
      description: catalog.description as string,
    },
  }
}

/**
 * Convenience: grant a streak milestone (`streak_d3` / `streak_d7` /
 * `streak_d14` / `streak_d30`) based on the new streak position.
 * Called by the streak claim endpoint after a successful claim.
 * Returns the granted achievement (if any) so the caller can include
 * it in the response payload for toast UX.
 */
export async function maybeGrantStreakMilestone(
  userId: string,
  newStreakLength: number,
): Promise<GrantResult | null> {
  const milestoneId =
    newStreakLength >= 30 ? "streak_d30" as const
      : newStreakLength >= 14 ? "streak_d14" as const
      : newStreakLength >= 7 ? "streak_d7" as const
      : newStreakLength >= 3 ? "streak_d3" as const
      : null
  if (!milestoneId) return null
  return grantAchievement(userId, milestoneId)
}

/**
 * List a user's earned achievements with catalog metadata joined in.
 * Used by the profile gallery surface. Returns rows ordered by most
 * recently unlocked first.
 */
export async function getUserAchievements(userId: string) {
  const db = getServiceClient()
  if (!db) return []

  const { data, error } = await db
    .from("user_achievements")
    .select(`
      achievement_id,
      period_key,
      unlocked_at,
      claimed,
      achievements!inner ( id, title, description, points_reward, category, display_order )
    `)
    .eq("user_id", userId)
    .order("unlocked_at", { ascending: false })

  if (error) {
    logger.warn("user achievements read failed", { error: error.message, userId })
    return []
  }
  return data ?? []
}
