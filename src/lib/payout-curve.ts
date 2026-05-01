// Top-N curve + within-N distribution for per-comp settlements.
//
// Curve from DESIGN_SPECS.md round 5 — stepped tiers anchored to the
// user's two endpoints (≤1k → top 10, >5k → top 10%). Per-comp,
// applied on each comp's active_users_in_comp count, not platform-wide.
//
// Distribution shape: 22% / 14% / 10% / 5×7 / 0.45×40 / 0.025×450 +
// residual flat. With a $1 minimum payout floor — places below floor
// are contracted off the bottom until each remaining payee gets ≥$1.

export function topNPaid(activeUsers: number): number {
  if (activeUsers <= 0) return 0
  if (activeUsers <= 1_000) return Math.min(10, activeUsers)
  if (activeUsers <= 2_500) return 50
  if (activeUsers <= 5_000) return 200
  if (activeUsers <= 10_000) return 500
  return Math.floor(activeUsers * 0.10)
}

// Within-N distribution weights. Each entry assigns a fixed share to
// a place range, scaled to 100% at any tier size by normalizing the
// included slabs against the actual paid place count.

interface WeightSlab {
  // Inclusive bounds on the rank — `from` and `to` are 1-indexed.
  from: number
  to: number
  // Per-rank share (e.g. 0.22 = 22% to that single rank).
  perRank: number
}

const SLABS: WeightSlab[] = [
  { from: 1,   to: 1,    perRank: 0.22 },
  { from: 2,   to: 2,    perRank: 0.14 },
  { from: 3,   to: 3,    perRank: 0.10 },
  { from: 4,   to: 10,   perRank: 0.05 },           // 7 places × 5% = 35%
  { from: 11,  to: 50,   perRank: 0.0045 },         // 40 places × 0.45% = 18%
  { from: 51,  to: 500,  perRank: 0.00025 },        // 450 places × 0.025% = ~11.25%
]

// Long-tail: ranks past 500 share whatever residual is left after
// the slab weights for ranks 1..min(N, 500).

export interface PayoutEntry {
  rank: number
  amountUsdc: number
}

/** Compute the per-rank payout amounts for a settlement. Applies the
 *  $1 floor by contracting paid places off the bottom until each
 *  remaining payee gets ≥ floor.
 *
 *  @param poolUsdc       Total pool to distribute (already scaled by
 *                        stage% — caller passes 10% for group, 90%
 *                        for final, etc.).
 *  @param placesPaid     How many places to pay. Typically `topNPaid()`.
 *  @param minPayoutUsdc  Floor per payee (default $1).
 */
export function computePayouts(
  poolUsdc: number,
  placesPaid: number,
  minPayoutUsdc = 1.0,
): PayoutEntry[] {
  if (poolUsdc <= 0 || placesPaid <= 0) return []

  // Compute weights for each rank in 1..placesPaid based on slabs.
  const weights = new Array<number>(placesPaid).fill(0)
  let usedWeight = 0
  for (const slab of SLABS) {
    const from = slab.from
    const to = Math.min(slab.to, placesPaid)
    if (from > placesPaid) break
    for (let r = from; r <= to; r++) {
      weights[r - 1] = slab.perRank
      usedWeight += slab.perRank
    }
  }

  // Long tail: ranks past slab coverage share the remaining weight
  // (1 - usedWeight) flat. If usedWeight > 1 (shouldn't happen with
  // current slabs unless placesPaid is misconfigured), scale down.
  const remainingWeight = Math.max(0, 1 - usedWeight)
  const longTailStart = SLABS[SLABS.length - 1].to + 1
  if (placesPaid >= longTailStart && remainingWeight > 0) {
    const longTailCount = placesPaid - longTailStart + 1
    const perRank = remainingWeight / longTailCount
    for (let r = longTailStart; r <= placesPaid; r++) {
      weights[r - 1] = perRank
    }
  }

  // Normalize so weights sum to 1 (defensive — handles cases where
  // tier size is small enough that slabs alone don't reach 100%).
  const totalWeight = weights.reduce((s, w) => s + w, 0)
  if (totalWeight === 0) return []
  for (let i = 0; i < weights.length; i++) {
    weights[i] /= totalWeight
  }

  // Apply weights to pool, round to 2 decimals.
  let payouts: PayoutEntry[] = weights.map((w, i) => ({
    rank: i + 1,
    amountUsdc: Math.round(poolUsdc * w * 100) / 100,
  }))

  // Apply floor: contract paid places off the bottom until each
  // remaining payee gets ≥ floor. Re-distribute repeatedly because
  // each contraction increases the per-place share for the remaining.
  while (payouts.length > 0 && payouts[payouts.length - 1].amountUsdc < minPayoutUsdc) {
    payouts = payouts.slice(0, -1)
    if (payouts.length === 0) break
    // Re-normalize the remaining weights to fill the freed share.
    const remainingWeights = weights.slice(0, payouts.length)
    const sum = remainingWeights.reduce((s, w) => s + w, 0)
    if (sum === 0) break
    payouts = remainingWeights.map((w, i) => ({
      rank: i + 1,
      amountUsdc: Math.round(poolUsdc * (w / sum) * 100) / 100,
    }))
  }

  return payouts
}

/** Estimate a single user's payout share for the live UI. Same curve,
 *  but only computes the user's slot — used for the "Pool Share Est."
 *  per-row chip on the leaderboard and the Profile stats mosaic.
 *  Returns 0 when the user is outside paying ranks. */
export function estimateUserShare(
  poolUsdc: number,
  userRank: number,
  placesPaid: number,
  minPayoutUsdc = 1.0,
): number {
  if (userRank <= 0 || userRank > placesPaid) return 0
  const payouts = computePayouts(poolUsdc, placesPaid, minPayoutUsdc)
  return payouts.find((p) => p.rank === userRank)?.amountUsdc ?? 0
}
