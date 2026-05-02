// Payout worker — drains queued mock-USDC settlements via on-chain
// merkle claims against TeamFootyRewardsPool.
//
// Reads prize_distributions rows where reward_type='usdc' AND
// status='queued', calls pool.claim(claimant, ...) on each one (the
// contract's claim is permissionless in claimant — anyone can drop
// money to entitled users), marks 'delivered' with the tx hash.
// Idempotent: the contract's diff-claim semantics make re-running
// against the same cumulative a no-op.
//
// This replaces the pre-pivot path that minted MockUSDC out of thin
// air directly to user wallets. The new flow goes through real
// merkle-root claims so WC mirrors what the production cash flow will
// look like at S26/27 — same contract, same code path, same audit
// trail. The only difference is who's paying gas: during S0 the
// admin wallet pays for the auto-drop, post-S0 users may opt to
// self-claim if they prefer.
//
// Failure modes:
//   - No wallet on file: row stays queued, error logged. Admin can
//     supply walletByUserId via /api/admin/payout to fill in addresses
//     resolved from Privy after settlement.
//   - Missing proof / cumulative / cycle key: row is skipped — the
//     settle-cycle job didn't write the merkle data yet. Re-runs of
//     the worker pick it up once settlement completes.
//   - On-chain revert (invalid proof, root not set, etc.): row stays
//     queued, claim_attempts++, error captured in last_claim_error.

import { claimRewardsOnBehalf, simulateClaim } from "./chain"
import { isRewardsPoolDeployed } from "./contracts"
import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"
import { notifySettlementDelivered } from "./notifications"
import { getCompMeta } from "./competitions-meta"

// Cap consecutive failed claim attempts before flipping the row to
// `failed_permanent`. Stale-proof / sweep-after / wrong-wallet rows
// would otherwise burn admin gas on every drain pass forever. After
// the cap, admin must intervene (regenerate proofs, manual claim, or
// requeue with status='queued').
const MAX_CLAIM_ATTEMPTS = 5

interface QueuedRow {
  id: string
  user_id: string
  competition_id: string | null
  phase: string
  rank: number
  amount_usdc: number | string | null
  cumulative_usdc: number | string | null
  cycle_id_bytes32: string | null
  comp_id_bytes32: string | null
  merkle_proof: string[] | null
  wallet_address: string | null
  claim_attempts: number | null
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
  delivered: number           // successful on-chain claims
  skipped: number             // rows missing wallet / proof / cumulative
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

  if (!isRewardsPoolDeployed()) {
    result.errors.push("RewardsPool contract not deployed — payouts disabled")
    return result
  }

  const batchSize = opts.batchSize ?? 50
  const walletOverride = opts.walletByUserId

  const { data: queuedRows, error: queueErr } = await db
    .from("prize_distributions")
    .select(
      "id, user_id, competition_id, phase, rank, amount_usdc, cumulative_usdc, cycle_id_bytes32, comp_id_bytes32, merkle_proof, wallet_address, claim_attempts",
    )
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
    const cumulative = Number(row.cumulative_usdc) || 0
    if (amount <= 0 || cumulative <= 0) {
      result.skipped++
      continue
    }
    if (!row.cycle_id_bytes32 || !row.comp_id_bytes32 || !row.merkle_proof) {
      // Settle-cycle job hasn't written merkle data for this row yet.
      // Skip silently — next worker pass will pick it up.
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

    // Permissionless claim — tokens go to `wallet`, gas paid by the
    // admin EOA. Cumulative semantics in the contract handle the
    // diff against any prior partial claim under the same root.
    const proof = row.merkle_proof.map((p) => (p.startsWith("0x") ? p : `0x${p}`)) as `0x${string}`[]

    // Simulate first via eth_call — short-circuits stale-proof,
    // already-swept, and front-run-self-claim cases without burning
    // admin gas on a guaranteed revert. Front-runners can grief by
    // self-claiming entitled users between batches; sim catches that
    // before broadcast and saves the gas.
    const sim = await simulateClaim(
      wallet,
      row.cycle_id_bytes32 as `0x${string}`,
      row.comp_id_bytes32 as `0x${string}`,
      cumulative,
      proof,
    )
    if (!sim.ok) {
      const reason = sim.reason || "simulate reverted"
      // "Nothing new to claim" specifically means someone already
      // claimed for this user (front-run or external claimer). Mark
      // the row delivered without burning gas — they got their money.
      if (reason.includes("Nothing new to claim")) {
        const { error: markErr } = await db
          .from("prize_distributions")
          .update({
            status: "delivered",
            delivered_at: new Date().toISOString(),
            wallet_address: wallet,
            last_claim_error: "claimed externally before worker reached row",
          })
          .eq("id", row.id)
        if (markErr) {
          result.errors.push(`row ${row.id}: external-claim mark failed: ${markErr.message}`)
        }
        // Don't count toward result.delivered (we didn't pay gas);
        // skip notification (whoever claimed it didn't go through us).
        result.skipped++
        continue
      }
      // Any other revert path: bump attempts; if we're at the cap,
      // flip to failed_permanent so the worker stops retrying. Admin
      // refresh / requeue restores it.
      const attempts = (row.claim_attempts ?? 0) + 1
      const status = attempts >= MAX_CLAIM_ATTEMPTS ? "failed_permanent" : "queued"
      result.failed++
      result.errors.push(`row ${row.id}: simulate failed (${reason}); attempts=${attempts}`)
      const { error: bumpErr } = await db.rpc("bump_claim_attempts", {
        p_id: row.id,
        p_last_error: reason,
      })
      if (bumpErr) {
        result.errors.push(`row ${row.id}: claim_attempts bump failed: ${bumpErr.message}`)
      }
      if (status === "failed_permanent") {
        const { error: flipErr } = await db
          .from("prize_distributions")
          .update({ status: "failed_permanent" })
          .eq("id", row.id)
        if (flipErr) {
          result.errors.push(`row ${row.id}: failed_permanent flip failed: ${flipErr.message}`)
        } else {
          logger.warn("payout-worker: row marked failed_permanent", { id: row.id, attempts, reason })
        }
      }
      continue
    }

    const claimResult = await claimRewardsOnBehalf(
      wallet,
      row.cycle_id_bytes32 as `0x${string}`,
      row.comp_id_bytes32 as `0x${string}`,
      cumulative,
      proof,
    )

    if (!claimResult.success) {
      // Sim passed but broadcast still failed — usually RPC flake or
      // tx replacement. Bump but don't auto-promote to failed_permanent
      // unless we hit the cap, since the next batch may succeed.
      result.failed++
      const errMsg = claimResult.error || "claim failed"
      result.errors.push(`row ${row.id}: ${errMsg}`)
      const attempts = (row.claim_attempts ?? 0) + 1
      const { error: bumpErr } = await db.rpc("bump_claim_attempts", {
        p_id: row.id,
        p_last_error: errMsg,
      })
      if (bumpErr) {
        result.errors.push(`row ${row.id}: claim_attempts bump failed: ${bumpErr.message}`)
      }
      if (attempts >= MAX_CLAIM_ATTEMPTS) {
        const { error: flipErr } = await db
          .from("prize_distributions")
          .update({ status: "failed_permanent" })
          .eq("id", row.id)
        if (flipErr) {
          result.errors.push(`row ${row.id}: failed_permanent flip failed: ${flipErr.message}`)
        } else {
          logger.warn("payout-worker: row marked failed_permanent post-broadcast", { id: row.id, attempts })
        }
      }
      continue
    }

    // Mark delivered. The contract emits Claimed(claimant, cycleId,
    // compId, amount, cumulative); our DB row mirrors that.
    const { error: updateErr } = await db
      .from("prize_distributions")
      .update({
        status: "delivered",
        delivered_at: new Date().toISOString(),
        wallet_address: wallet,
        tx_hash: claimResult.txHash,
        last_claim_error: null,
      })
      .eq("id", row.id)

    if (updateErr) {
      // The claim happened on-chain but DB update failed. The contract
      // will reject a re-claim of the same cumulative (nothing new to
      // claim). Surface loudly for admin to mark delivered manually.
      result.errors.push(
        `row ${row.id}: CLAIM SUCCEEDED (${claimResult.txHash}) but DB update failed: ${updateErr.message}`,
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
          txHash: claimResult.txHash || "",
        })
      } catch (err) {
        result.errors.push(
          `row ${row.id}: notify failed (claim still delivered): ${err instanceof Error ? err.message : String(err)}`,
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
