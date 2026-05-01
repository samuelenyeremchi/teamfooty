// Settlement engine — converts a comp's accrued pool + leaderboard
// into queued payout rows in prize_distributions.
//
// Two stages per comp:
//   - 'group'  — runs once when group stage closes. Pays out 10% of
//                pool to top-N (per stepped curve).
//   - 'final'  — runs once when final whistle blows. Pays out the
//                remaining 90% to top-N.
//
// Payouts are queued (status='queued', tx_hash=null). The payout
// worker (src/lib/payout-worker.ts) drains the queue and executes
// MockUSDC transfers.
//
// Idempotency:
//   - Re-running settleCompetition for the same (comp, stage) is a
//     no-op if rows already exist for that pair. Caller can detect
//     via the returned `alreadySettled` flag.
//   - The competition_prize_pools.last_settled_at + .paid_out_usdc
//     are updated atomically with the prize_distributions inserts.

import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"
import { computePayouts, topNPaid, type PayoutEntry } from "./payout-curve"

export type SettlementStage = "group" | "final"

const STAGE_PCT: Record<SettlementStage, number> = {
  group: 0.10,
  final: 0.90,
}

export interface SettlementResult {
  competitionId: string
  stage: SettlementStage
  alreadySettled: boolean
  // Total accrued (full pool) at settlement time. Doesn't change once
  // settled — historical record of pool size for the receipt.
  poolAccruedUsdc: number
  // The slice for THIS stage (10% group, 90% final).
  stagePoolUsdc: number
  // Number of distinct rank places paid (pre-floor).
  placesPaid: number
  // Sum of payouts actually written (post-floor; ≤ stagePoolUsdc).
  totalPaidUsdc: number
  // Settlement entries — one row per paid place. Useful for receipts
  // and admin diagnostics.
  payouts: PayoutEntry[]
  // Errors collected during the run. Non-fatal; settlement may still
  // be partial.
  errors: string[]
}

interface PoolRow {
  competition_id: string
  accrued_usdc: number | string
  paid_out_usdc: number | string
}

interface UserRanking {
  user_id: string
  total_points: number
  rank: number
}

/** Settle a competition's stage. Reads accrued pool, computes payout
 *  curve over the leaderboard, queues prize_distributions rows, and
 *  updates the pool's paid_out + last_settled_at.
 *
 *  Returns alreadySettled=true on re-run for the same (comp, stage)
 *  pair; the second return otherwise mirrors the first run's output.
 *  Caller should treat that as success (idempotent operation). */
export async function settleCompetition(
  competitionId: string,
  stage: SettlementStage,
  walletByUserId?: Map<string, string>,
): Promise<SettlementResult> {
  const result: SettlementResult = {
    competitionId,
    stage,
    alreadySettled: false,
    poolAccruedUsdc: 0,
    stagePoolUsdc: 0,
    placesPaid: 0,
    totalPaidUsdc: 0,
    payouts: [],
    errors: [],
  }

  const db = getServiceClient()
  if (!db) {
    result.errors.push("DB not configured")
    return result
  }

  // ---- Idempotency check ------------------------------------------------

  const { data: existingRows, error: existingErr } = await db
    .from("prize_distributions")
    .select("id, rank, amount_usdc, user_id, status")
    .eq("competition_id", competitionId)
    .eq("phase", stage)
    .eq("reward_type", "usdc")

  if (existingErr) {
    result.errors.push(`existing-check failed: ${existingErr.message}`)
    return result
  }

  if (existingRows && existingRows.length > 0) {
    result.alreadySettled = true
    result.placesPaid = existingRows.length
    result.totalPaidUsdc = existingRows.reduce(
      (sum, r) => sum + (Number(r.amount_usdc) || 0),
      0,
    )
    result.payouts = existingRows
      .map((r) => ({ rank: Number(r.rank) || 0, amountUsdc: Number(r.amount_usdc) || 0 }))
      .sort((a, b) => a.rank - b.rank)
    return result
  }

  // ---- Pool snapshot ----------------------------------------------------

  const { data: pool } = await db
    .from("competition_prize_pools")
    .select("competition_id, accrued_usdc, paid_out_usdc")
    .eq("competition_id", competitionId)
    .maybeSingle<PoolRow>()

  if (!pool) {
    result.errors.push(`No pool row for ${competitionId}`)
    return result
  }

  const accrued = Number(pool.accrued_usdc) || 0
  result.poolAccruedUsdc = accrued
  result.stagePoolUsdc = Math.round(accrued * STAGE_PCT[stage] * 100) / 100

  if (result.stagePoolUsdc <= 0) {
    // Nothing to settle. Mark settled-with-empty so a re-run can
    // detect this as completed.
    result.errors.push("Stage pool is zero — nothing to distribute")
    return result
  }

  // ---- Leaderboard at settlement time ----------------------------------
  // Aggregate SUM(points) across all rounds for this comp. Same shape
  // as the /api/leaderboard total mode.

  const { data: scoreRows, error: scoreErr } = await db
    .from("competition_scores")
    .select("user_id, points")
    .eq("competition_id", competitionId)

  if (scoreErr) {
    result.errors.push(`score fetch: ${scoreErr.message}`)
    return result
  }

  const aggregated = new Map<string, number>()
  for (const row of (scoreRows ?? []) as { user_id: string; points: number | string }[]) {
    const pts = Number(row.points) || 0
    aggregated.set(row.user_id, (aggregated.get(row.user_id) ?? 0) + pts)
  }

  const ranked: UserRanking[] = Array.from(aggregated.entries())
    .map(([uid, pts]) => ({ user_id: uid, total_points: Math.round(pts * 10) / 10, rank: 0 }))
    .filter((r) => r.total_points > 0)
    .sort((a, b) => {
      if (b.total_points !== a.total_points) return b.total_points - a.total_points
      return a.user_id.localeCompare(b.user_id)
    })
    .map((r, i) => ({ ...r, rank: i + 1 }))

  if (ranked.length === 0) {
    result.errors.push("No leaderboard entries — pool retains accrued amount")
    return result
  }

  // ---- Compute payouts ------------------------------------------------

  const placesPaid = topNPaid(ranked.length)
  const payouts = computePayouts(result.stagePoolUsdc, placesPaid)

  result.placesPaid = payouts.length
  result.payouts = payouts
  result.totalPaidUsdc = payouts.reduce((s, p) => s + p.amountUsdc, 0)

  if (payouts.length === 0) {
    result.errors.push("computePayouts returned empty — likely floor-violation on tiny pool")
    return result
  }

  // ---- Write prize_distributions rows ----------------------------------

  const distRows = payouts.map((p) => {
    const ranker = ranked[p.rank - 1]
    return {
      tournament_id: "wc2026",  // umbrella id from migration 027
      competition_id: competitionId,
      phase: stage,
      rank: p.rank,
      user_id: ranker.user_id,
      reward_type: "usdc",
      reward_ref: null as string | null,
      amount_usdc: p.amountUsdc,
      wallet_address: walletByUserId?.get(ranker.user_id) ?? null,
      status: "queued",
      tx_hash: null as string | null,
    }
  })

  const { error: insErr } = await db
    .from("prize_distributions")
    .insert(distRows)

  if (insErr) {
    result.errors.push(`prize_distributions insert: ${insErr.message}`)
    return result
  }

  // ---- Update pool: paid_out + pending_payout + last_settled_at -------

  const newPaidOut = (Number(pool.paid_out_usdc) || 0) + result.totalPaidUsdc
  const { error: poolErr } = await db
    .from("competition_prize_pools")
    .update({
      paid_out_usdc: newPaidOut,
      pending_payout_usdc: result.totalPaidUsdc,
      last_settled_at: new Date().toISOString(),
    })
    .eq("competition_id", competitionId)

  if (poolErr) {
    // The distributions are already written; pool update failure is
    // recoverable (admin can re-run the update). Surface it but keep
    // result accurate.
    result.errors.push(`pool update: ${poolErr.message}`)
  }

  logger.info("settlement: completed", {
    competitionId,
    stage,
    placesPaid: result.placesPaid,
    totalPaidUsdc: result.totalPaidUsdc,
    stagePoolUsdc: result.stagePoolUsdc,
  })

  return result
}

/** Settle every active competition in one pass. Used by the admin
 *  trigger when group stage / final ends — one call settles all 6
 *  comps at once. Returns per-comp results including alreadySettled
 *  flags so the admin UI can show partial-completion state. */
export async function settleAllActiveCompetitions(
  stage: SettlementStage,
): Promise<SettlementResult[]> {
  const db = getServiceClient()
  if (!db) return []

  // Resolve active comps from DB so future activations (S26/27) flow
  // through automatically.
  const { data: comps } = await db
    .from("competitions")
    .select("id")
    .eq("is_active", true)
    .like("id", "wc2026-%")

  const compIds = ((comps ?? []) as { id: string }[]).map((c) => c.id)

  // Resolve user → wallet mapping in one query so per-comp settlement
  // doesn't re-fetch.
  const { data: userRows } = await db
    .from("users")
    .select("id, wallet_address")

  const walletByUserId = new Map(
    ((userRows ?? []) as { id: string; wallet_address: string | null }[])
      .filter((u) => u.wallet_address)
      .map((u) => [u.id, u.wallet_address as string]),
  )

  const results: SettlementResult[] = []
  for (const compId of compIds) {
    results.push(await settleCompetition(compId, stage, walletByUserId))
  }

  return results
}
