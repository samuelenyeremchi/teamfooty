// MockUSDC operations.
//
// On Base Sepolia we use a custom MockUSDC contract whose `adminTransfer`
// path lets the platform wallet move tokens between any two addresses
// without per-user approvals — the testnet shortcut. In S26/27 with real
// USDC, transfers will switch to pull-style transfers off of buyer
// approvals against the pool + treasury.

import { getAdminWalletClient, getPublicClient, runOnAdminWallet } from "./chain"
import { CONTRACTS, isMockUsdcDeployed } from "./contracts"
import { logger } from "./logger"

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
