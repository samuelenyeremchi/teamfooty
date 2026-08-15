// On-chain trade settlement helpers for the marketplace route.
//
// A "buy" reaches settlement once the DB-side `execute_card_purchase` RPC
// has committed (ownership flipped, fees recorded, balances debited). At
// that point the trade is logically done — what's left is making the
// chain catch up:
//
//   1. NFT leg   — transfer the ERC-1155 card seller → buyer
//   2. USDC legs — split the buyer's testnet USDC two ways:
//        • seller    (price - 5% fee)        ← 95% of price
//        • pool      (5% fee × REWARDS_FEE_SHARE = 5% of price)
//
//      The "platform treasury" leg from the pre-pivot design is
//      now a no-op (REWARDS_FEE_SHARE = 1, so platformShare = 0).
//      Keeping the conditional in place but never paying anything
//      so the code shape is reversible if we ever want to split
//      fees again. Operator revenue is the fee itself measured in
//      USD; the regulatory shield is that no portion of the fee is
//      collected as "platform cash" — all of it converts to $TF
//      and feeds the rewards pool. See docs/REWARDS_POOL.md.
//
// Both legs are retryable: settlement outcomes are written back onto the
// trade row (on_chain_status / on_chain_tx_hashes / on_chain_error) so
// the admin "retry-on-chain-trade" action can replay any leg that failed.
// This mirrors the barter route's recordOnChainResult pattern (migration
// 020).
//
// The NFT leg has built-in mint-recovery: if the transfer reverts with
// InsufficientBalance (seller's wallet doesn't actually hold the token —
// usually a silent pack-mint failure), we mint to the seller and retry.
// Only if both the seller-mint AND the retry fail do we fall back to
// minting directly to the buyer, which inflates totalMinted/maxSupply
// and is treated as a last resort.

import type { SupabaseClient } from "@supabase/supabase-js"
import { transferMockUsdc, transferCard, mintCardToUser, getAdminAddress } from "@/lib/chain"
import { CONTRACTS } from "@/lib/contracts"
import { MARKETPLACE_FEE_RATE, REWARDS_FEE_SHARE } from "@/lib/utils"
import { logger } from "@/lib/logger"

/** Aggregated outcome of a trade's on-chain half (NFT + USDC). Persisted on
 *  the trade row so failures are retryable, mirroring migration 020's pattern
 *  for barter. */
export type OnChainSettleResult = {
  success: boolean
  txHashes: string[]
  errors: string[]
}

// On-chain NFT transfer: move ERC-1155 card from seller → buyer.
//
// Strategy: try the transfer first. If it reverts with InsufficientBalance
// (the seller doesn't actually hold the token on-chain, e.g. their pack mint
// silently failed), mint to the seller and retry the transfer. This avoids
// the "check balance, then act" pattern that kept tripping over public RPC
// stale reads on Base Sepolia.
//
// Only fall back to mint-to-buyer if both the seller-mint AND the retry fail
// — that's a genuine impossibility (supply exhausted, contract paused, owner
// mismatch), not a flaky RPC.
async function settleCardTransfer(
  db: SupabaseClient,
  cardId: string,
  fromUserId: string,
  toUserId: string,
): Promise<{ status: string; detail?: string; txHash?: string; success: boolean }> {
  const { data: card } = await db.from("player_cards").select("token_id").eq("id", cardId).single()
  if (!card?.token_id) return { status: "skipped", detail: "token_id is null", success: false }

  const { data: users } = await db.from("users").select("id, wallet_address").in("id", [fromUserId, toUserId])
  const fromWallet = users?.find((u) => u.id === fromUserId)?.wallet_address
  const toWallet = users?.find((u) => u.id === toUserId)?.wallet_address
  if (!toWallet) return { status: "skipped", detail: "buyer wallet missing", success: false }
  if (!fromWallet) return { status: "skipped", detail: "seller wallet missing", success: false }

  if (!getAdminAddress()) return { status: "skipped", detail: "no admin client", success: false }

  // Attempt 1: just transfer. Most of the time the seller already has the NFT
  // (from pack mint or listing JIT mint) and this is the only chain call.
  const first = await transferCard(fromWallet, toWallet, card.token_id)
  if (first.success) {
    return { status: "transferred", detail: `seller=${fromWallet} buyer=${toWallet}`, txHash: first.txHash, success: true }
  }

  // Insufficient-balance recovery: the seller's on-chain copy is missing.
  // Mint one to them and retry the transfer.
  if (isInsufficientBalanceError(first.error)) {
    logger.info("settleCardTransfer: transfer reverted with InsufficientBalance, minting to seller and retrying", {
      cardId, tokenId: card.token_id, fromWallet, firstTxHash: first.txHash,
    })
    const mint = await mintCardToUser(fromWallet, card.token_id)
    if (!mint.success) {
      logger.error("settleCardTransfer: mint-to-seller failed during recovery", {
        cardId, tokenId: card.token_id, fromWallet, error: mint.error,
      })
      return await mintDirectToBuyer(toWallet, card.token_id, `mint-to-seller failed: ${mint.error}`)
    }
    const retry = await transferCard(fromWallet, toWallet, card.token_id)
    if (retry.success) {
      return { status: "transferred_after_mint", detail: `seller=${fromWallet} buyer=${toWallet}`, txHash: retry.txHash, success: true }
    }
    logger.error("settleCardTransfer: retry transfer reverted after mint-to-seller", {
      cardId, tokenId: card.token_id, fromWallet, toWallet,
      retryError: retry.error, retryTxHash: retry.txHash, mintTxHash: mint.txHash,
    })
    return await mintDirectToBuyer(toWallet, card.token_id, `retry transfer failed: ${retry.error}`)
  }

  // Some other revert (paused, owner mismatch, invalid receiver). Not
  // recoverable by minting to the seller — surface it.
  logger.error("settleCardTransfer: adminTransfer failed with non-balance error; last-resort mint-to-buyer", {
    cardId, tokenId: card.token_id, fromWallet, toWallet,
    transferError: first.error, txHash: first.txHash,
  })
  return await mintDirectToBuyer(toWallet, card.token_id, `transfer failed: ${first.error}`)
}

// Detect the OZ ERC-1155 "ERC1155InsufficientBalance" custom error, no matter
// how viem wraps it in the message string.
function isInsufficientBalanceError(err: string | undefined): boolean {
  if (!err) return false
  return /ERC1155InsufficientBalance|InsufficientBalance/i.test(err)
}

// Last-resort fallback. Inflates `totalMinted` against `maxSupply` and leaves
// a stale copy in the seller's wallet — call only when a real transfer is
// genuinely impossible.
async function mintDirectToBuyer(
  toWallet: string,
  tokenId: number,
  reason: string,
): Promise<{ status: string; detail?: string; txHash?: string; success: boolean }> {
  const r = await mintCardToUser(toWallet, tokenId)
  if (r.success) return { status: "minted_to_buyer", detail: reason, txHash: r.txHash, success: true }
  return { status: "error", detail: `${reason}; mint-to-buyer also failed: ${r.error}`, txHash: r.txHash, success: false }
}

// On-chain trade settlement: split the buyer's USDC —
//   (1) seller            gets price * 0.95
//   (2) rewards pool      gets price * MARKETPLACE_FEE_RATE * REWARDS_FEE_SHARE   (5%)
//   (3) platform treasury (legacy split — REWARDS_FEE_SHARE = 1 means platformShare = 0
//                          and the leg is a no-op. Kept structurally for reversibility.)
// All three legs use MockUSDC's `adminTransfer` (which is what
// `transferMockUsdc` wraps) so we don't need the buyer to pre-approve
// any contract — the testnet shortcut. In S26/27 with real USDC, the
// buyer would approve the pool + treasury once and we'd switch to
// pull-style transfers.
//
// The pool's per-comp split (Vicente's 30% / each stat comp 10% / 20%
// to platform overflow during WC) does NOT happen here — it happens
// on-chain in TeamFootyRewardsPool.settleCycle() at end-of-final, off
// of the snapshot pool balance. This trade leg just funds the single
// pool address.
async function settleTrade(db: SupabaseClient, buyerId: string, sellerId: string, price: number): Promise<{
  success: boolean
  txHashes: string[]
  errors: string[]
}> {
  const txHashes: string[] = []
  const errors: string[] = []

  // Match the RPC's rounding so the on-chain numbers reconcile with
  // trades.platform_fee / trades.prize_pool_contribution exactly.
  const platformFee   = Math.round(price * MARKETPLACE_FEE_RATE * 100) / 100
  const prizeShare    = Math.round(platformFee * REWARDS_FEE_SHARE * 100) / 100
  const platformShare = Math.round((platformFee - prizeShare) * 100) / 100
  const sellerAmount  = Math.round((price - platformFee) * 100) / 100

  const { data: users } = await db.from("users").select("id, wallet_address").in("id", [buyerId, sellerId])
  const buyerWallet = users?.find((u) => u.id === buyerId)?.wallet_address
  const sellerWallet = users?.find((u) => u.id === sellerId)?.wallet_address

  if (!buyerWallet || !sellerWallet) {
    logger.warn("settleTrade: missing wallets", { buyerWallet: !!buyerWallet, sellerWallet: !!sellerWallet })
    return { success: false, txHashes, errors: [`missing wallet: buyer=${!!buyerWallet} seller=${!!sellerWallet}`] }
  }

  // ── Leg 1: seller share (the only mandatory leg). ──
  const sellerLeg = await transferMockUsdc(buyerWallet, sellerWallet, sellerAmount)
  if (sellerLeg.txHash) txHashes.push(sellerLeg.txHash)
  if (!sellerLeg.success) {
    errors.push(`seller: ${sellerLeg.error ?? "failed"}`)
    return { success: false, txHashes, errors }
  }

  // ── Legs 2 + 3 are fire-and-forget (noWait: true). Each receipt-
  //    wait costs ~5s on Sepolia; with the seller leg + the NFT leg
  //    already waiting, three more waits would push past Vercel's
  //    maxDuration and surface as a non-JSON timeout page on the
  //    client. The seller leg is the one that materially affects the
  //    user; fee-leg failures are recoverable via an admin sweep
  //    against the trades table.

  // ── Leg 2: rewards-pool share (5% of price). Funds the single
  //          TeamFootyRewardsPool contract; per-comp split happens
  //          on-chain at end-of-cycle, not here. Skipped (warn-only)
  //          if the pool contract isn't deployed on this environment. ──
  const rewardsPoolAddress = CONTRACTS.rewardsPool.address
  if (rewardsPoolAddress && rewardsPoolAddress !== "0x0000000000000000000000000000000000000000" && prizeShare > 0) {
    const poolLeg = await transferMockUsdc(buyerWallet, rewardsPoolAddress, prizeShare, { noWait: true })
    if (poolLeg.txHash) txHashes.push(poolLeg.txHash)
    if (!poolLeg.success) {
      errors.push(`pool: ${poolLeg.error ?? "failed"}`)
    }
  } else {
    logger.warn("settleTrade: rewards-pool address unset, skipping pool fee leg", { prizeShare })
  }

  // ── Leg 3: platform-treasury share. Currently a no-op since
  //          REWARDS_FEE_SHARE = 1 (all of the 5% fee goes to the
  //          rewards pool). The leg is kept in place for
  //          reversibility but the platformShare = 0 path
  //          intentionally skips silently — no warn-log noise on
  //          every trade.
  if (platformShare > 0) {
    const treasuryAddress = process.env.PLATFORM_TREASURY_ADDRESS
    if (treasuryAddress && treasuryAddress.startsWith("0x")) {
      const treasuryLeg = await transferMockUsdc(buyerWallet, treasuryAddress, platformShare, { noWait: true })
      if (treasuryLeg.txHash) txHashes.push(treasuryLeg.txHash)
      if (!treasuryLeg.success) {
        errors.push(`treasury: ${treasuryLeg.error ?? "failed"}`)
      }
    } else {
      logger.warn("settleTrade: PLATFORM_TREASURY_ADDRESS unset, skipping treasury fee leg", { platformShare })
    }
  }

  // The trade is "successful" if the seller leg landed. Fee-leg
  // failures are non-blocking — the DB already credited
  // platform_fee + prize_pool_contribution to the trade row, so
  // any orphaned USDC sitting in buyer wallets can be reconciled
  // later by an admin sweep.
  return { success: errors.length === 0, txHashes, errors }
}

/** Run both legs of a trade's on-chain settlement and aggregate the result.
 *  `cardFromId`/`cardToId` are the card-transfer direction; `usdcFromId`/
 *  `usdcToId` are the USDC direction (usually the mirror image). */
export async function settleTradeOnChain(
  db: SupabaseClient,
  cardId: string,
  sellerId: string,
  buyerId: string,
  price: number,
): Promise<OnChainSettleResult> {
  const out: OnChainSettleResult = { success: true, txHashes: [], errors: [] }

  // NFT leg. settleCardTransfer already handles the mint-recovery paths,
  // so success=false here means every recovery attempt also failed.
  try {
    const nft = await settleCardTransfer(db, cardId, sellerId, buyerId)
    if (nft.txHash) out.txHashes.push(nft.txHash)
    if (!nft.success) {
      out.success = false
      out.errors.push(`nft: ${nft.status}${nft.detail ? ` (${nft.detail})` : ""}`)
    }
  } catch (e) {
    out.success = false
    out.errors.push(`nft threw: ${String(e)}`)
  }

  // USDC legs (3 of them: seller / pool / treasury). Sequential after
  // NFT to avoid admin-wallet nonce races. settleTrade returns its own
  // arrays of tx hashes + errors so we just merge into `out`.
  try {
    const trade = await settleTrade(db, buyerId, sellerId, price)
    out.txHashes.push(...trade.txHashes)
    if (!trade.success) {
      out.success = false
      for (const err of trade.errors) out.errors.push(`usdc: ${err}`)
    }
  } catch (e) {
    out.success = false
    out.errors.push(`usdc threw: ${String(e)}`)
  }

  return out
}

/** Write the on-chain settlement outcome back onto the trade row so retries
 *  and audits can find failed settlements. Mirrors recordOnChainResult in
 *  the barter route. */
export async function recordTradeOnChainResult(
  db: SupabaseClient,
  tradeId: string | undefined,
  result: OnChainSettleResult,
) {
  if (!tradeId) return
  await db.from("trades").update({
    on_chain_status: result.success ? "settled" : "failed",
    on_chain_tx_hashes: result.txHashes.length ? result.txHashes : null,
    on_chain_error: result.errors.length ? result.errors.join(" | ").slice(0, 2000) : null,
    on_chain_settled_at: result.success ? new Date().toISOString() : null,
  }).eq("id", tradeId)
}
