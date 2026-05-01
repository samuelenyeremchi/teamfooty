import { describe, it, expect } from "vitest"
import { topNPaid, computePayouts, estimateUserShare } from "./payout-curve"

describe("topNPaid — stepped tier", () => {
  it("≤ 1k users → 10 places paid", () => {
    expect(topNPaid(50)).toBe(10)
    expect(topNPaid(500)).toBe(10)
    expect(topNPaid(1_000)).toBe(10)
  })

  it("≤ 1k but smaller than 10 active → caps at active count", () => {
    expect(topNPaid(7)).toBe(7)
    expect(topNPaid(10)).toBe(10)
    expect(topNPaid(0)).toBe(0)
  })

  it("1k–2.5k → 50 places", () => {
    expect(topNPaid(1_001)).toBe(50)
    expect(topNPaid(2_500)).toBe(50)
  })

  it("2.5k–5k → 200 places", () => {
    expect(topNPaid(2_501)).toBe(200)
    expect(topNPaid(5_000)).toBe(200)
  })

  it("5k–10k → 500 places", () => {
    expect(topNPaid(5_001)).toBe(500)
    expect(topNPaid(10_000)).toBe(500)
  })

  it("> 10k → 10% of active", () => {
    expect(topNPaid(10_001)).toBe(1_000)
    expect(topNPaid(50_000)).toBe(5_000)
  })
})

describe("computePayouts — distribution", () => {
  it("returns empty array when pool is 0 or no places paid", () => {
    expect(computePayouts(0, 10)).toEqual([])
    expect(computePayouts(100, 0)).toEqual([])
  })

  it("first three places dominate the curve", () => {
    const out = computePayouts(1000, 10)
    expect(out).toHaveLength(10)
    // Top 3 sum to ≥40% of the pool
    const top3 = out.slice(0, 3).reduce((s, p) => s + p.amountUsdc, 0)
    expect(top3).toBeGreaterThan(400)
  })

  it("ranks are 1-indexed, monotonically descending", () => {
    const out = computePayouts(10_000, 50)
    for (let i = 0; i < out.length; i++) {
      expect(out[i].rank).toBe(i + 1)
    }
    for (let i = 1; i < out.length; i++) {
      expect(out[i].amountUsdc).toBeLessThanOrEqual(out[i - 1].amountUsdc)
    }
  })

  it("payouts sum approximately to the pool (within rounding tolerance)", () => {
    const pool = 5_000
    const out = computePayouts(pool, 50)
    const sum = out.reduce((s, p) => s + p.amountUsdc, 0)
    expect(Math.abs(sum - pool)).toBeLessThan(2)
  })

  it("$1 floor: contracts places when pool too small", () => {
    // $50 pool / 50 places naive = $1 each at the long tail floor — but
    // the curve is heavy-top, so most places fall below $1 after the
    // top few claim 50%+ of the pool. Result: tier shrinks.
    const out = computePayouts(50, 50)
    // Every paid entry is at or above the floor.
    for (const p of out) {
      expect(p.amountUsdc).toBeGreaterThanOrEqual(1)
    }
  })

  it("respects custom floor", () => {
    const out = computePayouts(10_000, 50, 5)
    for (const p of out) {
      expect(p.amountUsdc).toBeGreaterThanOrEqual(5)
    }
  })
})

describe("estimateUserShare", () => {
  it("returns 0 when user is outside paying ranks", () => {
    expect(estimateUserShare(1000, 11, 10)).toBe(0)
    expect(estimateUserShare(1000, 0, 10)).toBe(0)
  })

  it("returns the rank-specific payout for a paid user", () => {
    const top1 = estimateUserShare(1000, 1, 10)
    const top10 = estimateUserShare(1000, 10, 10)
    expect(top1).toBeGreaterThan(top10)
    expect(top1).toBeGreaterThan(0)
    expect(top10).toBeGreaterThan(0)
  })

  it("matches computePayouts row-for-row", () => {
    const all = computePayouts(5000, 50)
    for (const entry of all) {
      expect(estimateUserShare(5000, entry.rank, 50)).toBe(entry.amountUsdc)
    }
  })
})
