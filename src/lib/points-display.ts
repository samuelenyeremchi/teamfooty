// Points constants + display helpers — client-safe.
//
// Pure values and pure functions, safe to import from any component.
// The server-side ledger (read/write balance, history, RPC) lives in
// `points.ts`, which is server-only.
//
// ── What points are ──
//
// Points are a loyalty/airdrop ledger. They accrue and never leave:
// there is no spend path, no store, no conversion, and no cash-out.
// They exist to reward showing up and to seed the expectation of a
// future airdrop.
//
// This replaces $TF, which was a closed-loop *currency* — spendable in
// an in-app store, priced at 777 to the dollar. That design existed to
// avoid paying cash prizes under the old regulatory framing. With real
// USDG settlement, a parallel soft currency is dead weight, so the
// spend side is gone and only the carrot remains.
//
// ── Deliberately separate from competition scores ──
//
// Competition points (`competition_scores`) are earned by squad
// performance and determine USDG payouts. These points are not those
// points and the two ledgers must never merge: letting a login streak
// contribute to a payout-determining leaderboard would make rewards
// farmable by showing up rather than by playing well.

/** Daily-streak reward curve, indexed by streak length (1-based).
 *  Front-loaded to build the daily-return habit, then flat past day 30
 *  so long streaks don't run away. */
export const STREAK_REWARDS: Record<number, number> = {
  1: 100, 2: 150, 3: 250, 4: 250, 5: 350, 6: 350, 7: 500,
  8: 500, 9: 500, 10: 600, 11: 600, 12: 600, 13: 750, 14: 750,
  15: 800, 16: 800, 17: 800, 18: 900, 19: 900, 20: 1000, 21: 1000,
  22: 1100, 23: 1100, 24: 1200, 25: 1200, 26: 1300, 27: 1300,
  28: 1400, 29: 1400, 30: 2000,
}
export const STREAK_MAX_DAY = 30
export const STREAK_REWARD_AT_CAP = 2000

/** Format a points amount for display. `compact` shortens thousands
 *  for tight surfaces (sidebar chips, card corners). */
export function formatPoints(amount: number, opts: { compact?: boolean } = {}): string {
  const n = Math.max(0, Math.round(amount))
  if (opts.compact && n >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`
  }
  if (opts.compact && n >= 10_000) {
    return `${(n / 1_000).toFixed(0)}k`
  }
  return n.toLocaleString()
}

/** Points with their unit, for surfaces where the label isn't already
 *  in the surrounding copy. */
export function formatPointsWithUnit(amount: number, opts: { compact?: boolean } = {}): string {
  return `${formatPoints(amount, opts)} pts`
}
