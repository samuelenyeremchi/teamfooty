// Payout worker — drains queued mock-USDC settlements onto Base Sepolia.
//
// Reads prize_distributions rows where reward_type='usdc' AND
// status='queued', mints MockUSDC to each user's wallet, marks
// 'delivered' with the tx hash. Idempotent: re-running with the same
// queued rows is a no-op once delivered.
//
// During Season Zero we MINT MockUSDC rather than transfer from a
// pool wallet — test currency has no real value, supply doesn't
// matter, and minting always works regardless of admin balance state.
// Replace with transferMockUsdc from a designated pool wallet at
// S26/27 when payouts use real assets.
//
// Failure modes:
//   - No wallet on file: row stays queued, error logged. Admin can
//     supply walletByUserId via /api/admin/payout to fill in addresses
//     resolved from Privy after settlement.
//   - On-chain revert: row stays queued, error logged. Worker can be
//     re-invoked to retry.

import { mintMockUsdc } from "./chain"
import { isMockUsdcDeployed } from "./contracts"
import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"
import { notifySettlementDelivered } from "./notifications"
import { getCompMeta } from "./competitions-meta"

interface QueuedRow {
  id: string
  user_id: string
  competition_id: string | null
  phase: string
  rank: number
  amount_usdc: number | string | null
  wallet_address: string | null
}

// Total active entries per comp at delivery time. Cached per drain
// pass so we don't re-query for every row of the same comp. Used by
// the settlement push — "you placed #142 of 1,820".
async function getTotalEntries(
  db: ReturnType<typeof getServiceClient>,
  compId: string,
  cache: Map<string, number>,
): Promise<number> {
  if (!db) return 0
  if (cache.has(compId)) return cache.get(compId)!
  const { data: scoreRows } = await db
    .from("competition_scores")
    .select("user_id")
    .eq("competition_id", compId)
    .gt("points", 0)
  const total = new Set((scoreRows ?? []).map((r) => r.user_id as string)).size
  cache.set(compId, total)
  return total
}

export interface PayoutWorkerResult {
  considered: number          // queued rows examined
  delivered: number           // successful on-chain mints
  skipped: number             // rows with no wallet, no amount, etc.
  failed: number              // on-chain or DB write failures
  errors: string[]
  // Per-comp pool deltas — updated on the pool's pending/paid columns.
  poolUpdates: Record<string, { delivered: number; deliveredUsdc: number }>
}

interface ProcessOpts {
  batchSize?: number
  /** Optional override for tests / admin-supplied wallet resolution.
   *  Falls back to prize_distributions.wallet_address when absent. */
  walletByUserId?: Map<string, string>
}

/** Drain the queued usdc payouts. Returns a per-row summary. */
export async function processPayoutQueue(opts: ProcessOpts = {}): Promise<PayoutWorkerResult> {
  const result: PayoutWorkerResult = {
    considered: 0,
    delivered: 0,
    skipped: 0,
    failed: 0,
    errors: [],
    poolUpdates: {},
  }

  const db = getServiceClient()
  if (!db) {
    result.errors.push("DB not configured")
    return result
  }

  if (!isMockUsdcDeployed()) {
    result.errors.push("MockUSDC contract not deployed — payouts disabled")
    return result
  }

  const batchSize = opts.batchSize ?? 50
  const walletOverride = opts.walletByUserId

  const { data: queuedRows, error: queueErr } = await db
    .from("prize_distributions")
    .select("id, user_id, competition_id, phase, rank, amount_usdc, wallet_address")
    .eq("reward_type", "usdc")
    .eq("status", "queued")
    .order("rank", { ascending: true })
    .limit(batchSize)

  if (queueErr) {
    result.errors.push(`queue read: ${queueErr.message}`)
    return result
  }

  const rows = (queuedRows ?? []) as QueuedRow[]
  result.considered = rows.length

  // Cache for getTotalEntries — many rows of the same comp share
  // the same denominator. Saves one DB query per row.
  const totalEntriesCache = new Map<string, number>()

  // Resolve missing wallets in one query (avoids N user lookups when
  // wallet_address wasn't captured at settlement time).
  const userIdsNeedingWallet = rows
    .filter((r) => !r.wallet_address && !walletOverride?.has(r.user_id))
    .map((r) => r.user_id)

  let resolvedWallets = new Map<string, string>()
  if (userIdsNeedingWallet.length > 0) {
    const { data: userRows } = await db
      .from("users")
      .select("id, wallet_address")
      .in("id", userIdsNeedingWallet)
    resolvedWallets = new Map(
      ((userRows ?? []) as { id: string; wallet_address: string | null }[])
        .filter((u) => u.wallet_address)
        .map((u) => [u.id, u.wallet_address as string]),
    )
  }

  for (const row of rows) {
    const amount = Number(row.amount_usdc) || 0
    if (amount <= 0) {
      result.skipped++
      continue
    }

    const wallet = walletOverride?.get(row.user_id)
      ?? row.wallet_address
      ?? resolvedWallets.get(row.user_id)
      ?? null

    if (!wallet) {
      result.skipped++
      result.errors.push(`row ${row.id}: no wallet on file for user ${row.user_id}`)
      continue
    }

    // Execute the mint.
    const mintResult = await mintMockUsdc(wallet, amount)
    if (!mintResult.success) {
      result.failed++
      result.errors.push(`row ${row.id}: ${mintResult.error || "mint failed"}`)
      continue
    }

    // Mark delivered.
    const { error: updateErr } = await db
      .from("prize_distributions")
      .update({
        status: "delivered",
        delivered_at: new Date().toISOString(),
        wallet_address: wallet,
        tx_hash: mintResult.txHash,
      })
      .eq("id", row.id)

    if (updateErr) {
      // The MINT happened but DB update failed — re-running this row
      // would double-mint. Surface loudly so admin can manually fix.
      result.errors.push(
        `row ${row.id}: MINT SUCCEEDED (${mintResult.txHash}) but DB update failed: ${updateErr.message}`,
      )
      result.failed++
      continue
    }

    result.delivered++
    if (row.competition_id) {
      const acc = result.poolUpdates[row.competition_id] ?? { delivered: 0, deliveredUsdc: 0 }
      acc.delivered++
      acc.deliveredUsdc += amount
      result.poolUpdates[row.competition_id] = acc

      // Fire push notification — fan-out via notifyUser (which writes
      // a notifications row + dispatches Web Push). Best-effort: a
      // notification failure shouldn't fail the payout.
      const compMeta = getCompMeta(row.competition_id)
      const compName = compMeta?.name ?? row.competition_id
      const stage = (row.phase === "group" || row.phase === "final") ? row.phase : "final"
      const totalEntries = await getTotalEntries(db, row.competition_id, totalEntriesCache)
      try {
        await notifySettlementDelivered({
          userId: row.user_id,
          compId: row.competition_id,
          compName,
          stage,
          rank: row.rank,
          totalEntries,
          amountUsdc: amount,
          txHash: mintResult.txHash || "",
        })
      } catch (err) {
        result.errors.push(
          `row ${row.id}: notify failed (payout still delivered): ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }
  }

  // Update each affected pool's pending_payout balance. Decrement by
  // amount delivered — settlement set pending_payout to the full
  // payout total, this drains it as deliveries land.
  for (const [compId, agg] of Object.entries(result.poolUpdates)) {
    if (agg.deliveredUsdc <= 0) continue
    const { data: pool } = await db
      .from("competition_prize_pools")
      .select("pending_payout_usdc")
      .eq("competition_id", compId)
      .maybeSingle()

    if (!pool) continue
    const currentPending = Number((pool as { pending_payout_usdc: number | string }).pending_payout_usdc) || 0
    const nextPending = Math.max(0, currentPending - agg.deliveredUsdc)
    const { error: poolErr } = await db
      .from("competition_prize_pools")
      .update({ pending_payout_usdc: nextPending })
      .eq("competition_id", compId)
    if (poolErr) {
      result.errors.push(`pool ${compId} pending update: ${poolErr.message}`)
    }
  }

  logger.info("payout-worker: drain complete", {
    considered: result.considered,
    delivered: result.delivered,
    skipped: result.skipped,
    failed: result.failed,
  })

  return result
}
