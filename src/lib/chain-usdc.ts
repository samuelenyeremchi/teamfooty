// USDG transfer helpers.
//
// USDG is Paxos-issued and natively deployed on Robinhood Chain. We do
// not control it: there is no mint, no burn, no admin escape hatch.
// That is a deliberate consequence of settling in a real asset rather
// than a token we issue — the pre-pivot MockUSDC had `mint` and
// `adminTransfer`, and both are gone.
//
// ⚠ TRANSITIONAL. `transferUsdg` below still calls `adminTransfer`,
// which USDG does not implement. It cannot work against real USDG and
// is retained only so the marketplace settlement path keeps compiling
// while the escrow contract is built. Every caller is on the list to
// move onto escrow — see docs/REBUILD_S2627.md, "the chain is
// currently a shadow". Do not deploy the marketplace against mainnet
// USDG until that swap has happened.

import { getAdminWalletClient, getPublicClient, runOnAdminWallet } from "./chain"
import { CONTRACTS, isUsdgConfigured } from "./contracts"
import { logger } from "./logger"

/** Transfer USDG between users (marketplace trade settlement).
 *
 *  By default this waits for the transaction to be mined so subsequent
 *  calls in the same request don't race the admin wallet's nonce. Pass
 *  `noWait: true` for fire-and-forget legs (e.g. marketplace fee legs)
 *  where the request handler cannot afford another few seconds per
 *  receipt. Three sequential receipt-waits push the marketplace POST
 *  past Vercel's maxDuration window — Vercel responds with a non-JSON
 *  error page, the client `res.json()` throws, and the user sees a
 *  cryptic SyntaxError. Skipping the receipt wait on the fee legs
 *  trades trade settlement strictness for predictable response times.
 *
 *  Best practice: noWait is ONLY safe when the next legs of the same
 *  request don't depend on this leg's outcome. Fee legs are
 *  independent — failure means the buyer keeps the fee USDG and an
 *  admin reconciles later from the trades table.
 */
export async function transferUsdg(
  fromAddress: string,
  toAddress: string,
  amount: number,
  options: { noWait?: boolean } = {},
): Promise<{ success: boolean; txHash?: string; error?: string }> {
  if (!isUsdgConfigured()) return { success: false, error: "USDG contract address not configured" }
  const client = getAdminWalletClient()
  if (!client) return { success: false, error: "ADMIN_PRIVATE_KEY not configured" }
  if (!fromAddress?.startsWith("0x") || !toAddress?.startsWith("0x")) return { success: false, error: "Invalid wallet address" }

  try {
    const tokenAmount = BigInt(Math.round(amount * 1_000_000))

    const txHash = await runOnAdminWallet("transferUsdg", () =>
      client.writeContract({
        address: CONTRACTS.usdg.address,
        abi: CONTRACTS.usdg.abi,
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
    logger.error("transferUsdg failed", { error: err instanceof Error ? err.message : String(err) })
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}
