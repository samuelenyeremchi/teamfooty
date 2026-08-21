// ERC-1155 player card operations — minting only.
//
// Minting stays admin-key driven: the platform registers players and
// mints packs, bounded by the per-player supply caps the contract
// enforces.
//
// Card *movement* is not here any more. `transferCard` and
// `transferCardsBatch` called the cards contract's owner-only
// adminTransfer, which moved tokens out of any address without
// approval. That function is gone — a contract whose owner can seize
// any card is not something users with their own wallets should be
// asked to hold. Trades settle through TeamFootyMarket, where the
// seller approves the market and the swap is atomic; direct transfers
// are signed by the holder.

import { getAdminWalletClient, getPublicClient, runOnAdminWallet } from "./chain"
import { CONTRACTS, areContractsDeployed } from "./contracts"
import { logger } from "./logger"

export async function mintCardToUser(
  toWallet: string,
  tokenId: number,
  maxSupply: number = 10_000,
): Promise<{ success: boolean; txHash?: string; error?: string }> {
  if (!areContractsDeployed()) return { success: false, error: "Cards contract not deployed" }
  if (!toWallet?.startsWith("0x")) return { success: false, error: "Invalid wallet address" }
  const client = getAdminWalletClient()
  if (!client) return { success: false, error: "ADMIN_PRIVATE_KEY not configured" }
  const publicClient = getPublicClient()

  try {
    const txHash = await runOnAdminWallet("mintCardToUser", () =>
      client.writeContract({
        address: CONTRACTS.playerCards.address,
        abi: CONTRACTS.playerCards.abi,
        functionName: "mint",
        args: [toWallet as `0x${string}`, BigInt(tokenId), BigInt(1)],
        gas: BigInt(200_000),
      })
    )
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash })
    if (receipt.status === "success") return { success: true, txHash }
    return { success: false, txHash, error: `adminMint reverted on-chain (tx: ${txHash})` }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (!msg.includes("Player not registered")) {
      return { success: false, error: msg }
    }
    // Auto-register the player, then retry the mint
    try {
      const regHash = await runOnAdminWallet("registerPlayer", () =>
        client.writeContract({
          address: CONTRACTS.playerCards.address,
          abi: CONTRACTS.playerCards.abi,
          functionName: "registerPlayers",
          args: [[BigInt(tokenId)], [BigInt(maxSupply)]],
        })
      )
      const regReceipt = await publicClient.waitForTransactionReceipt({ hash: regHash })
      if (regReceipt.status !== "success") {
        return { success: false, txHash: regHash, error: `registerPlayers reverted (tx: ${regHash})` }
      }
      const retryHash = await runOnAdminWallet("mintCardToUser:retry", () =>
        client.writeContract({
          address: CONTRACTS.playerCards.address,
          abi: CONTRACTS.playerCards.abi,
          functionName: "mint",
          args: [toWallet as `0x${string}`, BigInt(tokenId), BigInt(1)],
          gas: BigInt(200_000),
        })
      )
      const retryReceipt = await publicClient.waitForTransactionReceipt({ hash: retryHash })
      if (retryReceipt.status === "success") return { success: true, txHash: retryHash }
      return { success: false, txHash: retryHash, error: `adminMint reverted after register (tx: ${retryHash})` }
    } catch (regErr) {
      return { success: false, error: regErr instanceof Error ? regErr.message : String(regErr) }
    }
  }
}

/**
 * Mint a pack of cards to a user. Uses contract's mintPack (single tx) when
 * possible; falls back to per-card adminMint when mintPack is unavailable
 * (already claimed, supply exhausted on one token, etc.).
 *
 * Always awaits receipts and reports per-token success so callers can decide
 * what to do with stragglers (queue retry vs. surface to user).
 */
export async function mintCardsForUser(
  toWallet: string,
  tokenIds: number[],
): Promise<{ success: boolean; minted: number; failed: number[]; txHashes: string[]; error?: string }> {
  if (tokenIds.length === 0) return { success: true, minted: 0, failed: [], txHashes: [] }
  if (!areContractsDeployed()) {
    return { success: false, minted: 0, failed: tokenIds, txHashes: [], error: "Cards contract not deployed" }
  }
  if (!toWallet?.startsWith("0x")) {
    return { success: false, minted: 0, failed: tokenIds, txHashes: [], error: "Invalid wallet address" }
  }
  const client = getAdminWalletClient()
  if (!client) {
    return { success: false, minted: 0, failed: tokenIds, txHashes: [], error: "ADMIN_PRIVATE_KEY not configured" }
  }
  const publicClient = getPublicClient()

  // Fast path: single mintPack tx for all 11 cards
  try {
    const txHash = await runOnAdminWallet("mintPack", () =>
      client.writeContract({
        address: CONTRACTS.playerCards.address,
        abi: CONTRACTS.playerCards.abi,
        functionName: "mintPack",
        args: [toWallet as `0x${string}`, tokenIds.map(BigInt)],
        gas: BigInt(120_000 + tokenIds.length * 70_000),
      })
    )
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash })
    if (receipt.status === "success") {
      return { success: true, minted: tokenIds.length, failed: [], txHashes: [txHash] }
    }
    logger.info("mintPack reverted, falling back to per-card mint", { txHash, count: tokenIds.length })
  } catch (e) {
    // mintPack reverts if any token isn't registered, if a player's
    // supply is exhausted, or if the contract is paused.
    //
    // It does NOT revert on a repeat buyer. The contract deliberately
    // has no per-address claim limit — once-per-account is a shop rule
    // enforced by a partial unique index in Postgres, because it is
    // policy that changes between seasons and an immutable contract is
    // the wrong place for it. An earlier version had `hasClaimed` and
    // this comment still described it.
    //
    // Fall through to the per-card path, which registers on demand.
    logger.info("mintPack threw, falling back to per-card mint", {
      error: e instanceof Error ? e.message : String(e),
    })
  }

  // Slow path: per-card adminMint with auto-register, sequential to avoid nonce races
  const txHashes: string[] = []
  const failed: number[] = []
  let minted = 0
  for (const tokenId of tokenIds) {
    const r = await mintCardToUser(toWallet, tokenId)
    if (r.success) {
      minted++
      if (r.txHash) txHashes.push(r.txHash)
    } else {
      failed.push(tokenId)
      logger.warn("mintCardsForUser: per-card mint failed", { tokenId, error: r.error, txHash: r.txHash })
    }
  }

  return {
    success: failed.length === 0,
    minted,
    failed,
    txHashes,
    error: failed.length > 0 ? `Minted ${minted}/${tokenIds.length}; failed tokens: ${failed.join(",")}` : undefined,
  }
}

