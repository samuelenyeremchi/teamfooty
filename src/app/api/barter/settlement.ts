// On-chain swap helpers for the barter route.
//
// A barter is a two-way NFT swap: each side hands over a set of cards.
// There is no payment leg — barters are zero-fee, which is the whole
// point of them — so settlement is purely NFT in, NFT out.
//
// ── Currently deferred ──
//
// This used to run both directions through the cards contract's
// owner-only `adminTransfer`, with a fallback that minted directly to
// the recipient when the sender didn't actually hold the token on-chain.
// That function is gone: an owner able to move anyone's cards is not
// something users holding their own wallets should be asked to accept.
//
// Barters need the same escrow treatment as sales, and arguably a
// simpler one — a two-sided swap where both parties have approved the
// market can settle atomically without any payment leg at all. Until
// that is built, the on-chain half is deferred and the barter row is
// marked `pending_escrow`. The database side of the swap commits
// exactly as before.
//
// Note the fallback that is NOT coming back: minting a fresh card
// because the sender didn't hold one inflates supply past the cap. It
// was tolerable when caps were notional; under hard per-player limits
// it would break the scarcity guarantee to paper over a bookkeeping
// error.

import type { SupabaseClient } from "@supabase/supabase-js"
import { deferToEscrow, PENDING_ESCROW, type OnChainSettleResult } from "@/lib/chain-settlement"

export type { OnChainSettleResult }

/**
 * On-chain half of a barter swap. Deferred — see the module header.
 */
export async function settleBarterOnChain(
  _db: SupabaseClient,
  giverCardIds: string[],
  receiverCardIds: string[],
  giverId: string,
  receiverId: string,
): Promise<OnChainSettleResult> {
  return deferToEscrow({
    kind: "barter",
    giverId,
    receiverId,
    cardCount: giverCardIds.length + receiverCardIds.length,
  })
}

/**
 * Write the on-chain outcome onto the barter row.
 *
 * Deferred settlements record `pending_escrow` rather than `settled` or
 * `failed`. `settled` would claim a chain state that doesn't exist;
 * `failed` would invite the admin retry sweep to keep replaying a leg
 * that cannot currently succeed.
 */
export async function recordOnChainResult(
  db: SupabaseClient,
  offerId: string,
  result: OnChainSettleResult,
) {
  const status = result.deferred
    ? PENDING_ESCROW
    : result.success
      ? "settled"
      : "failed"
  await db.from("open_barter_offers").update({
    on_chain_status: status,
    on_chain_tx_hashes: result.txHashes.length ? result.txHashes : null,
    on_chain_error: result.errors.length ? result.errors.join(" | ").slice(0, 2000) : null,
    on_chain_settled_at: status === "settled" ? new Date().toISOString() : null,
  }).eq("id", offerId)
}
