import type { SupabaseClient } from "@supabase/supabase-js"
import { deferToEscrow, isMarketConfigured, PENDING_ESCROW, type OnChainSettleResult } from "@/lib/chain-settlement"
import { MARKETPLACE_FEE_RATE, REWARDS_FEE_SHARE } from "@/lib/utils"
import { logger } from "@/lib/logger"

export type { OnChainSettleResult }

/**
 * Fee split for a sale price, in whole USDG.
 *
 * Mirrors `TeamFootyMarket.quote()`. The treasury leg is the remainder
 * rather than its own multiplication, which is what makes the three
 * legs sum to exactly the price — see `lib/trade-fees.ts` for the
 * bigint version used where precision matters.
 */
export function splitTradePrice(price: number): {
  sellerProceeds: number
  poolFee: number
  treasuryFee: number
} {
  const totalFee = Math.round(price * MARKETPLACE_FEE_RATE * 100) / 100
  const poolFee = Math.round(totalFee * REWARDS_FEE_SHARE * 100) / 100
  return {
    sellerProceeds: Math.round((price - totalFee) * 100) / 100,
    poolFee,
    treasuryFee: Math.round((totalFee - poolFee) * 100) / 100,
  }
}

/**
 * On-chain half of a trade.
 *
 * Currently deferred — see `lib/chain-settlement.ts` for why. The DB
 * side of the purchase has already committed by the time this is
 * called, and it stays authoritative until the escrow flow lands.
 */
export async function settleTradeOnChain(
  _db: SupabaseClient,
  cardId: string,
  sellerId: string,
  buyerId: string,
  price: number,
): Promise<OnChainSettleResult> {
  if (isMarketConfigured()) {
    // The market is deployed but the client-side buy flow isn't wired
    // yet. Warn rather than silently deferring — this is the state
    // where someone has done half the migration and needs telling.
    logger.warn(
      "market contract configured but settlement still deferred — wire the client buy flow",
      { cardId },
    )
  }
  return deferToEscrow({ cardId, sellerId, buyerId, price })
}

/**
 * Persist the on-chain outcome onto the trade row.
 *
 * A deferred settlement is recorded as `pending_escrow`, not `settled`
 * and not `failed`. Both of those would be wrong in a way that causes
 * trouble later: `settled` claims a chain state that doesn't exist, and
 * `failed` invites the admin retry action to hammer a code path that
 * cannot currently succeed. `pending_escrow` is the honest third state
 * and gives the eventual backfill something to select on.
 */
export async function recordTradeOnChainResult(
  db: SupabaseClient,
  tradeId: string | undefined,
  result: OnChainSettleResult,
) {
  if (!tradeId) return
  const status = result.deferred
    ? PENDING_ESCROW
    : result.success
      ? "settled"
      : "failed"
  await db.from("trades").update({
    on_chain_status: status,
    on_chain_tx_hashes: result.txHashes.length ? result.txHashes : null,
    on_chain_error: result.errors.length ? result.errors.join(" | ").slice(0, 2000) : null,
    on_chain_settled_at: status === "settled" ? new Date().toISOString() : null,
  }).eq("id", tradeId)
}
