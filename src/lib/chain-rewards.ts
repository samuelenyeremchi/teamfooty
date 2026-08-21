// TeamFootyRewardsPool operations.
//
// The rewards pool holds the pool slice of every trade — 90% of the
// 10% marketplace fee, so 9% of trade value.
// Its on-chain semantics:
//   - Marketplace funds it via direct ERC-20 transfer (we use
//     transferMockUsdc to the pool address, no `notifyDeposit` call
//     needed — the pool just sees its
//     balanceOf increase).
//   - Owner publishes per-cycle settlements (`settleCycle`) which
//     snapshot the balance, allocate per-comp, transfer the platform
//     overflow slice, and store merkle roots.
//   - Anyone can call `claim(claimant, ...)` on behalf of an entitled
//     user. The worker uses this to auto-drop USDG earnings; users can
//     also self-claim from their wallet.
//   - Owner sweeps unclaimed remainders after the 90-day delay.

import { BaseError } from "viem"
import { getAdminAddress, getAdminWalletClient, getPublicClient, runOnAdminWallet } from "./chain"
import { CONTRACTS, isRewardsPoolDeployed } from "./contracts"
import { logger } from "./logger"

/** USD amount → 6-decimal token units (BigInt). */
function toUsdcUnits(amount: number): bigint {
  return BigInt(Math.round(amount * 1_000_000))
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

/** Live pool balance, returned as a whole-token USDG amount. */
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

/** Read a per-comp alloc tuple. Returns whole USDG for amount/paidOut. */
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
