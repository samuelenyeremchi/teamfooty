// $TF constants + display helpers — client-safe.
//
// Pure values + pure functions. No DB I/O, no server-only directives,
// safe to import from any React component (server or client). The
// server-side $TF helpers (read/write balance, ledger, RPC) live in
// `tf-currency.ts` which is server-only.
//
// Split because the carousel / sidebar / shop / leaderboard all need
// to render $TF amounts and look up store-side pricing, but they
// can't touch the DB-aware module without breaking the client build.

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Conversion peg: 777 $TF = $1 USD inside the Store only. Used to:
 *    (a) compute store-price displays from USD-denominated SKUs,
 *    (b) credit the rewards pool from 5% USD marketplace fees,
 *    (c) display the rewards pool to users in the unit they'll receive.
 *
 *  This is NOT a redemption rate. $TF cannot be exchanged back to
 *  fiat through the operator under any circumstance — the only cash
 *  exit is user-to-user marketplace trading. */
export const TF_PER_USD = 777

/** Daily-streak reward curve. Indexed by streak length (1-based).
 *  Day 1 = 100 $TF, ramps to 2,000 $TF at day 30+. Curve is
 *  intentionally generous early to build the daily-return habit,
 *  then flattens so long streaks don't pay out runaway amounts. */
export const STREAK_REWARDS: Record<number, number> = {
  1: 100, 2: 150, 3: 250, 4: 250, 5: 350, 6: 350, 7: 500,
  8: 500, 9: 500, 10: 600, 11: 600, 12: 600, 13: 750, 14: 750,
  15: 800, 16: 800, 17: 800, 18: 900, 19: 900, 20: 1000, 21: 1000,
  22: 1100, 23: 1100, 24: 1200, 25: 1200, 26: 1300, 27: 1300,
  28: 1400, 29: 1400, 30: 2000,
}
export const STREAK_MAX_DAY = 30
export const STREAK_REWARD_AT_CAP = 2000

export type TicketTier = "wood" | "bronze" | "silver"

/** Forge ticket pricing in $TF. Designed so buying a ticket costs
 *  roughly 1.5-2x the marketplace floor for a card of that tier —
 *  direct marketplace purchase is always cheaper than ticket+combine,
 *  but earned $TF makes the ticket path attractive for grinders. */
export const TICKET_PRICES: Record<TicketTier, number> = {
  wood: 1_554,        // ~$2 USD equivalent
  bronze: 11_655,     // ~$15 USD equivalent
  silver: 77_700,     // ~$100 USD equivalent
}

/** Map ticket tier → existing Forge weight system. Matches the
 *  RANK_WEIGHT table in /api/burn (squad-player=1, first-team=3,
 *  elite=8). Tickets slot in as virtual cards with these weights. */
export const TICKET_WEIGHT: Record<TicketTier, number> = {
  wood: 1,
  bronze: 3,
  silver: 8,
}

// ---------------------------------------------------------------------------
// Display formatters — pure functions, no I/O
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
