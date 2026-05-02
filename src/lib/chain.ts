// Shared on-chain utilities for server-side API routes
// Uses admin wallet to execute transactions on Base Sepolia

import { createWalletClient, createPublicClient, http, BaseError, ContractFunctionRevertedError } from "viem"
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts"
import { nonceManager as viemNonceManager } from "viem/nonce"
import { CONTRACTS, BASE_SEPOLIA, isMockUsdcDeployed, areContractsDeployed, isRewardsPoolDeployed } from "./contracts"
import { logger } from "./logger"

function getAdminKey(): `0x${string}` | null {
  const key = process.env.ADMIN_PRIVATE_KEY
  if (!key) return null
  return key.startsWith("0x") ? (key as `0x${string}`) : (`0x${key}` as `0x${string}`)
}

// Cache the admin account at module scope so viem's nonceManager preserves
// state across concurrent requests inside the same serverless instance.
// Without this, every getAdminWalletClient() call would build a fresh account
// with no nonce history, and two parallel requests would both fetch the same
// nonce via eth_getTransactionCount → "replacement transaction underpriced".
let _adminAccount: PrivateKeyAccount | null = null
function getAdminAccount(): PrivateKeyAccount | null {
  if (_adminAccount) return _adminAccount
  const key = getAdminKey()
  if (!key) return null
  _adminAccount = privateKeyToAccount(key, { nonceManager: viemNonceManager })
  return _adminAccount
}

// ============================================
// Serial admin-wallet transaction queue
// ============================================
//
// Belt-and-braces over viem's per-account nonceManager. Even though
// the cached account has its own internal nonce mutex, stress tests
// have flagged "replacement transaction underpriced" / "nonce too
// low" under concurrent load (per STRESS_TESTING.md). This queue
// serializes every admin-wallet writeContract call through a single
// process-wide promise chain — the next submit waits for the prior
// one to broadcast before fetching its nonce.
//
// We wrap the SUBMIT only (writeContract), not the receipt wait:
// once a tx is in mempool, viem already has the next nonce queued;
// blocking the next submit on an unmined receipt would force every
// admin op to a ~5s critical path on Sepolia. Mempool conflicts
// (one of two concurrent submits racing for the same nonce) are
// what bite us, and serial submission eliminates that.
//
// A single failure doesn't poison the chain — the catch on `prev`
// lets subsequent tasks run regardless of upstream outcome.
//
// This is per-serverless-instance. Multiple Lambda instances each
// have their own queue; for true cross-instance correctness on
// mainnet we'd need a Redis lock or move to a dedicated tx relayer.
// For Sepolia + WC scale it's enough.

let _adminTxQueue: Promise<unknown> = Promise.resolve()
let _adminTxInflight = 0

export async function runOnAdminWallet<T>(
  label: string,
  fn: () => Promise<T>,
): Promise<T> {
  const prev = _adminTxQueue
  _adminTxInflight++
  let release!: () => void
  const done = new Promise<void>((r) => { release = r })
  _adminTxQueue = done
  try {
    await prev
  } catch {
    // Prior task's failure shouldn't block this one; chain continues.
  }
  if (_adminTxInflight > 3) {
    logger.info("admin-wallet queue: high depth", { inflight: _adminTxInflight, label })
  }
  try {
    return await fn()
  } finally {
    _adminTxInflight--
    release()
  }
}

export function getAdminWalletClient() {
  const account = getAdminAccount()
  if (!account) return null
  return createWalletClient({
    account,
    chain: BASE_SEPOLIA,
    transport: http(),
  })
}

/** Get the admin wallet address (deployer/fee recipient) */
export function getAdminAddress(): string | null {
  const account = getAdminAccount()
  return account?.address ?? null
}

export function getPublicClient() {
  return createPublicClient({
    chain: BASE_SEPOLIA,
    transport: http(),
  })
}

// ============================================
// MockUSDC operations
// ============================================

/** Mint MockUSDC to a user's wallet (faucet, rewards) */
export async function mintMockUsdc(
  toAddress: string,
  amount: number
): Promise<{ success: boolean; txHash?: string; error?: string }> {
  if (!isMockUsdcDeployed()) return { success: false, error: "MockUSDC contract not deployed" }
  const client = getAdminWalletClient()
  if (!client) return { success: false, error: "ADMIN_PRIVATE_KEY not configured" }
  if (!toAddress?.startsWith("0x")) return { success: false, error: "Invalid wallet address" }

  try {
    // Convert dollar amount to 6-decimal token amount (1 USDC = 1_000_000)
    const tokenAmount = BigInt(Math.round(amount * 1_000_000))

    const txHash = await runOnAdminWallet("mintMockUsdc", () =>
      client.writeContract({
        address: CONTRACTS.mockUsdc.address,
        abi: CONTRACTS.mockUsdc.abi,
        functionName: "mint",
        args: [toAddress as `0x${string}`, tokenAmount],
      })
    )
    const publicClient = getPublicClient()
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash })
    if (receipt.status === "reverted") return { success: false, txHash, error: "Transaction reverted on-chain" }
    return { success: true, txHash }
  } catch (err) {
    logger.error("mintMockUsdc failed", { error: err instanceof Error ? err.message : String(err) })
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Transfer MockUSDC between users (marketplace trade settlement).
 *
 *  By default this waits for the transaction to be mined so subsequent
 *  calls in the same request don't race the admin wallet's nonce. Pass
 *  `noWait: true` for fire-and-forget legs (e.g. marketplace fee legs)
 *  where the request handler can't afford another ~5s on Sepolia per
 *  receipt. Three sequential receipt-waits push the marketplace POST
 *  past Vercel's maxDuration window — Vercel responds with a non-JSON
 *  error page, the client `res.json()` throws, and the user sees a
 *  cryptic SyntaxError. Skipping the receipt wait on the fee legs
 *  trades trade settlement strictness for predictable response times.
 *
 *  Best practice: noWait is ONLY safe when the next legs of the same
 *  request don't depend on this leg's outcome. Fee legs are
 *  independent — failure means the buyer keeps the fee USDC and an
 *  admin reconciles later from the trades table.
 */
export async function transferMockUsdc(
  fromAddress: string,
  toAddress: string,
  amount: number,
  options: { noWait?: boolean } = {},
): Promise<{ success: boolean; txHash?: string; error?: string }> {
  if (!isMockUsdcDeployed()) return { success: false, error: "MockUSDC contract not deployed" }
  const client = getAdminWalletClient()
  if (!client) return { success: false, error: "ADMIN_PRIVATE_KEY not configured" }
  if (!fromAddress?.startsWith("0x") || !toAddress?.startsWith("0x")) return { success: false, error: "Invalid wallet address" }

  try {
    const tokenAmount = BigInt(Math.round(amount * 1_000_000))

    const txHash = await runOnAdminWallet("transferMockUsdc", () =>
      client.writeContract({
        address: CONTRACTS.mockUsdc.address,
        abi: CONTRACTS.mockUsdc.abi,
        functionName: "adminTransfer",
        args: [fromAddress as `0x${string}`, toAddress as `0x${string}`, tokenAmount],
      })
    )

    if (options.noWait) {
      // Submitted to mempool, return immediately. Caller is responsible
      // for any reconciliation if the tx never lands.
      return { success: true, txHash }
    }

    // Wait for tx to be mined to avoid nonce collisions on subsequent calls
    const publicClient = getPublicClient()
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash })
    if (receipt.status === "reverted") return { success: false, txHash, error: "Transaction reverted on-chain" }
    return { success: true, txHash }
  } catch (err) {
    logger.error("transferMockUsdc failed", { error: err instanceof Error ? err.message : String(err) })
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Burn MockUSDC from a user (fee deduction) */
export async function burnMockUsdc(
  fromAddress: string,
  amount: number
): Promise<{ success: boolean; txHash?: string; error?: string }> {
  if (!isMockUsdcDeployed()) return { success: false, error: "MockUSDC contract not deployed" }
  const client = getAdminWalletClient()
  if (!client) return { success: false, error: "ADMIN_PRIVATE_KEY not configured" }
  if (!fromAddress?.startsWith("0x")) return { success: false, error: "Invalid wallet address" }

  try {
    const tokenAmount = BigInt(Math.round(amount * 1_000_000))

    const txHash = await runOnAdminWallet("burnMockUsdc", () =>
      client.writeContract({
        address: CONTRACTS.mockUsdc.address,
        abi: CONTRACTS.mockUsdc.abi,
        functionName: "burnFrom",
        args: [fromAddress as `0x${string}`, tokenAmount],
      })
    )
    // Wait for tx to be mined to avoid nonce collisions on subsequent calls
    const publicClient = getPublicClient()
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash })
    if (receipt.status === "reverted") return { success: false, txHash, error: "Transaction reverted on-chain" }
    return { success: true, txHash }
  } catch (err) {
    logger.error("burnMockUsdc failed", { error: err instanceof Error ? err.message : String(err) })
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Simulate a `claim()` call without broadcasting. Returns
 * `{ ok: true }` if the call would succeed, otherwise `{ ok: false,
 * reason }` with the decoded revert string. Used by the payout worker
 * to short-circuit doomed claims (stale proof after amendRoot, alloc
 * already swept, user already claimed, etc.) before burning admin
 * gas on a guaranteed revert.
 */
export async function simulateClaim(
  claimant: string,
  cycleId: `0x${string}`,
  compId: `0x${string}`,
  cumulativeUsdc: number,
  proof: `0x${string}`[],
): Promise<{ ok: boolean; reason?: string }> {
  if (!isRewardsPoolDeployed()) return { ok: false, reason: "RewardsPool not deployed" }
  if (!claimant?.startsWith("0x")) return { ok: false, reason: "Invalid claimant address" }
  if (cumulativeUsdc <= 0) return { ok: false, reason: "cumulative must be positive" }

  try {
    const cumulative = toUsdcUnits(cumulativeUsdc)
    const publicClient = getPublicClient()
    const adminAddr = getAdminAddress() as `0x${string}` | null
    await publicClient.simulateContract({
      address: CONTRACTS.rewardsPool.address,
      abi: CONTRACTS.rewardsPool.abi,
      functionName: "claim",
      args: [claimant as `0x${string}`, cycleId, compId, cumulative, proof],
      account: adminAddr ?? undefined,
    })
    return { ok: true }
  } catch (err) {
    // viem decodes revert into `shortMessage`; fall back to `message`.
    const reason = err instanceof BaseError
      ? (err.shortMessage || err.message.split("\n")[0]).slice(0, 280)
      : err instanceof Error ? err.message.slice(0, 280) : String(err).slice(0, 280)
    return { ok: false, reason }
  }
}

// ============================================
// ERC-1155 Player Card operations
// ============================================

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

// ============================================
// TeamFootyRewardsPool operations
// ============================================
//
// The rewards pool holds the 5% rewards-fee slice of every trade.
// Its on-chain semantics:
//   - Marketplace funds it via direct ERC-20 transfer (we use
//     transferMockUsdc to the pool address, no `notifyDeposit` call
//     needed for the WC mock-USDC path — the pool just sees its
//     balanceOf increase).
//   - Owner publishes per-cycle settlements (`settleCycle`) which
//     snapshot the balance, allocate per-comp, transfer the platform
//     overflow slice, and store merkle roots.
//   - Anyone can call `claim(claimant, ...)` on behalf of an entitled
//     user. The worker uses this to auto-drop USDC earnings; users can
//     also self-claim from their wallet.
//   - Owner sweeps unclaimed remainders after the 90-day delay.

/** USD amount → 6-decimal token units (BigInt). */
function toUsdcUnits(amount: number): bigint {
  return BigInt(Math.round(amount * 1_000_000))
}

/**
 * Settle one cycle on the rewards pool. Snapshots the pool balance
 * at call time, allocates per-comp by basis-point shares, transfers
 * the platform overflow slice, and publishes one merkle root per
 * comp. sum(sharesBps) + platformShareBps must equal 10_000.
 *
 * @param cycleId            32-byte cycle identifier (e.g. keccak256("wc2026")).
 * @param compIds            32-byte comp identifiers, same order as sharesBps + roots.
 * @param sharesBps          Per-comp share in basis points (1bps = 0.01%).
 * @param roots              Merkle roots, one per comp.
 * @param platformShareBps   Bps routed to platformWallet immediately (no claim).
 * @param platformWallet     Recipient of the platform overflow slice.
 */
export async function settleRewardsCycle(
  cycleId: `0x${string}`,
  compIds: `0x${string}`[],
  sharesBps: number[],
  roots: `0x${string}`[],
  platformShareBps: number,
  platformWallet: string,
): Promise<{ success: boolean; txHash?: string; error?: string }> {
  if (!isRewardsPoolDeployed()) return { success: false, error: "RewardsPool not deployed" }
  const client = getAdminWalletClient()
  if (!client) return { success: false, error: "ADMIN_PRIVATE_KEY not configured" }
  if (!platformWallet?.startsWith("0x")) return { success: false, error: "Invalid platformWallet" }

  try {
    const txHash = await runOnAdminWallet("settleRewardsCycle", () =>
      client.writeContract({
        address: CONTRACTS.rewardsPool.address,
        abi: CONTRACTS.rewardsPool.abi,
        functionName: "settleCycle",
        args: [
          cycleId,
          compIds,
          sharesBps.map((b) => BigInt(b)),
          roots,
          BigInt(platformShareBps),
          platformWallet as `0x${string}`,
        ],
      })
    )
    const publicClient = getPublicClient()
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash })
    if (receipt.status === "reverted") return { success: false, txHash, error: "settleCycle reverted on-chain" }
    return { success: true, txHash }
  } catch (err) {
    logger.error("settleRewardsCycle failed", { error: err instanceof Error ? err.message : String(err) })
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Permissionless claim — pulls `cumulative - alreadyClaimed` for the
 * `claimant` address against the (cycleId, compId) merkle root. The
 * worker calls this with the proof we generated at settle time so
 * users get auto-dropped without signing.
 */
export async function claimRewardsOnBehalf(
  claimant: string,
  cycleId: `0x${string}`,
  compId: `0x${string}`,
  cumulativeUsdc: number,
  proof: `0x${string}`[],
): Promise<{ success: boolean; txHash?: string; error?: string }> {
  if (!isRewardsPoolDeployed()) return { success: false, error: "RewardsPool not deployed" }
  const client = getAdminWalletClient()
  if (!client) return { success: false, error: "ADMIN_PRIVATE_KEY not configured" }
  if (!claimant?.startsWith("0x")) return { success: false, error: "Invalid claimant address" }
  if (cumulativeUsdc <= 0) return { success: false, error: "cumulative must be positive" }

  try {
    const cumulative = toUsdcUnits(cumulativeUsdc)
    const txHash = await runOnAdminWallet("claimRewardsOnBehalf", () =>
      client.writeContract({
        address: CONTRACTS.rewardsPool.address,
        abi: CONTRACTS.rewardsPool.abi,
        functionName: "claim",
        args: [claimant as `0x${string}`, cycleId, compId, cumulative, proof],
      })
    )
    const publicClient = getPublicClient()
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash })
    if (receipt.status === "reverted") return { success: false, txHash, error: "claim reverted on-chain" }
    return { success: true, txHash }
  } catch (err) {
    logger.error("claimRewardsOnBehalf failed", { error: err instanceof Error ? err.message : String(err) })
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Sweep an alloc's unclaimed remainder back to `to`. Reverts on-chain
 * unless 90 days have elapsed since `settleCycle` for that (cycleId,
 * compId). Use only for dormant entitlements (users with no wallet).
 */
export async function sweepRewardsUnclaimed(
  cycleId: `0x${string}`,
  compId: `0x${string}`,
  to: string,
): Promise<{ success: boolean; txHash?: string; error?: string }> {
  if (!isRewardsPoolDeployed()) return { success: false, error: "RewardsPool not deployed" }
  const client = getAdminWalletClient()
  if (!client) return { success: false, error: "ADMIN_PRIVATE_KEY not configured" }
  if (!to?.startsWith("0x")) return { success: false, error: "Invalid recipient" }

  try {
    const txHash = await runOnAdminWallet("sweepRewardsUnclaimed", () =>
      client.writeContract({
        address: CONTRACTS.rewardsPool.address,
        abi: CONTRACTS.rewardsPool.abi,
        functionName: "sweepUnclaimed",
        args: [cycleId, compId, to as `0x${string}`],
      })
    )
    const publicClient = getPublicClient()
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash })
    if (receipt.status === "reverted") return { success: false, txHash, error: "sweepUnclaimed reverted on-chain" }
    return { success: true, txHash }
  } catch (err) {
    logger.error("sweepRewardsUnclaimed failed", { error: err instanceof Error ? err.message : String(err) })
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** View the live pool balance in USDC units (returns the dollar amount). */
export async function readRewardsPoolBalance(): Promise<number> {
  if (!isRewardsPoolDeployed()) return 0
  try {
    const publicClient = getPublicClient()
    const raw = await publicClient.readContract({
      address: CONTRACTS.rewardsPool.address,
      abi: CONTRACTS.rewardsPool.abi,
      functionName: "balance",
    })
    return Number(raw as bigint) / 1_000_000
  } catch (err) {
    logger.error("readRewardsPoolBalance failed", { error: err instanceof Error ? err.message : String(err) })
    return 0
  }
}

/** Read a per-comp alloc tuple. Returns USDC dollars for amount/paidOut. */
export async function readCompAlloc(
  cycleId: `0x${string}`,
  compId: `0x${string}`,
): Promise<{
  amount: number
  merkleRoot: `0x${string}`
  paidOut: number
  settledAt: number
  swept: boolean
} | null> {
  if (!isRewardsPoolDeployed()) return null
  try {
    const publicClient = getPublicClient()
    const tuple = await publicClient.readContract({
      address: CONTRACTS.rewardsPool.address,
      abi: CONTRACTS.rewardsPool.abi,
      functionName: "compAlloc",
      args: [cycleId, compId],
    }) as readonly [bigint, `0x${string}`, bigint, bigint, boolean]
    return {
      amount: Number(tuple[0]) / 1_000_000,
      merkleRoot: tuple[1],
      paidOut: Number(tuple[2]) / 1_000_000,
      settledAt: Number(tuple[3]),
      swept: tuple[4],
    }
  } catch (err) {
    logger.error("readCompAlloc failed", { error: err instanceof Error ? err.message : String(err) })
    return null
  }
}

// ============================================
// Card transfer / batch (existing)
// ============================================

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
