import { describe, it, expect } from "vitest"
import { encodeAbiParameters, pad, keccak256, toBytes, toHex } from "viem"
import { parseSoldEvents, parseListedEvents } from "./chain-market"
import type { TransferLogLike } from "./chain-payments"

const REAL_MARKET = "0x1234567890abcdef1234567890abcdef12345678"
const IMPOSTOR = "0x9999999999999999999999999999999999999999"
const SELLER = "0xAAAAaaAAaAaAAAAAAaaaAAAAaAAaAAAaaaAaAAAA"
const BUYER = "0xBbBBBBbbBBBbbbBBbbBbbbbBBbBbbbBbBbbbBBbB"

const SOLD_TOPIC = keccak256(
  toBytes("Sold(uint256,address,address,uint256,uint256,uint256,uint256,uint256,uint256)"),
)
const LISTED_TOPIC = keccak256(toBytes("Listed(uint256,address,uint256,uint256,uint256)"))

function soldLog(
  address: string,
  listingId: bigint,
  seller: string,
  buyer: string,
  { tokenId = 1n, amount = 1n, price = 10_000_000n } = {},
): TransferLogLike {
  const fee = (price * 1000n) / 10_000n
  const poolFee = (fee * 9000n) / 10_000n
  return {
    address,
    topics: [
      SOLD_TOPIC,
      pad(toHex(listingId), { size: 32 }),
      pad(seller as `0x${string}`),
      pad(buyer as `0x${string}`),
    ],
    data: encodeAbiParameters(
      [
        { type: "uint256" }, { type: "uint256" }, { type: "uint256" },
        { type: "uint256" }, { type: "uint256" }, { type: "uint256" },
      ],
      [tokenId, amount, price, price - fee, poolFee, fee - poolFee],
    ),
  }
}

function listedLog(
  address: string,
  listingId: bigint,
  seller: string,
  tokenId: bigint,
  { amount = 1n, price = 10_000_000n } = {},
): TransferLogLike {
  return {
    address,
    topics: [
      LISTED_TOPIC,
      pad(toHex(listingId), { size: 32 }),
      pad(seller as `0x${string}`),
      pad(toHex(tokenId), { size: 32 }),
    ],
    data: encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [amount, price]),
  }
}

describe("parseSoldEvents", () => {
  it("decodes a sale", () => {
    const [sale] = parseSoldEvents([soldLog(REAL_MARKET, 7n, SELLER, BUYER)], REAL_MARKET)
    expect(sale.listingId).toBe(7n)
    expect(sale.seller.toLowerCase()).toBe(SELLER.toLowerCase())
    expect(sale.buyer.toLowerCase()).toBe(BUYER.toLowerCase())
    expect(sale.price).toBe(10_000_000n)
  })

  it("splits the fee the way the contract does", () => {
    // 10% fee, 90/10 to the pool. Checked here because the client shows
    // these numbers and a reimplementation would drift from the
    // contract's arithmetic.
    const [sale] = parseSoldEvents([soldLog(REAL_MARKET, 1n, SELLER, BUYER)], REAL_MARKET)
    expect(sale.sellerProceeds + sale.poolFee + sale.treasuryFee).toBe(sale.price)
    expect(sale.sellerProceeds).toBe(9_000_000n)
    expect(sale.poolFee).toBe(900_000n)
    expect(sale.treasuryFee).toBe(100_000n)
  })

  it("ignores a Sold event emitted by another contract", () => {
    // The whole point of the address check: anyone can deploy a
    // contract that emits this event with any arguments they like.
    expect(parseSoldEvents([soldLog(IMPOSTOR, 7n, SELLER, BUYER)], REAL_MARKET)).toHaveLength(0)
  })

  it("is case-insensitive about the market address", () => {
    const logs = [soldLog(REAL_MARKET.toUpperCase().replace("0X", "0x"), 7n, SELLER, BUYER)]
    expect(parseSoldEvents(logs, REAL_MARKET)).toHaveLength(1)
  })

  it("returns every sale in a batched transaction", () => {
    // A router can fill several listings at once. The caller picks the
    // one it is settling by listing id — taking the first would credit
    // a buyer for a listing they didn't settle.
    const sales = parseSoldEvents(
      [
        soldLog(REAL_MARKET, 7n, SELLER, BUYER),
        soldLog(REAL_MARKET, 8n, SELLER, BUYER),
      ],
      REAL_MARKET,
    )
    expect(sales.map((s) => s.listingId)).toEqual([7n, 8n])
  })

  it("skips unrelated and malformed logs rather than throwing", () => {
    const noise: TransferLogLike = {
      address: REAL_MARKET,
      topics: [keccak256(toBytes("Cancelled(uint256,address)")), pad(toHex(1n), { size: 32 })],
      data: "0x",
    }
    const truncated: TransferLogLike = {
      address: REAL_MARKET,
      topics: [SOLD_TOPIC, pad(toHex(9n), { size: 32 })],
      data: "0x",
    }
    const sales = parseSoldEvents([noise, truncated, soldLog(REAL_MARKET, 7n, SELLER, BUYER)], REAL_MARKET)
    expect(sales).toHaveLength(1)
    expect(sales[0].listingId).toBe(7n)
  })

  it("returns nothing for an empty receipt", () => {
    expect(parseSoldEvents([], REAL_MARKET)).toHaveLength(0)
  })
})

describe("parseListedEvents", () => {
  it("decodes a listing", () => {
    const [listing] = parseListedEvents([listedLog(REAL_MARKET, 3n, SELLER, 42n)], REAL_MARKET)
    expect(listing.listingId).toBe(3n)
    expect(listing.tokenId).toBe(42n)
    expect(listing.seller.toLowerCase()).toBe(SELLER.toLowerCase())
    expect(listing.price).toBe(10_000_000n)
  })

  it("ignores a Listed event from another contract", () => {
    expect(parseListedEvents([listedLog(IMPOSTOR, 3n, SELLER, 42n)], REAL_MARKET)).toHaveLength(0)
  })

  it("does not confuse a Sold event for a Listed one", () => {
    // Both are emitted by the same contract, and both have a
    // listingId-then-seller topic prefix.
    expect(parseListedEvents([soldLog(REAL_MARKET, 3n, SELLER, BUYER)], REAL_MARKET)).toHaveLength(0)
    expect(parseSoldEvents([listedLog(REAL_MARKET, 3n, SELLER, 42n)], REAL_MARKET)).toHaveLength(0)
  })
})
