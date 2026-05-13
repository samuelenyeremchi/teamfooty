// $TF closed-loop currency — server-only helpers.
//
// $TF is TeamFooty's in-game currency, structurally modelled on MFL's
// $MFL:
//   - non-tradable
//   - non-withdrawable
//   - unlimited supply (operator mints as needed for rewards/grants)
//   - only spendable in the in-app Store (packs, Forge tickets,
//     tournament entries)
//
// Conversion peg: 777 $TF = $1 USD inside the Store only. The peg
// drives store-price displays — $TF NEVER converts back to fiat.
// Users realise cash value by listing pack-pulled cards on the
// secondary marketplace, where buyers pay USD/USDC; the operator's
// only fiat-shaped revenue is the 5% marketplace fee.
//
// This module is the ONLY path through which $TF moves. Every credit
// (earn) and debit (spend) writes a row to tf_transactions and
// updates users.tf_balance atomically via Supabase RPC. Clients
// never read/write directly — they hit API routes that import these
// helpers.
//
// Why all-server-side: $TF balance is operator-controlled. Letting
// it touch the client would invite tampering. The audit log
// (tf_transactions) is also the source of truth for any
// dispute/refund/rollback flow.

import "server-only"

import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Conversion peg: 777 $TF = $1 USD inside the Store only. Used to:
 *    (a) compute store-price displays from USD-denominated SKUs,
 *    (b) credit the rewards pool from 5% USD marketplace fees.
 *
 *  This is NOT a redemption rate. $TF cannot be exchanged back to
 *  fiat through the operator under any circumstance — the only cash
 *  exit is user-to-user marketplace trading. */
export const TF_PER_USD = 777

/** Daily-streak reward curve. Indexed by streak length (1-based).
 *  Day 1 = 100 $TF, ramps to 2,000 $TF at day 30+. Curve is intentionally
 *  generous early to build the daily-return habit, then flattens so
 *  long streaks don't pay out runaway amounts. */
export const STREAK_REWARDS: Record<number, number> = {
  1: 100, 2: 150, 3: 250, 4: 250, 5: 350, 6: 350, 7: 500,
  8: 500, 9: 500, 10: 600, 11: 600, 12: 600, 13: 750, 14: 750,
  15: 800, 16: 800, 17: 800, 18: 900, 19: 900, 20: 1000, 21: 1000,
  22: 1100, 23: 1100, 24: 1200, 25: 1200, 26: 1300, 27: 1300,
  28: 1400, 29: 1400, 30: 2000,
}
export const STREAK_MAX_DAY = 30
export const STREAK_REWARD_AT_CAP = 2000

/** Forge ticket pricing in $TF. Designed so buying a ticket costs
 *  roughly 1.5-2x the marketplace floor for a card of that tier —
 *  direct marketplace purchase is always cheaper than ticket+combine,
 *  but earned $TF makes the ticket path attractive for grinders. */
export const TICKET_PRICES: Record<TicketTier, number> = {
  wood: 1_554,        // ~$2 USD equivalent
  bronze: 11_655,     // ~$15 USD equivalent
  silver: 77_700,     // ~$100 USD equivalent
}

export type TicketTier = "wood" | "bronze" | "silver"

/** Map ticket tier → existing Forge weight system. Matches the
 *  RANK_WEIGHT table in /api/burn (squad-player=1, first-team=3,
 *  elite=8). Tickets slot in as virtual cards with these weights. */
export const TICKET_WEIGHT: Record<TicketTier, number> = {
  wood: 1,
  bronze: 3,
  silver: 8,
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TfTransaction {
  id: string
  userId: string
  amount: number               // signed
  reason: string
  metadata: Record<string, unknown>
  balanceAfter: number
  createdAt: string
}

export interface CreditResult {
  success: boolean
  newBalance?: number
  error?: string
}

export interface DebitResult {
  success: boolean
  newBalance?: number
  error?: string
  /** Set when the failure is insufficient balance — UI can show a
   *  "not enough $TF" message instead of a generic error. */
  insufficient?: boolean
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

export async function getTfBalance(userId: string): Promise<number> {
  const db = getServiceClient()
  if (!db) return 0

  const { data, error } = await db
    .from("users")
    .select("tf_balance")
    .eq("id", userId)
    .maybeSingle()

  if (error) {
    logger.warn("tf_balance read failed", { error: error.message, userId })
    return 0
  }
  return Number(data?.tf_balance ?? 0)
}

export async function getTfHistory(
  userId: string,
  limit = 50,
): Promise<TfTransaction[]> {
  const db = getServiceClient()
  if (!db) return []

  const { data, error } = await db
    .from("tf_transactions")
    .select("id, user_id, amount, reason, metadata, balance_after, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit)

  if (error) {
    logger.warn("tf_transactions read failed", { error: error.message, userId })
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

// ---------------------------------------------------------------------------
// Write — credit (earn) + debit (spend)
// ---------------------------------------------------------------------------
//
// Both write atomically: ledger row + balance update happen in a
// single transaction so the running aggregate (users.tf_balance) can
// never drift from the sum of the ledger entries. Implemented via
// Supabase RPC `tf_apply` (defined below — emit alongside the
// migration when ready to ship).
//
// Until the RPC lands, we use an optimistic select-then-update pattern
// inside a single statement via raw SQL. Acceptable for launch
// volumes; revisit if write contention becomes a real concern.

export async function creditTf(
  userId: string,
  amount: number,
  reason: string,
  metadata: Record<string, unknown> = {},
): Promise<CreditResult> {
  if (amount <= 0) {
    return { success: false, error: "Credit amount must be positive" }
  }
  return applyTfDelta(userId, amount, reason, metadata)
}

export async function debitTf(
  userId: string,
  amount: number,
  reason: string,
  metadata: Record<string, unknown> = {},
): Promise<DebitResult> {
  if (amount <= 0) {
    return { success: false, error: "Debit amount must be positive" }
  }
  const result = await applyTfDelta(userId, -amount, reason, metadata)
  if (!result.success && /insufficient/i.test(result.error ?? "")) {
    return { ...result, insufficient: true }
  }
  return result
}

async function applyTfDelta(
  userId: string,
  amount: number,                          // signed
  reason: string,
  metadata: Record<string, unknown>,
): Promise<{ success: boolean; newBalance?: number; error?: string }> {
  const db = getServiceClient()
  if (!db) {
    return { success: false, error: "Service client unavailable" }
  }

  // Atomic balance update + ledger insert via the tf_apply Postgres
  // function (migration 069). Single transaction inside Postgres so
  // concurrent credits/debits can't lose updates, and the ledger row
  // is always consistent with the balance.
  //
  // CHECK (tf_balance >= 0) inside the UPDATE raises on overdraw —
  // surface that as a structured error so the API layer can map to
  // insufficient-balance UX.
  const { data, error } = await db.rpc("tf_apply", {
    p_user_id: userId,
    p_amount: amount,
    p_reason: reason,
    p_metadata: metadata,
  })

  if (error) {
    // Error patterns from the RPC we care about:
    //   - "tf_balance" / "violates check constraint" → overdraw
    //   - "user_not_found" → missing user
    //   - anything else → log + return generic failure
    if (/tf_balance|violates check constraint|new row.*violates/i.test(error.message)) {
      return { success: false, error: "Insufficient $TF balance" }
    }
    if (/user_not_found/i.test(error.message)) {
      return { success: false, error: "User not found" }
    }
    logger.warn("tf_apply rpc failed", { error: error.message, userId, amount, reason })
    return { success: false, error: error.message }
  }

  const newBalance = Number(data ?? 0)
  return { success: true, newBalance }
}

// ---------------------------------------------------------------------------
// Display helpers — also imported by client code (no DB access here)
// ---------------------------------------------------------------------------

/** Format a $TF amount with thousands separators + suffix. Used in
 *  every UI surface that shows balances/rewards. Never prefixes with
 *  `$` (that's reserved for USD). */
export function formatTf(amount: number, opts: { compact?: boolean } = {}): string {
  const n = Math.max(0, Math.floor(amount))
  if (opts.compact && n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M $TF`
  if (opts.compact && n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K $TF`
  return `${n.toLocaleString("en-US")} $TF`
}

/** Convert $TF → display-only USD-equivalent string, e.g. "≈ $1.50".
 *  Used for store SKUs where we want to show users the underlying
 *  USD anchor without claiming redeemability. Always uses ≈ prefix
 *  so users understand it's a store-equivalence, not a redemption
 *  rate. */
export function tfToUsdDisplay(amount: number): string {
  const usd = amount / TF_PER_USD
  return `≈ $${usd.toFixed(2)}`
}
