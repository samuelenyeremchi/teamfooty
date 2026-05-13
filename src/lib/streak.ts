// Daily sign-in streak helpers — server-only.
//
// Each user has at most one row in `daily_streak` (created on first
// claim). The state machine:
//
//   peek():  read current state, compute "is today claimable" and
//            "what's the next reward worth"
//   claim(): mark today as claimed, advance or reset the streak
//            counter, credit the streak reward in $TF, and grant
//            any streak milestone achievement that gets crossed.
//
// "Today" is keyed by UTC date so the boundary is consistent across
// users regardless of timezone. We're explicit about that in the
// UI copy — "resets at midnight UTC."
//
// Reward curve lives in lib/tf-display.ts (STREAK_REWARDS), capped
// at day 30 (STREAK_REWARD_AT_CAP). The curve is intentionally
// front-loaded (faster ramp early days) to build the daily-return
// habit, then flat above day 30 to prevent runaway payouts.

import "server-only"

import { getServiceClient } from "./supabase-server"
import { creditTf } from "./tf-currency"
import { STREAK_REWARDS, STREAK_MAX_DAY, STREAK_REWARD_AT_CAP } from "./tf-display"
import { maybeGrantStreakMilestone, type GrantResult } from "./achievements"
import { logger } from "./logger"

export interface StreakState {
  /** Current streak length (after most recent successful claim). */
  currentStreak: number
  /** Longest streak this user has ever achieved. */
  longestStreak: number
  /** ISO timestamp of last claim, or null if never claimed. */
  lastClaimAt: string | null
  /** TRUE if the user can claim today's reward. FALSE if already
   *  claimed for the current UTC date. */
  canClaimToday: boolean
  /** If today is claimable: the $TF reward for the *next* streak
   *  position the user will be at after claiming. Used by the UI
   *  to render "Claim 250 $TF" on the button. */
  nextReward: number
  /** If today is claimable: the streak position the user will be at
   *  after claiming (1 if starting fresh / resetting after a gap;
   *  current+1 if extending). */
  nextStreakLength: number
}

export interface ClaimResult {
  success: boolean
  /** TRUE if today's reward was credited on this call. FALSE if the
   *  user already claimed today (idempotent retry). */
  claimed: boolean
  /** Reward credited on this call. Zero on idempotent retries. */
  tfReward: number
  /** Streak position after the claim. */
  newStreakLength: number
  /** New $TF balance after the credit. */
  newBalance?: number
  /** Streak milestone achievement granted by this claim (if any).
   *  UI uses this to fire a "you earned X" toast separately from
   *  the day's streak reward. */
  achievement?: GrantResult | null
  error?: string
}

// ---------------------------------------------------------------------------
// Date math — UTC-based to avoid timezone drift
// ---------------------------------------------------------------------------

function utcDateKey(d = new Date()): string {
  // YYYY-MM-DD in UTC
  return d.toISOString().slice(0, 10)
}

function isSameUtcDay(a: Date, b: Date): boolean {
  return utcDateKey(a) === utcDateKey(b)
}

function isNextUtcDay(prev: Date, current: Date): boolean {
  // True if `current` is exactly one UTC day after `prev`.
  const next = new Date(prev)
  next.setUTCDate(next.getUTCDate() + 1)
  return utcDateKey(next) === utcDateKey(current)
}

// ---------------------------------------------------------------------------
// Reward lookup
// ---------------------------------------------------------------------------

/** Reward for a given streak position (1-based). Day > 30 returns
 *  the cap value. Day 0 / negative returns 0 (defensive). */
export function rewardForStreakDay(day: number): number {
  if (day <= 0) return 0
  if (day > STREAK_MAX_DAY) return STREAK_REWARD_AT_CAP
  return STREAK_REWARDS[day] ?? STREAK_REWARD_AT_CAP
}

// ---------------------------------------------------------------------------
// Peek
// ---------------------------------------------------------------------------

export async function peekStreak(userId: string): Promise<StreakState> {
  const db = getServiceClient()
  if (!db) {
    return {
      currentStreak: 0,
      longestStreak: 0,
      lastClaimAt: null,
      canClaimToday: false,
      nextReward: 0,
      nextStreakLength: 0,
    }
  }

  const { data, error } = await db
    .from("daily_streak")
    .select("current_streak, longest_streak, last_claim_at")
    .eq("user_id", userId)
    .maybeSingle()

  if (error) {
    logger.warn("streak peek failed", { error: error.message, userId })
  }

  const now = new Date()
  const lastClaimAt = data?.last_claim_at as string | null | undefined
  const currentStreak = Number(data?.current_streak ?? 0)
  const longestStreak = Number(data?.longest_streak ?? 0)

  // First-ever claim → claimable, will land at day 1.
  if (!lastClaimAt) {
    return {
      currentStreak: 0,
      longestStreak,
      lastClaimAt: null,
      canClaimToday: true,
      nextReward: rewardForStreakDay(1),
      nextStreakLength: 1,
    }
  }

  const lastDate = new Date(lastClaimAt)
  const claimedToday = isSameUtcDay(lastDate, now)

  if (claimedToday) {
    return {
      currentStreak,
      longestStreak,
      lastClaimAt,
      canClaimToday: false,
      nextReward: 0,
      nextStreakLength: currentStreak,
    }
  }

  // Will the next claim extend or reset?
  const extending = isNextUtcDay(lastDate, now)
  const nextStreakLength = extending ? currentStreak + 1 : 1
  return {
    currentStreak,
    longestStreak,
    lastClaimAt,
    canClaimToday: true,
    nextReward: rewardForStreakDay(nextStreakLength),
    nextStreakLength,
  }
}

// ---------------------------------------------------------------------------
// Claim
// ---------------------------------------------------------------------------

export async function claimStreak(userId: string): Promise<ClaimResult> {
  const db = getServiceClient()
  if (!db) {
    return { success: false, claimed: false, tfReward: 0, newStreakLength: 0, error: "Service client unavailable" }
  }

  // Read current state. We need it both for the decision (extend vs
  // reset) and for the idempotency check (already claimed today).
  const { data: existing, error: readErr } = await db
    .from("daily_streak")
    .select("current_streak, longest_streak, last_claim_at, total_claims")
    .eq("user_id", userId)
    .maybeSingle()

  if (readErr) {
    return { success: false, claimed: false, tfReward: 0, newStreakLength: 0, error: readErr.message }
  }

  const now = new Date()
  const lastClaimAt = existing?.last_claim_at as string | null | undefined

  if (lastClaimAt) {
    const lastDate = new Date(lastClaimAt)
    if (isSameUtcDay(lastDate, now)) {
      // Idempotent — already claimed today. Return current state
      // without crediting anything.
      return {
        success: true,
        claimed: false,
        tfReward: 0,
        newStreakLength: Number(existing?.current_streak ?? 0),
      }
    }
  }

  // Compute new streak position.
  const extending = lastClaimAt ? isNextUtcDay(new Date(lastClaimAt), now) : false
  const previousStreak = Number(existing?.current_streak ?? 0)
  const newStreakLength = extending ? previousStreak + 1 : 1
  const longestStreak = Math.max(Number(existing?.longest_streak ?? 0), newStreakLength)
  const totalClaims = Number(existing?.total_claims ?? 0) + 1
  const tfReward = rewardForStreakDay(newStreakLength)

  // Upsert the streak row. PK is user_id so this either inserts the
  // first row or updates the existing one in place.
  const { error: upsertErr } = await db.from("daily_streak").upsert(
    {
      user_id: userId,
      current_streak: newStreakLength,
      longest_streak: longestStreak,
      last_claim_at: now.toISOString(),
      total_claims: totalClaims,
      updated_at: now.toISOString(),
    },
    { onConflict: "user_id" },
  )

  if (upsertErr) {
    logger.warn("streak upsert failed", { error: upsertErr.message, userId })
    return { success: false, claimed: false, tfReward: 0, newStreakLength: 0, error: upsertErr.message }
  }

  // Credit the $TF reward. Reason tag carries the streak day so the
  // ledger is forensically clear.
  const credit = await creditTf(
    userId,
    tfReward,
    `daily_streak:d${newStreakLength}`,
    { streakDay: newStreakLength, totalClaims },
  )
  if (!credit.success) {
    logger.error("streak credited row but TF credit failed", {
      userId, newStreakLength, tfReward, error: credit.error,
    })
    return {
      success: false,
      claimed: true,
      tfReward,
      newStreakLength,
      error: credit.error,
    }
  }

  // Cross any streak milestone achievement (d3 / d7 / d14 / d30).
  // grantAchievement is idempotent so re-crossings on the same day
  // are no-ops.
  const milestone = await maybeGrantStreakMilestone(userId, newStreakLength)

  return {
    success: true,
    claimed: true,
    tfReward,
    newStreakLength,
    newBalance: credit.newBalance,
    achievement: milestone,
  }
}
