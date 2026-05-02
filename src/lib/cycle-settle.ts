// Cycle settlement — single end-of-final settlement for the WC2026
// rewards pool. Replaces the per-stage (group + final) flow now that
// the leaderboards apply a 40/60 group/knockout weight.
//
// Flow:
//   1. Snapshot: read TeamFootyRewardsPool.balance() — that's what
//      gets distributed.
//   2. Per active comp:
//        a. Compute its allocation = snapshot × shareBps / 10_000
//        b. Aggregate competition_scores by user, weighted 40/60 across
//           group / knockout rounds, → ranked list
//        c. computePayouts(allocation, topNPaid(rankedCount))
//        d. Build merkle tree over (wallet, cumulative_units) leaves
//   3. On-chain: pool.settleCycle(cycleId, compIds[], sharesBps[],
//                                  roots[], platformShareBps,
//                                  platformWallet)
//   4. DB: write one prize_distributions row per entitled user with
//      cumulative_usdc + merkle_proof + cycle/comp bytes32 keys.
//      The payout worker drains those rows by calling pool.claim()
//      on behalf of each user.
//
// Idempotency:
//   - The on-chain settleCycle reverts if the same (cycleId, compId)
//     is already settled. We check off-chain first and return
//     `alreadySettled` if every comp is already on-chain.
//   - prize_distributions inserts are gated by the same check.

import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"
import { computePayouts, topNPaid } from "./payout-curve"
import {
  ACTIVE_COMPETITIONS,
  type CompMeta,
} from "./competitions-meta"
import {
  SCORING_WEIGHT_GROUP,
  SCORING_WEIGHT_KNOCKOUT,
  WC2026_CYCLE_KEY,
  WC2026_VICENTES_BPS,
  WC2026_STAT_COMP_BPS,
  WC2026_PLATFORM_OVERFLOW_BPS,
} from "./utils"
import {
  buildMerkleTree,
  bytes32Key,
  leafFor,
  type Hex,
} from "./merkle"
import { settleRewardsCycle, readRewardsPoolBalance, readCompAlloc } from "./chain"

interface CompPlan {
  comp: CompMeta
  compIdBytes32: Hex
  shareBps: number
  allocationUsdc: number          // snapshot × shareBps / 10_000
  rankedUsers: Array<{ userId: string; wallet: string; weighted: number; rank: number }>
  payouts: Array<{ rank: number; userId: string; wallet: string; amountUsdc: number }>
  merkleRoot: Hex
  proofs: Hex[][]                 // proof per payout, same order
  cumulativeUnits: bigint[]       // 6-decimal token units, same order
}

export interface CycleSettleResult {
  cycleKey: string
  cycleIdBytes32: Hex
  alreadySettled: boolean
  poolSnapshotUsdc: number
  platformOverflowUsdc: number
  comps: Array<{
    competitionId: string
    shareBps: number
    allocationUsdc: number
    rankedUsers: number
    payouts: number
    totalPaidUsdc: number
    merkleRoot: Hex
  }>
  txHash?: string
  errors: string[]
}

/** Resolve the share-bps for a comp under the WC2026 cycle. Returns
 *  null for comps not active in this cycle (shouldn't happen given
 *  the ACTIVE_COMPETITIONS filter, but defensive). */
function compShareBps(compId: string): number | null {
  if (compId === "wc2026-vicentes") return WC2026_VICENTES_BPS
  // Each of the 5 active stat comps gets WC2026_STAT_COMP_BPS.
  if ([
    "wc2026-cristianos",
    "wc2026-lionels",
    "wc2026-lukas",
    "wc2026-ngolos",
    "wc2026-thibauts",
  ].includes(compId)) return WC2026_STAT_COMP_BPS
  return null
}

/** Aggregate per-user weighted score for one comp. Reads
 *  competition_scores joined to competition_rounds.stage so we can
 *  apply 40/60. Returns ranked list sorted desc by weighted score. */
async function rankedUsersForComp(
  db: ReturnType<typeof getServiceClient>,
  competitionId: string,
  walletByUserId: Map<string, string>,
): Promise<Array<{ userId: string; wallet: string; weighted: number; rank: number }>> {
  if (!db) return []

  const { data: scoreRows, error } = await db
    .from("competition_scores")
    .select("user_id, points, round_id, competition_rounds!inner(stage)")
    .eq("competition_id", competitionId)

  if (error) {
    logger.error("cycle-settle: scores read failed", { competitionId, error: error.message })
    return []
  }

  // Aggregate per user, splitting by round stage.
  type Row = { user_id: string; points: number | string; competition_rounds: { stage: string } | { stage: string }[] }
  const byUser = new Map<string, { group: number; knockout: number }>()
  for (const r of (scoreRows ?? []) as Row[]) {
    const cr = Array.isArray(r.competition_rounds) ? r.competition_rounds[0] : r.competition_rounds
    const stage = cr?.stage
    if (stage !== "group" && stage !== "knockout") continue
    const pts = Number(r.points) || 0
    const acc = byUser.get(r.user_id) ?? { group: 0, knockout: 0 }
    if (stage === "group") acc.group += pts
    else acc.knockout += pts
    byUser.set(r.user_id, acc)
  }

  const ranked = Array.from(byUser.entries())
    .map(([userId, { group, knockout }]) => {
      const weighted = Math.round((group * SCORING_WEIGHT_GROUP + knockout * SCORING_WEIGHT_KNOCKOUT) * 10) / 10
      return { userId, weighted, wallet: walletByUserId.get(userId) ?? "" }
    })
    .filter((r) => r.weighted > 0 && r.wallet)
    .sort((a, b) => {
      if (b.weighted !== a.weighted) return b.weighted - a.weighted
      return a.userId.localeCompare(b.userId)
    })
    .map((r, i) => ({ ...r, rank: i + 1 }))

  return ranked
}

/** Convert a USDC dollar amount to 6-decimal token units. */
function toUnits(usdc: number): bigint {
  return BigInt(Math.round(usdc * 1_000_000))
}

/** Build the per-comp plan: payouts, merkle tree, proofs. */
function buildCompPlan(
  comp: CompMeta,
  cycleIdBytes32: Hex,
  shareBps: number,
  allocationUsdc: number,
  rankedUsers: Array<{ userId: string; wallet: string; weighted: number; rank: number }>,
): CompPlan {
  const compIdBytes32 = bytes32Key(comp.id)
  const placesPaid = topNPaid(rankedUsers.length)
  const rawPayouts = computePayouts(allocationUsdc, placesPaid)

  const payouts = rawPayouts.map((p) => {
    const u = rankedUsers[p.rank - 1]
    return {
      rank: p.rank,
      userId: u.userId,
      wallet: u.wallet,
      amountUsdc: p.amountUsdc,
    }
  })

  // Build leaves: (wallet, cumulative_units). For a single cycle the
  // cumulative equals the payout (no prior partial claims under this
  // root). For amended roots later, cumulative would compound.
  const cumulativeUnits = payouts.map((p) => toUnits(p.amountUsdc))
  const leaves = payouts.map((p, i) => leafFor(p.wallet as Hex, cumulativeUnits[i]))
  const tree = buildMerkleTree(leaves)
  const proofs = payouts.map((_, i) => tree.proofAt(i))

  return {
    comp,
    compIdBytes32,
    shareBps,
    allocationUsdc,
    rankedUsers,
    payouts,
    merkleRoot: tree.root,
    proofs,
    cumulativeUnits,
  }
}

/** Run the WC2026 cycle settlement. Idempotent — if every active
 *  comp already has an on-chain alloc, returns alreadySettled=true
 *  without re-publishing. Caller (admin endpoint) is responsible for
 *  authentication / rate-limiting. */
export async function settleWc2026Cycle(opts: {
  /** Recipient of the platform-overflow slice (Juninho's + Sergio's
   *  absorbed share during WC). Required. */
  platformWallet: string
}): Promise<CycleSettleResult> {
  const cycleKey = WC2026_CYCLE_KEY
  const cycleIdBytes32 = bytes32Key(cycleKey)
  const result: CycleSettleResult = {
    cycleKey,
    cycleIdBytes32,
    alreadySettled: false,
    poolSnapshotUsdc: 0,
    platformOverflowUsdc: 0,
    comps: [],
    errors: [],
  }

  if (!opts.platformWallet?.startsWith("0x")) {
    result.errors.push("platformWallet required (0x-prefixed address)")
    return result
  }

  const db = getServiceClient()
  if (!db) {
    result.errors.push("DB not configured")
    return result
  }

  // ---- Wallet map: every user with a stored wallet ----
  const { data: userRows } = await db
    .from("users")
    .select("id, wallet_address")
  const walletByUserId = new Map(
    ((userRows ?? []) as { id: string; wallet_address: string | null }[])
      .filter((u) => u.wallet_address)
      .map((u) => [u.id, u.wallet_address as string]),
  )

  // ---- Snapshot pool balance ----
  const snapshotUsdc = await readRewardsPoolBalance()
  result.poolSnapshotUsdc = snapshotUsdc
  if (snapshotUsdc <= 0) {
    result.errors.push("Pool balance is zero — nothing to settle")
    return result
  }

  // ---- Build per-comp plans ----
  const plans: CompPlan[] = []
  const compIds: Hex[] = []
  const sharesBps: number[] = []
  const roots: Hex[] = []

  for (const comp of ACTIVE_COMPETITIONS) {
    const shareBps = compShareBps(comp.id)
    if (shareBps == null) {
      result.errors.push(`No share configured for ${comp.id} — skipping`)
      continue
    }
    const allocationUsdc = Math.round(snapshotUsdc * shareBps) / 10_000

    // If this comp is already settled on-chain, skip writing a new
    // alloc. This makes the function idempotent against partial
    // failure (some comps written, some not).
    const existing = await readCompAlloc(cycleIdBytes32, bytes32Key(comp.id))
    if (existing && existing.settledAt > 0) {
      result.errors.push(`${comp.id} already settled on-chain at ${new Date(existing.settledAt * 1000).toISOString()}`)
      continue
    }

    const ranked = await rankedUsersForComp(db, comp.id, walletByUserId)
    if (ranked.length === 0) {
      result.errors.push(`${comp.id} has no entrants with wallets — alloc will sit unclaimed`)
      // Still publish an empty root so the on-chain alloc is sealed
      // and sweepUnclaimed can recover it after 90 days.
    }

    const plan = buildCompPlan(comp, cycleIdBytes32, shareBps, allocationUsdc, ranked)
    plans.push(plan)
    compIds.push(plan.compIdBytes32)
    sharesBps.push(plan.shareBps)
    roots.push(plan.merkleRoot)
  }

  if (plans.length === 0) {
    result.alreadySettled = true
    return result
  }

  // ---- On-chain settle ----
  const settleTx = await settleRewardsCycle(
    cycleIdBytes32,
    compIds,
    sharesBps,
    roots,
    WC2026_PLATFORM_OVERFLOW_BPS,
    opts.platformWallet,
  )

  if (!settleTx.success) {
    result.errors.push(`settleCycle failed: ${settleTx.error}`)
    return result
  }
  result.txHash = settleTx.txHash

  result.platformOverflowUsdc = Math.round(snapshotUsdc * WC2026_PLATFORM_OVERFLOW_BPS) / 10_000

  // ---- Write prize_distributions rows ----
  const distRows: Array<Record<string, unknown>> = []
  for (const plan of plans) {
    for (let i = 0; i < plan.payouts.length; i++) {
      const p = plan.payouts[i]
      const proof = plan.proofs[i]
      distRows.push({
        tournament_id: cycleKey,
        competition_id: plan.comp.id,
        phase: "final",
        rank: p.rank,
        user_id: p.userId,
        reward_type: "usdc",
        reward_ref: null,
        amount_usdc: p.amountUsdc,
        cumulative_usdc: p.amountUsdc,
        cycle_id_bytes32: cycleIdBytes32,
        comp_id_bytes32: plan.compIdBytes32,
        merkle_proof: proof,
        wallet_address: p.wallet,
        status: "queued",
        tx_hash: null,
      })
    }

    result.comps.push({
      competitionId: plan.comp.id,
      shareBps: plan.shareBps,
      allocationUsdc: plan.allocationUsdc,
      rankedUsers: plan.rankedUsers.length,
      payouts: plan.payouts.length,
      totalPaidUsdc: plan.payouts.reduce((s, p) => s + p.amountUsdc, 0),
      merkleRoot: plan.merkleRoot,
    })
  }

  if (distRows.length > 0) {
    const { error: insErr } = await db
      .from("prize_distributions")
      .insert(distRows)
    if (insErr) {
      // The on-chain alloc is already published; DB write failure
      // means the worker can't claim. Surface loudly — admin must
      // re-run a DB-only insert path.
      result.errors.push(
        `prize_distributions insert failed AFTER on-chain settle (${settleTx.txHash}): ${insErr.message}`,
      )
    }
  }

  // ---- Update competition_prize_pools paid_out + last_settled_at ----
  for (const plan of plans) {
    const totalPaid = plan.payouts.reduce((s, p) => s + p.amountUsdc, 0)
    const { data: pool } = await db
      .from("competition_prize_pools")
      .select("paid_out_usdc")
      .eq("competition_id", plan.comp.id)
      .maybeSingle()
    const prevPaid = Number((pool as { paid_out_usdc?: number | string } | null)?.paid_out_usdc) || 0
    await db
      .from("competition_prize_pools")
      .update({
        paid_out_usdc: prevPaid + totalPaid,
        pending_payout_usdc: totalPaid,
        last_settled_at: new Date().toISOString(),
      })
      .eq("competition_id", plan.comp.id)
  }

  logger.info("cycle-settle: wc2026 published", {
    txHash: settleTx.txHash,
    snapshotUsdc,
    comps: result.comps.length,
    rows: distRows.length,
  })

  return result
}
