import { describe, it, expect } from "vitest"
import { encodeAbiParameters, pad, toHex, keccak256, toBytes } from "viem"
import { sumTransfersTo, usdgToUnits, unitsToUsdg, type TransferLogLike } from "./chain-payments"

const USDG = "0x1111111111111111111111111111111111111111"
const OTHER_TOKEN = "0x2222222222222222222222222222222222222222"
const TREASURY = "0xAAAAaaAAaAaAAAAAAaaaAAAAaAAaAAAaaaAaAAAA"
const BUYER = "0xBbBBBBbbBBBbbbBBbbBbbbbBBbBbbbBbBbbbBBbB"
const STRANGER = "0xCCcCCcCCCCCcCCCCCCcCcCccCcCCCcCcccccCCcC"

const TRANSFER_TOPIC = keccak256(toBytes("Transfer(address,address,uint256)"))

/** An ERC-20 Transfer log, encoded the way a node returns it. */
function transferLog(
  token: string,
  from: string,
  to: string,
  value: bigint,
): TransferLogLike {
  return {
    address: token,
    topics: [TRANSFER_TOPIC, pad(from as `0x${string}`), pad(to as `0x${string}`)],
    data: encodeAbiParameters([{ type: "uint256" }], [value]),
  }
}

describe("usdgToUnits", () => {
  it("scales a price to six-decimal units", () => {
    expect(usdgToUnits(5)).toBe(5_000_000n)
    expect(usdgToUnits(3)).toBe(3_000_000n)
    expect(usdgToUnits(0.5)).toBe(500_000n)
  })

  it("does not inherit float error from the price", () => {
    // parseUnits(String(0.1 + 0.2)) is 300000000000000040 in wei terms;
    // scaled through integer cents it is exactly 0.30 USDG. A price the
    // buyer cannot produce fails every verification at that price.
    expect(usdgToUnits(0.1 + 0.2)).toBe(usdgToUnits(0.3))
    expect(usdgToUnits(2.675)).toBe(usdgToUnits(2.68))
  })

  it("handles tokens with fewer decimals than the quote", () => {
    expect(usdgToUnits(5, 2)).toBe(500n)
    expect(usdgToUnits(5, 0)).toBe(5n)
  })

  it("handles eighteen-decimal tokens", () => {
    expect(usdgToUnits(5, 18)).toBe(5_000_000_000_000_000_000n)
  })

  it("rejects a nonsense price rather than quoting zero", () => {
    expect(() => usdgToUnits(-1)).toThrow()
    expect(() => usdgToUnits(Number.NaN)).toThrow()
  })

  it("round-trips through unitsToUsdg", () => {
    expect(unitsToUsdg(usdgToUnits(5))).toBe(5)
    expect(unitsToUsdg(usdgToUnits(0.25))).toBe(0.25)
  })
})

describe("sumTransfersTo", () => {
  it("finds the payment", () => {
    const logs = [transferLog(USDG, BUYER, TREASURY, 5_000_000n)]
    expect(sumTransfersTo(logs, { token: USDG, to: TREASURY, from: BUYER })).toBe(5_000_000n)
  })

  it("is case-insensitive about addresses", () => {
    const logs = [transferLog(USDG.toLowerCase(), BUYER.toLowerCase(), TREASURY.toLowerCase(), 1n)]
    expect(sumTransfersTo(logs, { token: USDG, to: TREASURY, from: BUYER })).toBe(1n)
  })

  it("ignores transfers of a different token", () => {
    // Otherwise a pack could be bought with a token minted for free.
    const logs = [transferLog(OTHER_TOKEN, BUYER, TREASURY, 5_000_000n)]
    expect(sumTransfersTo(logs, { token: USDG, to: TREASURY, from: BUYER })).toBe(0n)
  })

  it("ignores transfers to a different recipient", () => {
    const logs = [transferLog(USDG, BUYER, STRANGER, 5_000_000n)]
    expect(sumTransfersTo(logs, { token: USDG, to: TREASURY, from: BUYER })).toBe(0n)
  })

  it("ignores transfers from a different sender when one is required", () => {
    // This is what stops a buyer quoting a stranger's payment hash.
    const logs = [transferLog(USDG, STRANGER, TREASURY, 5_000_000n)]
    expect(sumTransfersTo(logs, { token: USDG, to: TREASURY, from: BUYER })).toBe(0n)
    expect(sumTransfersTo(logs, { token: USDG, to: TREASURY })).toBe(5_000_000n)
  })

  it("sums several transfers in one transaction", () => {
    // A router or a batched call can split the payment. Taking only
    // the first log would under-count a genuine payment.
    const logs = [
      transferLog(USDG, BUYER, TREASURY, 2_000_000n),
      transferLog(USDG, BUYER, TREASURY, 3_000_000n),
    ]
    expect(sumTransfersTo(logs, { token: USDG, to: TREASURY, from: BUYER })).toBe(5_000_000n)
  })

  it("counts only the treasury's share of a mixed transaction", () => {
    // Padding the transaction with a large transfer elsewhere must not
    // help — which it would if the check took the largest transfer.
    const logs = [
      transferLog(USDG, BUYER, STRANGER, 1_000_000_000n),
      transferLog(USDG, BUYER, TREASURY, 1_000_000n),
    ]
    expect(sumTransfersTo(logs, { token: USDG, to: TREASURY, from: BUYER })).toBe(1_000_000n)
  })

  it("skips logs that are not Transfers instead of throwing", () => {
    const noise: TransferLogLike = {
      address: USDG,
      topics: [keccak256(toBytes("Approval(address,address,uint256)"))],
      data: "0x",
    }
    const logs = [noise, transferLog(USDG, BUYER, TREASURY, 7n)]
    expect(sumTransfersTo(logs, { token: USDG, to: TREASURY, from: BUYER })).toBe(7n)
  })

  it("skips a malformed log rather than failing the whole verification", () => {
    const malformed: TransferLogLike = {
      address: USDG,
      topics: [TRANSFER_TOPIC, pad(BUYER as `0x${string}`)], // missing `to`
      data: toHex(0),
    }
    const logs = [malformed, transferLog(USDG, BUYER, TREASURY, 4n)]
    expect(sumTransfersTo(logs, { token: USDG, to: TREASURY, from: BUYER })).toBe(4n)
  })

  it("returns zero for an empty log list", () => {
    expect(sumTransfersTo([], { token: USDG, to: TREASURY, from: BUYER })).toBe(0n)
  })

  it("treats an overpayment as an overpayment, not an error", () => {
    // The caller compares against the price; rounding up is the
    // buyer's business.
    const logs = [transferLog(USDG, BUYER, TREASURY, 6_000_000n)]
    const paid = sumTransfersTo(logs, { token: USDG, to: TREASURY, from: BUYER })
    expect(paid).toBeGreaterThan(usdgToUnits(5))
  })

  it("does not accept an underpayment as sufficient", () => {
    const logs = [transferLog(USDG, BUYER, TREASURY, 1n)]
    const paid = sumTransfersTo(logs, { token: USDG, to: TREASURY, from: BUYER })
    expect(paid).toBeLessThan(usdgToUnits(5))
  })
})
