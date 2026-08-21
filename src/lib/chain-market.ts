// Proving that a marketplace sale happened.
//
// The marketplace used to settle database-first: the RPC moved
// ownership, then a backend job made the chain agree by calling
// owner-only `adminTransfer` on the cards contract. That function is
// gone — it could move anyone's cards without asking, which is not
// something users holding their own wallets can be expected to accept
// — and with it went the only way the server could move a card.
//
// So the order inverts. The buyer signs `TeamFootyMarket.buy`, which
// moves the card and splits the USDG in one transaction, and the
// database follows. That is strictly better than what it replaces:
// under the old scheme the DB could commit a trade the chain then
// refused, and the two would sit out of step until someone noticed.
// Now the chain is the event and the database is the record of it.
//
// ── What this file checks ──
//
// The client hands over a transaction hash. Everything else it says is
// a claim, so the `Sold` event is read off the receipt and compared:
//
//   emitted by the market contract   an event forged by another contract
//   listingId matches                paying for one card, claiming another
//   buyer is the authenticated user  claiming somebody else's purchase
//   seller and tokenId match the DB  a listing that drifted since it was read
//
// Spent-ness — one sale, one settlement — is a unique index on the
// trade row, not something the chain can answer. The same receipt is
// valid every time it is read.

import { decodeEventLog, parseAbiItem } from "viem"
import { CONTRACTS, ACTIVE_CHAIN } from "./contracts"
import { getPublicClient } from "./chain"
import { logger } from "./logger"
import type { TransferLogLike } from "./chain-payments"

export const MARKET_SOLD_EVENT = parseAbiItem(
  "event Sold(uint256 indexed listingId, address indexed seller, address indexed buyer, uint256 tokenId, uint256 amount, uint256 price, uint256 sellerProceeds, uint256 poolFee, uint256 treasuryFee)",
)

export const MARKET_LISTED_EVENT = parseAbiItem(
  "event Listed(uint256 indexed listingId, address indexed seller, uint256 indexed tokenId, uint256 amount, uint256 price)",
)

export interface MarketSale {
  listingId: bigint
  seller: string
  buyer: string
  tokenId: bigint
  amount: bigint
  price: bigint
  sellerProceeds: bigint
  poolFee: bigint
  treasuryFee: bigint
}

function sameAddress(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false
  return a.toLowerCase() === b.toLowerCase()
}

/** Is the market contract deployed and configured? */
export function isMarketDeployed(): boolean {
  return CONTRACTS.market.address !== "0x0000000000000000000000000000000000000000"
}

/**
 * Every `Sold` event the market emitted in one transaction.
 *
 * Pure over the logs so it can be tested without a chain. Logs from
 * other contracts are skipped rather than rejected — a transaction is
 * allowed to do more than one thing, and a `Sold`-shaped event emitted
 * by something that isn't the market is exactly the forgery the
 * address check exists to stop.
 */
export function parseSoldEvents(
  logs: readonly TransferLogLike[],
  marketAddress: string = CONTRACTS.market.address,
): MarketSale[] {
  const sales: MarketSale[] = []

  for (const log of logs) {
    if (!sameAddress(log.address, marketAddress)) continue
    try {
      const decoded = decodeEventLog({
        abi: [MARKET_SOLD_EVENT],
        data: log.data as `0x${string}`,
        topics: log.topics as [`0x${string}`, ...`0x${string}`[]],
      })
      if (decoded.eventName !== "Sold") continue
      sales.push(decoded.args as unknown as MarketSale)
    } catch {
      continue
    }
  }

  return sales
}

export type SaleFailureReason =
  | "not_configured"
  | "no_receipt"
  | "reverted"
  | "no_sale"
  | "wrong_buyer"
  | "wrong_listing"
  | "mismatch"

export interface SaleVerification {
  ok: boolean
  reason?: SaleFailureReason
  sale?: MarketSale
  message?: string
}

export interface VerifySaleArgs {
  txHash: string
  /** The listing this settlement claims to be for. */
  listingId: bigint
  /** The buyer's wallet, from the database — never the request. */
  expectedBuyer: string
  /** The seller's wallet, from the database. Optional: a listing
   *  created before wallets were recorded has nothing to compare. */
  expectedSeller?: string | null
  /** The card's token id, from the database. */
  expectedTokenId?: number | null
  confirmations?: number
}

/**
 * Check that `txHash` really bought `listingId` for this buyer.
 *
 * The listing id is matched rather than "take the first sale in the
 * transaction", because a batched or routed call can fill several
 * listings at once and the buyer is only entitled to the one they are
 * settling.
 */
export async function verifyMarketSale({
  txHash,
  listingId,
  expectedBuyer,
  expectedSeller,
  expectedTokenId,
  confirmations = 1,
}: VerifySaleArgs): Promise<SaleVerification> {
  if (!isMarketDeployed()) {
    return {
      ok: false,
      reason: "not_configured",
      message: "The marketplace contract isn't configured on this deployment.",
    }
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
    return { ok: false, reason: "no_receipt", message: "That is not a transaction hash." }
  }

  const client = getPublicClient()
  if (!client) {
    return { ok: false, reason: "not_configured", message: "Chain access isn't configured." }
  }

  let receipt: Awaited<ReturnType<NonNullable<typeof client>["getTransactionReceipt"]>>
  try {
    receipt = await client.waitForTransactionReceipt({
      hash: txHash as `0x${string}`,
      confirmations,
      timeout: 60_000,
    })
  } catch (err) {
    logger.info("sale verification: no receipt", {
      txHash,
      chainId: ACTIVE_CHAIN.id,
      error: String(err),
    })
    return {
      ok: false,
      reason: "no_receipt",
      message: "That transaction hasn't confirmed yet. Try again in a moment.",
    }
  }

  if (receipt.status !== "success") {
    return { ok: false, reason: "reverted", message: "That transaction reverted — no sale happened." }
  }

  const sales = parseSoldEvents(receipt.logs as unknown as TransferLogLike[])
  if (sales.length === 0) {
    return {
      ok: false,
      reason: "no_sale",
      message: "That transaction didn't buy anything on the marketplace.",
    }
  }

  const sale = sales.find((s) => s.listingId === listingId)
  if (!sale) {
    return {
      ok: false,
      reason: "wrong_listing",
      message: "That transaction bought a different listing.",
    }
  }

  if (!sameAddress(sale.buyer, expectedBuyer)) {
    logger.warn("sale verification: buyer mismatch", {
      txHash,
      eventBuyer: sale.buyer,
      expectedBuyer,
    })
    return {
      ok: false,
      reason: "wrong_buyer",
      sale,
      message: "That purchase was made by a different wallet.",
    }
  }

  // Seller and token id are cross-checks against the record we are
  // about to update. A mismatch means the DB listing and the on-chain
  // listing are not the same thing, and settling would move the wrong
  // card.
  if (expectedSeller && !sameAddress(sale.seller, expectedSeller)) {
    logger.warn("sale verification: seller mismatch", {
      txHash,
      eventSeller: sale.seller,
      expectedSeller,
    })
    return {
      ok: false,
      reason: "mismatch",
      sale,
      message: "That listing doesn't match our record of it.",
    }
  }
  if (expectedTokenId != null && sale.tokenId !== BigInt(expectedTokenId)) {
    logger.warn("sale verification: token id mismatch", {
      txHash,
      eventTokenId: sale.tokenId.toString(),
      expectedTokenId,
    })
    return {
      ok: false,
      reason: "mismatch",
      sale,
      message: "That purchase was for a different card.",
    }
  }

  return { ok: true, sale }
}

// ── Listings ──

export interface MarketListing {
  listingId: bigint
  seller: string
  tokenId: bigint
  amount: bigint
  price: bigint
}

/** Every `Listed` event the market emitted in one transaction. */
export function parseListedEvents(
  logs: readonly TransferLogLike[],
  marketAddress: string = CONTRACTS.market.address,
): MarketListing[] {
  const listings: MarketListing[] = []

  for (const log of logs) {
    if (!sameAddress(log.address, marketAddress)) continue
    try {
      const decoded = decodeEventLog({
        abi: [MARKET_LISTED_EVENT],
        data: log.data as `0x${string}`,
        topics: log.topics as [`0x${string}`, ...`0x${string}`[]],
      })
      if (decoded.eventName !== "Listed") continue
      listings.push(decoded.args as unknown as MarketListing)
    } catch {
      continue
    }
  }

  return listings
}

export interface ListingVerification {
  ok: boolean
  reason?: SaleFailureReason
  listing?: MarketListing
  message?: string
}

/**
 * Check that `txHash` really created `listingId` for this seller's card.
 *
 * Less consequential than verifying a sale — a bogus listing id can't
 * move anything — but worth doing, because an offer pointing at
 * somebody else's listing would let a buyer pay for one card and be
 * credited with another. The uniqueness of chain_listing_id in the
 * database is the second half of that guard.
 */
export async function verifyMarketListing({
  txHash,
  listingId,
  expectedSeller,
  expectedTokenId,
  confirmations = 1,
}: {
  txHash: string
  listingId: bigint
  expectedSeller: string
  expectedTokenId?: number | null
  confirmations?: number
}): Promise<ListingVerification> {
  if (!isMarketDeployed()) {
    return { ok: false, reason: "not_configured", message: "The marketplace contract isn't configured." }
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
    return { ok: false, reason: "no_receipt", message: "That is not a transaction hash." }
  }

  const client = getPublicClient()
  if (!client) {
    return { ok: false, reason: "not_configured", message: "Chain access isn't configured." }
  }

  let receipt: Awaited<ReturnType<NonNullable<typeof client>["getTransactionReceipt"]>>
  try {
    receipt = await client.waitForTransactionReceipt({
      hash: txHash as `0x${string}`,
      confirmations,
      timeout: 60_000,
    })
  } catch {
    return {
      ok: false,
      reason: "no_receipt",
      message: "That transaction hasn't confirmed yet. Try again in a moment.",
    }
  }

  if (receipt.status !== "success") {
    return { ok: false, reason: "reverted", message: "That transaction reverted — nothing was listed." }
  }

  const listing = parseListedEvents(receipt.logs as unknown as TransferLogLike[]).find(
    (l) => l.listingId === listingId,
  )
  if (!listing) {
    return { ok: false, reason: "no_sale", message: "That transaction didn't create this listing." }
  }
  if (!sameAddress(listing.seller, expectedSeller)) {
    logger.warn("listing verification: seller mismatch", {
      txHash,
      eventSeller: listing.seller,
      expectedSeller,
    })
    return { ok: false, reason: "mismatch", listing, message: "That listing was created by a different wallet." }
  }
  if (expectedTokenId != null && listing.tokenId !== BigInt(expectedTokenId)) {
    return { ok: false, reason: "mismatch", listing, message: "That listing is for a different card." }
  }

  return { ok: true, listing }
}
