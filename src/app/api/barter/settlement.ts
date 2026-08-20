// On-chain swap helpers for the barter route.
//
// A barter is a two-way NFT swap: each side hands over a set of cards.
// Settlement just executes both directions on-chain. There is no USDG
// leg (barters are 0% fee — that's the whole point of barters), so this
// is simpler than the marketplace settlement: NFT in, NFT out.
//
// Failures are recorded back onto the open_barter_offers row
// (on_chain_status / on_chain_tx_hashes / on_chain_error /
// on_chain_settled_at) so the admin retry-on-chain-barter action can
// replay any leg that didn't land. Mirrors migration 020's pattern.
//
// transferOrMintBatch is the workhorse: for any tokens the sender
// doesn't actually hold on-chain (silent pack-mint failures), it mints
// directly to the recipient instead of failing — the receiver gets
// their NFT either way, and the swap still settles.

import type { SupabaseClient } from "@supabase/supabase-js"
import { transferCardsBatch, mintCardToUser, getPublicClient } from "@/lib/chain"
import { CONTRACTS, areContractsDeployed } from "@/lib/contracts"
import { logger } from "@/lib/logger"

/** Aggregated outcome of a barter's on-chain half.
 *  - `success` means every token the swap needed either transferred or was
 *    minted-to-recipient successfully.
 *  - Failures are collected per-leg so we can write them to the barter row
 *    and expose them for retry. */
export type OnChainSettleResult = {
  success: boolean
  txHashes: string[]
  errors: string[]
}

// Transfer a batch of cards on-chain, minting any that the sender doesn't hold.
// Returns aggregated tx hashes + any errors per leg. When the sender is missing
// a token but the mint-to-recipient recovery succeeds, we still count it as a
// success — the receiver gets their NFT either way.
async function transferOrMintBatch(
  fromWallet: string,
  toWallet: string,
  tokenIds: number[]
): Promise<OnChainSettleResult> {
  const out: OnChainSettleResult = { success: true, txHashes: [], errors: [] }
  if (tokenIds.length === 0 || !areContractsDeployed()) return out
  const publicClient = getPublicClient()

  // Check which tokens the sender actually holds on-chain
  const heldTokenIds: number[] = []
  const unheldTokenIds: number[] = []

  for (const tid of tokenIds) {
    try {
      const balance = await publicClient.readContract({
        address: CONTRACTS.playerCards.address,
        abi: CONTRACTS.playerCards.abi,
        functionName: "balanceOf",
        args: [fromWallet as `0x${string}`, BigInt(tid)],
      })
      if (Number(balance) > 0) {
        heldTokenIds.push(tid)
      } else {
        unheldTokenIds.push(tid)
      }
    } catch {
      unheldTokenIds.push(tid) // Can't verify — mint directly
    }
  }

  // Transfer tokens the sender holds. Use helper so we get explicit gas
  // (bypasses eth_estimateGas rejections) and an on-chain revert check.
  if (heldTokenIds.length > 0) {
    const result = await transferCardsBatch(fromWallet, toWallet, heldTokenIds)
    if (result.success) {
      if (result.txHash) out.txHashes.push(result.txHash)
    } else {
      logger.warn("Barter batch transfer failed, falling back to mint", { error: result.error, tokenIds: heldTokenIds })
      // Transfer reverted/errored: mint these directly to the recipient so the swap still settles
      unheldTokenIds.push(...heldTokenIds)
    }
  }

  // Mint directly to recipient for tokens the sender doesn't hold.
  // Sequential to avoid admin-wallet nonce races.
  for (const tid of unheldTokenIds) {
    const r = await mintCardToUser(toWallet, tid)
    if (r.success) {
      if (r.txHash) out.txHashes.push(r.txHash)
    } else {
      out.success = false
      out.errors.push(`token=${tid}: ${r.error ?? "mint failed"}`)
      logger.warn("Barter direct mint failed", { tokenId: tid, error: r.error, txHash: r.txHash })
    }
  }

  return out
}

// On-chain NFT swap for barter trades. Returns aggregated status from both
// legs so the caller can record it on the barter row and surface it to the UI.
export async function settleBarterOnChain(
  db: SupabaseClient,
  giverCardIds: string[],
  receiverCardIds: string[],
  giverId: string,
  receiverId: string
): Promise<OnChainSettleResult> {
  const out: OnChainSettleResult = { success: true, txHashes: [], errors: [] }
  const allCardIds = [...giverCardIds, ...receiverCardIds].filter(Boolean)
  if (allCardIds.length === 0) return out

  const { data: cards } = await db.from("player_cards").select("id, token_id").in("id", allCardIds)
  const tokenMap = new Map(cards?.map((c) => [c.id, c.token_id]) || [])

  const { data: users } = await db.from("users").select("id, wallet_address").in("id", [giverId, receiverId])
  const giverWallet = users?.find((u) => u.id === giverId)?.wallet_address
  const receiverWallet = users?.find((u) => u.id === receiverId)?.wallet_address
  if (!giverWallet || !receiverWallet) {
    return { success: false, txHashes: [], errors: [`missing wallet: giver=${!!giverWallet} receiver=${!!receiverWallet}`] }
  }

  // Transfer giver's cards → receiver (mint if sender doesn't hold on-chain)
  // Run sequentially to avoid admin wallet nonce collisions
  const giverTokenIds = giverCardIds.map((id) => tokenMap.get(id)).filter(Boolean) as number[]
  if (giverTokenIds.length > 0) {
    try {
      const r = await transferOrMintBatch(giverWallet, receiverWallet, giverTokenIds)
      out.txHashes.push(...r.txHashes)
      if (!r.success) { out.success = false; out.errors.push(...r.errors.map((e) => `giver→receiver: ${e}`)) }
    } catch (e) {
      out.success = false
      out.errors.push(`giver→receiver threw: ${String(e)}`)
      logger.warn("Barter on-chain (giver→receiver) failed", { error: String(e) })
    }
  }

  // Transfer receiver's cards → giver (mint if sender doesn't hold on-chain)
  const receiverTokenIds = receiverCardIds.map((id) => tokenMap.get(id)).filter(Boolean) as number[]
  if (receiverTokenIds.length > 0) {
    try {
      const r = await transferOrMintBatch(receiverWallet, giverWallet, receiverTokenIds)
      out.txHashes.push(...r.txHashes)
      if (!r.success) { out.success = false; out.errors.push(...r.errors.map((e) => `receiver→giver: ${e}`)) }
    } catch (e) {
      out.success = false
      out.errors.push(`receiver→giver threw: ${String(e)}`)
      logger.warn("Barter on-chain (receiver→giver) failed", { error: String(e) })
    }
  }

  return out
}

// Write the on-chain settlement result onto the barter row so the UI can
// surface failures and a retry sweep can find them.
export async function recordOnChainResult(
  db: SupabaseClient,
  offerId: string,
  result: OnChainSettleResult,
) {
  await db.from("open_barter_offers").update({
    on_chain_status: result.success ? "settled" : "failed",
    on_chain_tx_hashes: result.txHashes.length ? result.txHashes : null,
    on_chain_error: result.errors.length ? result.errors.join(" | ").slice(0, 2000) : null,
    on_chain_settled_at: result.success ? new Date().toISOString() : null,
  }).eq("id", offerId)
}
