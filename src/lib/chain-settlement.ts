// On-chain settlement status while the escrow migration is in flight.
//
// ── What changed ──
//
// Settlement used to work like this: the database committed the trade,
// then a backend job made the chain agree by calling owner-only
// `adminTransfer` on the cards contract and on MockUSDC. That is gone.
// The cards contract no longer has adminTransfer — it moved tokens out
// of any address without approval, which is not something users holding
// their own wallets can be asked to accept — and USDG never had it,
// because Paxos issues it and we hold no privileged role.
//
// ── Why this module exists rather than a silent failure ──
//
// The replacement is `TeamFootyMarket`: the buyer approves the market,
// the seller approves the market, and one transaction moves the card
// and splits the payment atomically. Wiring the app to it is a real
// piece of work — the buy has to be signed by the user, which means a
// client-side transaction and a checkout flow, not a backend job.
//
// Until that lands, the on-chain half of every trade is *deferred*, and
// this module says so in one place. Trades still commit in the database
// exactly as before, and their row records `pending_escrow` rather than
// a failure. That distinction matters: a failure invites a retry that
// can never succeed, and the existing admin "retry-on-chain" action
// would happily hammer a function that no longer exists.
//
// ⚠ The practical consequence: card ownership in the database is ahead
// of the chain for any trade settled during this window. That was
// already true under the old design whenever a leg failed — the
// difference is that it is now the expected state rather than an
// exception, and it is labelled.

import { logger } from "./logger"

/** Aggregated outcome of a trade's on-chain half. */
export interface OnChainSettleResult {
  success: boolean
  txHashes: string[]
  errors: string[]
  /** Set when settlement was deliberately deferred rather than
   *  attempted and failed. Callers persist this so the retry path can
   *  tell "not yet possible" from "tried and broke". */
  deferred?: boolean
}

/** Status string written to `on_chain_status` on trade and barter rows. */
export const PENDING_ESCROW = "pending_escrow"

/**
 * The standard "deferred until escrow is wired" result.
 *
 * `success` is true: nothing failed. The trade is complete as far as
 * the app is concerned, and the chain leg is outstanding by design.
 * Returning false here would light up every error surface in the app
 * for a state we chose.
 */
export function deferToEscrow(context: Record<string, unknown> = {}): OnChainSettleResult {
  logger.info("on-chain settlement deferred to escrow contract", context)
  return { success: true, txHashes: [], errors: [], deferred: true }
}

/** Is the market contract configured? Once it is, the deferred path
 *  should be replaced by real settlement — this is the check that tells
 *  the app which world it is in. */
export function isMarketConfigured(): boolean {
  const addr = process.env.NEXT_PUBLIC_MARKET_CONTRACT
  return !!addr && addr !== "0x0000000000000000000000000000000000000000"
}
