import { describe, it, expect } from "vitest"
import {
  splitTrade,
  toUsdgUnits,
  fromUsdgUnits,
  FEE_BPS,
  POOL_SHARE_BPS,
  MAX_FEE_BPS,
  BPS_DENOMINATOR,
} from "./trade-fees"

describe("splitTrade", () => {
  it("never strands dust — the three legs always sum to the price", () => {
    // The property that matters most. The contract transfers exactly
    // these three amounts out of the buyer's payment; if they don't sum
    // to the price, either the buyer is overcharged or value is stuck.
    for (const price of [0n, 1n, 7n, 99n, 1_000_000n, 3_333_333n, 999_999_999n]) {
      const s = splitTrade(price)
      expect(s.sellerProceeds + s.poolFee + s.treasuryFee).toBe(price)
    }
  })

  it("holds the no-dust property across fee and split settings", () => {
    for (const feeBps of [0, 1, 250, 500, 1000, 1500, 9999]) {
      for (const poolBps of [0, 1, 5000, 9000, 10_000]) {
        const price = 1_234_567n
        const s = splitTrade(price, feeBps, poolBps)
        expect(s.sellerProceeds + s.poolFee + s.treasuryFee).toBe(price)
        expect(s.poolFee + s.treasuryFee).toBe(s.totalFee)
      }
    }
  })

  it("splits a 100 USDG sale 90 / 9 / 1", () => {
    const s = splitTrade(toUsdgUnits(100))
    expect(fromUsdgUnits(s.sellerProceeds)).toBe(90)
    expect(fromUsdgUnits(s.poolFee)).toBe(9)
    expect(fromUsdgUnits(s.treasuryFee)).toBe(1)
  })

  it("charges the seller, not the buyer", () => {
    // Buyer pays the list price; the fee comes out of what the seller
    // receives. Total leaving the buyer equals the price exactly.
    const price = toUsdgUnits(50)
    const s = splitTrade(price)
    expect(s.sellerProceeds).toBeLessThan(price)
    expect(s.sellerProceeds + s.totalFee).toBe(price)
  })

  it("rounds fees down, never up", () => {
    // 7 units at 10% is 0.7 → 0. Favouring the seller on the rounding
    // is the right direction: it can never overcharge.
    expect(splitTrade(7n).totalFee).toBe(0n)
    expect(splitTrade(7n).sellerProceeds).toBe(7n)
  })

  it("takes nothing at a zero fee", () => {
    const s = splitTrade(toUsdgUnits(100), 0, POOL_SHARE_BPS)
    expect(s.totalFee).toBe(0n)
    expect(fromUsdgUnits(s.sellerProceeds)).toBe(100)
  })

  it("sends the whole fee to the pool at a 100% pool share", () => {
    const s = splitTrade(toUsdgUnits(100), FEE_BPS, BPS_DENOMINATOR)
    expect(s.treasuryFee).toBe(0n)
    expect(fromUsdgUnits(s.poolFee)).toBe(10)
  })

  it("rejects nonsense inputs rather than returning nonsense", () => {
    expect(() => splitTrade(-1n)).toThrow()
    expect(() => splitTrade(100n, 10_001)).toThrow()
    expect(() => splitTrade(100n, 1000, 10_001)).toThrow()
  })
})

describe("fee configuration", () => {
  it("matches the documented 10% / 90-10 split", () => {
    expect(FEE_BPS).toBe(1000)
    expect(POOL_SHARE_BPS).toBe(9000)
  })

  it("keeps the live fee below the permanent ceiling", () => {
    // If this ever fails, the contract would reject setFee — the
    // ceiling is immutable at deploy and cannot be raised to catch up.
    expect(FEE_BPS).toBeLessThanOrEqual(MAX_FEE_BPS)
  })

  it("leaves headroom to raise the fee without redeploying", () => {
    // A ceiling equal to the launch rate would mean any increase needs a
    // new contract and a migration of every listing.
    expect(MAX_FEE_BPS).toBeGreaterThan(FEE_BPS)
  })
})

describe("USDG unit conversion", () => {
  it("round-trips whole and fractional amounts", () => {
    for (const v of [0, 1, 3, 5, 99.99, 1234.56]) {
      expect(fromUsdgUnits(toUsdgUnits(v))).toBeCloseTo(v, 6)
    }
  })

  it("uses 6 decimals", () => {
    expect(toUsdgUnits(1)).toBe(1_000_000n)
  })
})
