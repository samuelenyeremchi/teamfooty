// Proving that a USDG payment actually happened.
//
// Packs are sold, not given away. The buyer pays from their own wallet
// — there is no custody and no privileged role on USDG, so the server
// cannot pull funds — which means the flow is necessarily:
//
//   1. server issues a quote and reserves the purchase
//   2. buyer sends USDG to the treasury from their wallet
//   3. buyer hands the server a transaction hash
//   4. server verifies that hash on-chain, then mints
//
// Step 4 is this file, and it is the only thing standing between the
// pack economy and free packs. Everything a client tells us at step 3
// is a claim: the hash, the amount, who sent it. All of it is checked
// against the receipt.
//
// ── What gets checked, and what each check stops ──
//
//   receipt exists + status success   a reverted or pending tx
//   log emitted by the USDG contract  a payment in some worthless token
//   recipient is the treasury         paying yourself
//   sender is the buyer's wallet      replaying someone else's payment
//   amount ≥ the quoted price         paying a cent for a five-dollar pack
//   hash not already spent            one payment, many packs
//
// The last one can't live here — it's a uniqueness constraint in the
// database (migration 076). The rest can, and they're pure functions
// over the receipt so they can be tested without a chain.

import { getAddress, parseAbiItem, decodeEventLog, type Log } from "viem"
import { CONTRACTS, ACTIVE_CHAIN } from "./contracts"
import { getPublicClient } from "./chain"
import { logger } from "./logger"

/** `Transfer(address indexed from, address indexed to, uint256 value)` */
export const ERC20_TRANSFER_EVENT = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)",
)

/** Where pack payments are sent. */
export function getTreasuryAddress(): `0x${string}` | null {
  const raw = process.env.NEXT_PUBLIC_TREASURY_ADDRESS ?? process.env.TREASURY_ADDRESS
  if (!raw || !/^0x[0-9a-fA-F]{40}$/.test(raw)) return null
  const checksummed = getAddress(raw)
  if (checksummed === "0x0000000000000000000000000000000000000000") return null
  return checksummed
}

/** Are packs sellable? Both the token and the destination have to be
 *  configured, or a "purchase" is an unverifiable claim. */
export function isPaymentConfigured(): boolean {
  return (
    getTreasuryAddress() !== null &&
    CONTRACTS.usdg.address !== "0x0000000000000000000000000000000000000000"
  )
}

/**
 * A price in USDG, as on-chain units.
 *
 * Built with integer arithmetic rather than `parseUnits(String(n))`,
 * because a price like 0.1 + 0.2 arriving as 0.30000000000000004 would
 * round into a unit the buyer can't produce, and every purchase at
 * that price would fail verification.
 */
export function usdgToUnits(price: number, decimals: number = CONTRACTS.usdg.decimals): bigint {
  if (!Number.isFinite(price) || price < 0) throw new Error(`Invalid USDG price: ${price}`)
  // Two decimal places is the granularity prices are quoted at; the
  // rest of the scaling is exact integer multiplication.
  const cents = BigInt(Math.round(price * 100))
  if (decimals < 2) return cents / BigInt(10 ** (2 - decimals))
  return cents * BigInt(10) ** BigInt(decimals - 2)
}

/** Units back to a display number. Lossy by design — for logs and UI,
 *  never for comparisons. */
export function unitsToUsdg(units: bigint, decimals: number = CONTRACTS.usdg.decimals): number {
  return Number(units) / 10 ** decimals
}

export interface TransferLogLike {
  address: string
  topics: readonly string[]
  data: string
}

export interface TransferSumOptions {
  /** Only count logs emitted by this contract. */
  token: string
  /** Only count transfers to this address. */
  to: string
  /** When set, only count transfers from this address. */
  from?: string
}

function sameAddress(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false
  return a.toLowerCase() === b.toLowerCase()
}

/**
 * Total value transferred to `to` by `token` in one transaction.
 *
 * Summed rather than "find the first matching log", because a single
 * transaction can legitimately contain several transfers — a router
 * splitting a payment, a batched call. Taking the first would
 * under-count a valid payment; taking the largest would let a buyer
 * pad the transaction with a large transfer to somebody else.
 *
 * Logs that aren't ERC-20 Transfers, or aren't from the token we
 * asked about, are skipped rather than failing the whole check. A
 * transaction that also does something else is not a problem; it just
 * doesn't count toward the total.
 */
export function sumTransfersTo(
  logs: readonly TransferLogLike[],
  { token, to, from }: TransferSumOptions,
): bigint {
  let total = 0n

  for (const log of logs) {
    if (!sameAddress(log.address, token)) continue
    try {
      const decoded = decodeEventLog({
        abi: [ERC20_TRANSFER_EVENT],
        data: log.data as `0x${string}`,
        topics: log.topics as [`0x${string}`, ...`0x${string}`[]],
      })
      if (decoded.eventName !== "Transfer") continue
      const args = decoded.args as unknown as { from: string; to: string; value: bigint }
      if (!sameAddress(args.to, to)) continue
      if (from && !sameAddress(args.from, from)) continue
      total += args.value
    } catch {
      // Not a Transfer, or a Transfer-shaped event with different
      // indexing. Either way it isn't the payment.
      continue
    }
  }

  return total
}

export type PaymentFailureReason =
  | "not_configured"
  | "no_receipt"
  | "reverted"
  | "wrong_sender"
  | "underpaid"
  | "rpc_error"

export interface PaymentVerification {
  ok: boolean
  reason?: PaymentFailureReason
  /** How much USDG actually reached the treasury from the buyer. */
  paidUnits: bigint
  requiredUnits: bigint
  blockNumber?: bigint
  /** Human-readable, safe to show the buyer. */
  message?: string
}

export interface VerifyPaymentArgs {
  txHash: string
  /** The buyer's wallet, from the database — never from the request. */
  expectedFrom: string
  /** Price in USDG. */
  priceUsdg: number
  /** Blocks to wait for before accepting. One is the chain's own
   *  inclusion; more is protection against a reorg undoing the payment
   *  after the cards are minted. */
  confirmations?: number
}

/**
 * Check that `txHash` really paid for this purchase.
 *
 * Reads the receipt rather than the transaction: a transaction exists
 * the moment it is broadcast and says nothing about whether it
 * succeeded. The receipt's logs are the only evidence that value moved.
 *
 * `expectedFrom` must come from the database. Taking it from the
 * request would let anyone claim a pack by quoting a stranger's
 * payment hash — the one attack this whole flow exists to prevent, and
 * the reason the transaction's own `from` is checked as well as the
 * Transfer event's.
 */
export async function verifyUsdgPayment({
  txHash,
  expectedFrom,
  priceUsdg,
  confirmations = 1,
}: VerifyPaymentArgs): Promise<PaymentVerification> {
  const requiredUnits = usdgToUnits(priceUsdg)
  const treasury = getTreasuryAddress()

  if (!treasury || !isPaymentConfigured()) {
    return {
      ok: false,
      reason: "not_configured",
      paidUnits: 0n,
      requiredUnits,
      message: "Payments are not configured on this deployment.",
    }
  }

  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
    return {
      ok: false,
      reason: "no_receipt",
      paidUnits: 0n,
      requiredUnits,
      message: "That is not a transaction hash.",
    }
  }

  const client = getPublicClient()
  if (!client) {
    return {
      ok: false,
      reason: "not_configured",
      paidUnits: 0n,
      requiredUnits,
      message: "Chain access is not configured on this deployment.",
    }
  }

  let receipt: Awaited<ReturnType<NonNullable<typeof client>["getTransactionReceipt"]>>
  try {
    receipt = await client.waitForTransactionReceipt({
      hash: txHash as `0x${string}`,
      confirmations,
      timeout: 60_000,
    })
  } catch (err) {
    // Genuinely unknown: either not mined yet, or the node can't see
    // it. Both are retryable by the buyer, so neither burns the
    // purchase — the caller leaves the row pending.
    logger.info("payment verification: no receipt", {
      txHash,
      chainId: ACTIVE_CHAIN.id,
      error: String(err),
    })
    return {
      ok: false,
      reason: "no_receipt",
      paidUnits: 0n,
      requiredUnits,
      message: "That transaction hasn't confirmed yet. Try again in a moment.",
    }
  }

  if (receipt.status !== "success") {
    return {
      ok: false,
      reason: "reverted",
      paidUnits: 0n,
      requiredUnits,
      blockNumber: receipt.blockNumber,
      message: "That transaction reverted — no payment was made.",
    }
  }

  // The transaction's own sender, independent of the Transfer event.
  // A contract could emit a Transfer log claiming any `from`; the
  // receipt's `from` cannot be forged.
  if (!sameAddress(receipt.from, expectedFrom)) {
    logger.warn("payment verification: sender mismatch", {
      txHash,
      receiptFrom: receipt.from,
      expectedFrom,
    })
    return {
      ok: false,
      reason: "wrong_sender",
      paidUnits: 0n,
      requiredUnits,
      blockNumber: receipt.blockNumber,
      message: "That payment was sent from a different wallet.",
    }
  }

  const paidUnits = sumTransfersTo(receipt.logs as unknown as TransferLogLike[], {
    token: CONTRACTS.usdg.address,
    to: treasury,
    from: expectedFrom,
  })

  if (paidUnits < requiredUnits) {
    return {
      ok: false,
      reason: "underpaid",
      paidUnits,
      requiredUnits,
      blockNumber: receipt.blockNumber,
      message: `That transaction paid ${unitsToUsdg(paidUnits)} USDG; this pack costs ${priceUsdg}.`,
    }
  }

  return { ok: true, paidUnits, requiredUnits, blockNumber: receipt.blockNumber }
}

/** Re-export so API routes don't need to reach into contracts.ts for
 *  the address a client has to pay. */
export function getPaymentTarget(): {
  treasury: `0x${string}` | null
  token: `0x${string}`
  decimals: number
  chainId: number
} {
  return {
    treasury: getTreasuryAddress(),
    token: CONTRACTS.usdg.address,
    decimals: CONTRACTS.usdg.decimals,
    chainId: ACTIVE_CHAIN.id,
  }
}

export type { Log }
