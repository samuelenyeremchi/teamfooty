// Shared on-chain utilities for server-side API routes
// Uses admin wallet to execute transactions on Base Sepolia

import { createWalletClient, createPublicClient, http } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { CONTRACTS, BASE_SEPOLIA, isMockUsdcDeployed } from "./contracts"
import { logger } from "./logger"

function getAdminKey(): `0x${string}` | null {
  const key = process.env.ADMIN_PRIVATE_KEY
  if (!key) return null
  return key.startsWith("0x") ? (key as `0x${string}`) : (`0x${key}` as `0x${string}`)
}

export function getAdminWalletClient() {
  const key = getAdminKey()
  if (!key) return null
  const account = privateKeyToAccount(key)
  return createWalletClient({
    account,
    chain: BASE_SEPOLIA,
    transport: http(),
  })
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

    const txHash = await client.writeContract({
      address: CONTRACTS.mockUsdc.address,
      abi: CONTRACTS.mockUsdc.abi,
      functionName: "mint",
      args: [toAddress as `0x${string}`, tokenAmount],
    })
    return { success: true, txHash }
  } catch (err) {
    logger.error("mintMockUsdc failed", { error: err instanceof Error ? err.message : String(err) })
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Transfer MockUSDC between users (marketplace trade settlement) */
export async function transferMockUsdc(
  fromAddress: string,
  toAddress: string,
  amount: number
): Promise<{ success: boolean; txHash?: string; error?: string }> {
  if (!isMockUsdcDeployed()) return { success: false, error: "MockUSDC contract not deployed" }
  const client = getAdminWalletClient()
  if (!client) return { success: false, error: "ADMIN_PRIVATE_KEY not configured" }
  if (!fromAddress?.startsWith("0x") || !toAddress?.startsWith("0x")) return { success: false, error: "Invalid wallet address" }

  try {
    const tokenAmount = BigInt(Math.round(amount * 1_000_000))

    const txHash = await client.writeContract({
      address: CONTRACTS.mockUsdc.address,
      abi: CONTRACTS.mockUsdc.abi,
      functionName: "adminTransfer",
      args: [fromAddress as `0x${string}`, toAddress as `0x${string}`, tokenAmount],
    })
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

    const txHash = await client.writeContract({
      address: CONTRACTS.mockUsdc.address,
      abi: CONTRACTS.mockUsdc.abi,
      functionName: "burnFrom",
      args: [fromAddress as `0x${string}`, tokenAmount],
    })
    return { success: true, txHash }
  } catch (err) {
    logger.error("burnMockUsdc failed", { error: err instanceof Error ? err.message : String(err) })
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}
