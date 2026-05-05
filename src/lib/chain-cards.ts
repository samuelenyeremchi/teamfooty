// ERC-1155 player card operations.
//
// All admin-key driven: the platform wallet executes adminTransfer /
// adminMint / adminBatchTransfer on behalf of users so the UX hides
// gas + signing entirely. Single-tx fast paths (mintPack) fall back
// to per-card auto-register-then-mint loops if the contract rejects
// the batch (token not registered, hasClaimed already true, etc.).
//
// decodeTransferRevert is the bridge between viem's "status: reverted"
// receipt (no reason) and a useful error string — it re-runs the call
// via eth_call so viem can decode the revert data against the ABI's
// custom errors (OZ ERC-1155 ones in particular). Used only by
// transferCard since that's where users report "trade silently
// failed" most often.

import { BaseError, ContractFunctionRevertedError } from "viem"
import { getAdminAddress, getAdminWalletClient, getPublicClient, runOnAdminWallet } from "./chain"
import { CONTRACTS, areContractsDeployed } from "./contracts"
import { logger } from "./logger"

/** Transfer a player card NFT between wallets (marketplace/barter trade) */
export async function transferCard(
  fromAddress: string,
  toAddress: string,
  tokenId: number
): Promise<{ success: boolean; txHash?: string; error?: string }> {
  if (!areContractsDeployed()) return { success: false, error: "Cards contract not deployed" }
  const client = getAdminWalletClient()
  if (!client) return { success: false, error: "ADMIN_PRIVATE_KEY not configured" }
  if (!fromAddress?.startsWith("0x") || !toAddress?.startsWith("0x")) return { success: false, error: "Invalid wallet address" }

  try {
    // Explicit gas limit bypasses eth_estimateGas simulation which can reject
    // valid transactions due to stale state or receiver callback issues
    const txHash = await runOnAdminWallet("transferCard", () =>
      client.writeContract({
        address: CONTRACTS.playerCards.address,
        abi: CONTRACTS.playerCards.abi,
        functionName: "adminTransfer",
        args: [fromAddress as `0x${string}`, toAddress as `0x${string}`, BigInt(tokenId), BigInt(1)],
        gas: BigInt(200_000),
      })
    )
    const publicClient = getPublicClient()
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash })
    if (receipt.status === "reverted") {
      const reason = await decodeTransferRevert(publicClient, {
        from: fromAddress, to: toAddress, tokenId,
      })
      return { success: false, txHash, error: `Reverted on-chain: ${reason} (tx: ${txHash})` }
    }
    return { success: true, txHash }
  } catch (err) {
    logger.error("transferCard failed", { error: err instanceof Error ? err.message : String(err), tokenId })
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * When adminTransfer reverts, the receipt just says `status: "reverted"` —
 * it doesn't include the reason. Re-run the call via eth_call so viem can
 * decode the revert data against the ABI (which includes OZ's ERC-1155 custom
 * errors, declared in contracts.ts).
 *
 * We simulate at HEAD rather than pinning to the reverted block: public Base
 * Sepolia RPC nodes are load-balanced and frequently respond with "Requested
 * resource not found" for archive-style block-number queries. If HEAD now
 * succeeds, the on-chain state has changed since the original revert — which
 * is itself useful information (race/RPC lag).
 *
 * Error extraction walks the viem error chain for ContractFunctionRevertedError.
 * That carries the decoded error name+args (when the 4-byte selector matches
 * our ABI) or the raw hex (when it doesn't). Parsing message strings is
 * fragile; this is the supported path.
 */
async function decodeTransferRevert(
  publicClient: ReturnType<typeof getPublicClient>,
  params: { from: string; to: string; tokenId: number },
): Promise<string> {
  const adminAddr = getAdminAddress() as `0x${string}` | null
  try {
    await publicClient.simulateContract({
      address: CONTRACTS.playerCards.address,
      abi: CONTRACTS.playerCards.abi,
      functionName: "adminTransfer",
      args: [params.from as `0x${string}`, params.to as `0x${string}`, BigInt(params.tokenId), BigInt(1)],
      account: adminAddr ?? undefined,
    })
    // Latest succeeds → state has changed since the failed tx mined.
    return "would now succeed (state moved between mining and decode — likely RPC inconsistency)"
  } catch (e) {
    return extractRevertReason(e)
  }
}

function extractRevertReason(e: unknown): string {
  if (!(e instanceof BaseError)) {
    return e instanceof Error ? e.message.slice(0, 280) : String(e).slice(0, 280)
  }
  const reverted = e.walk((err) => err instanceof ContractFunctionRevertedError)
  if (reverted instanceof ContractFunctionRevertedError) {
    // ABI-decoded custom error (best case)
    const name = reverted.data?.errorName
    if (name) {
      const args = reverted.data?.args
      const argStr = Array.isArray(args) && args.length > 0
        ? `(${args.map((a) => typeof a === "bigint" ? a.toString() : String(a)).join(", ")})`
        : ""
      return `${name}${argStr}`
    }
    // No name match — include raw hex + 4-byte selector so we can look it up
    if (reverted.raw) return `undecoded revert selector=${reverted.signature ?? reverted.raw.slice(0, 10)} data=${reverted.raw}`
    if (reverted.reason) return reverted.reason.slice(0, 280)
  }
  // Fall back to viem's short human-readable message
  return (e.shortMessage || e.message.split("\n")[0] || "revert with no decoded reason").slice(0, 280)
}

/**
 * Mint a single card to a wallet, with auto-register fallback.
 * Always uses explicit gas (bypasses estimateGas) and checks receipt.status.
 */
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
        functionName: "adminMint",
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
          functionName: "adminMint",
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
    // mintPack throws if hasClaimed[to] already true, or any token isn't registered.
    // Fall through to per-card path which auto-registers.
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

/** Transfer multiple cards between wallets (barter swap) */
export async function transferCardsBatch(
  fromAddress: string,
  toAddress: string,
  tokenIds: number[]
): Promise<{ success: boolean; txHash?: string; error?: string }> {
  if (!areContractsDeployed()) return { success: false, error: "Cards contract not deployed" }
  const client = getAdminWalletClient()
  if (!client) return { success: false, error: "ADMIN_PRIVATE_KEY not configured" }
  if (!fromAddress?.startsWith("0x") || !toAddress?.startsWith("0x")) return { success: false, error: "Invalid wallet address" }

  try {
    const txHash = await runOnAdminWallet("transferCardsBatch", () =>
      client.writeContract({
        address: CONTRACTS.playerCards.address,
        abi: CONTRACTS.playerCards.abi,
        functionName: "adminBatchTransfer",
        args: [
          fromAddress as `0x${string}`,
          toAddress as `0x${string}`,
          tokenIds.map(BigInt),
          tokenIds.map(() => BigInt(1)), // 1 copy each
        ],
        gas: BigInt(200_000 + tokenIds.length * 50_000),
      })
    )
    // Wait for tx to be mined to avoid nonce collisions on subsequent calls
    const publicClient = getPublicClient()
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash })
    if (receipt.status === "reverted") return { success: false, txHash, error: "Transaction reverted on-chain" }
    return { success: true, txHash }
  } catch (err) {
    logger.error("transferCardsBatch failed", { error: err instanceof Error ? err.message : String(err) })
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}
