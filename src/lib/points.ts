// Points ledger — server-only.
//
// Points are a loyalty/airdrop ledger: they accrue and never leave.
// There is no debit path, no store, no conversion and no cash-out.
// See `points-display.ts` for what they are and why they are kept
// strictly separate from competition scores.
//
// This module is the ONLY path through which points move. Every award
// writes a row to points_transactions and updates users.points_balance
// atomically via the points_award Postgres RPC (migration 071).
// Clients never read or write directly — they hit API routes that
// import these helpers.
//
// Why server-only: the balance is operator-controlled and will likely
// govern a future airdrop. Letting it touch the client would invite
// tampering, and points_transactions is the audit trail for any
// dispute or recomputation.
//
// Replaces `tf-currency.ts`. The shape is deliberately narrower: $TF
// had credit *and* debit because it was spendable; points only ever
// go up, so there is no overdraw case to handle and no
// insufficient-balance error to surface.

import "server-only"

import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"

export {
  STREAK_REWARDS,
  STREAK_MAX_DAY,
  STREAK_REWARD_AT_CAP,
  formatPoints,
  formatPointsWithUnit,
} from "./points-display"

export interface PointsTransaction {
  id: string
  userId: string
  /** Always positive — points are award-only. */
  amount: number
  reason: string
  metadata: Record<string, unknown>
  balanceAfter: number
  createdAt: string
}

export interface AwardResult {
  success: boolean
  newBalance?: number
  error?: string
}

// ── Read ──

export async function getPointsBalance(userId: string): Promise<number> {
  const db = getServiceClient()
  if (!db) return 0

  const { data, error } = await db
    .from("users")
    .select("points_balance")
    .eq("id", userId)
    .maybeSingle()

  if (error) {
    logger.warn("points_balance read failed", { error: error.message, userId })
    return 0
  }
  return Number(data?.points_balance ?? 0)
}

export async function getPointsHistory(
  userId: string,
  limit = 50,
): Promise<PointsTransaction[]> {
  const db = getServiceClient()
  if (!db) return []

  const { data, error } = await db
    .from("points_transactions")
    .select("id, user_id, amount, reason, metadata, balance_after, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit)

  if (error) {
    logger.warn("points_transactions read failed", { error: error.message, userId })
    return []
  }
  return (data ?? []).map((r) => ({
    id: r.id as string,
    userId: r.user_id as string,
    amount: Number(r.amount),
    reason: r.reason as string,
    metadata: (r.metadata as Record<string, unknown>) ?? {},
    balanceAfter: Number(r.balance_after),
    createdAt: r.created_at as string,
  }))
}

// ── Write ──
//
// Awards go through the points_award RPC (migration 071): ledger row
// and balance update land in one Postgres transaction, so the running
// aggregate can never drift from the sum of the ledger, and concurrent
// awards can't lose updates.

export async function awardPoints(
  userId: string,
  amount: number,
  reason: string,
  metadata: Record<string, unknown> = {},
): Promise<AwardResult> {
  if (amount <= 0) {
    return { success: false, error: "Award amount must be positive" }
  }

  const db = getServiceClient()
  if (!db) {
    return { success: false, error: "Service client unavailable" }
  }

  const { data, error } = await db.rpc("points_award", {
    p_user_id: userId,
    p_amount: amount,
    p_reason: reason,
    p_metadata: metadata,
  })

  if (error) {
    if (/user_not_found/i.test(error.message)) {
      return { success: false, error: "User not found" }
    }
    logger.warn("points_award rpc failed", { error: error.message, userId, amount, reason })
    return { success: false, error: error.message }
  }

  return { success: true, newBalance: Number(data ?? 0) }
}
