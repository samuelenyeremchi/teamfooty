import { describe, it, expect } from "vitest"
import {
  CLASS_MAX_SUPPLY,
  CLASS_PULL_RATE,
  CARDS_PER_PLAYER_SET,
  RANKS,
  PACK_SKUS,
  PACK_SKU_LIST,
  roundWeeklyCap,
  weeklyBoosterSupply,
  WAVE_NEW_PLAYER_FRACTION,
} from "./packs"

describe("supply/pull-rate proportionality", () => {
  // This is the load-bearing invariant of the whole card economy. See
  // the header of packs.ts for why it matters; in short, it is what
  // makes every class exhaust at the same time instead of World Class
  // running dry ~40x early.
  it("keeps cap ÷ pull rate identical across every class", () => {
    const ratios = RANKS.map((r) => CLASS_MAX_SUPPLY[r] / CLASS_PULL_RATE[r])
    const [first, ...rest] = ratios
    for (const ratio of rest) {
      expect(ratio).toBeCloseTo(first, 6)
    }
  })

  it("pull rates sum to 1", () => {
    const total = RANKS.reduce((sum, r) => sum + CLASS_PULL_RATE[r], 0)
    expect(total).toBeCloseTo(1, 6)
  })

  it("orders supply inversely to scarcity", () => {
    // World Class must be the rarest and Squad the most common; a
    // reordering here would inverse the whole rarity ladder.
    expect(CLASS_MAX_SUPPLY["world-class"]).toBeLessThan(CLASS_MAX_SUPPLY["elite"])
    expect(CLASS_MAX_SUPPLY["elite"]).toBeLessThan(CLASS_MAX_SUPPLY["first-team"])
    expect(CLASS_MAX_SUPPLY["first-team"]).toBeLessThan(CLASS_MAX_SUPPLY["squad-player"])
  })

  it("computes cards per player set", () => {
    expect(CARDS_PER_PLAYER_SET).toBe(20 + 80 + 250 + 650)
  })
})

describe("pack SKUs", () => {
  it("prices every SKU above zero — nothing is free", () => {
    for (const sku of PACK_SKU_LIST) {
      expect(sku.price).toBeGreaterThan(0)
    }
  })

  it("gives the Transfer Booster exactly one card per position", () => {
    // 4 cards / all positions is what lets composition be deterministic
    // (1 GK, 1 DEF, 1 MID, 1 FWD) with only rank rolling.
    expect(PACK_SKUS.transfer.cards).toBe(4)
  })

  it("caps only the Transfer Booster weekly", () => {
    expect(PACK_SKUS.starter.weeklyCapFraction).toBeNull()
    expect(PACK_SKUS.ucl.weeklyCapFraction).toBeNull()
    expect(PACK_SKUS.transfer.weeklyCapFraction).toBe(0.10)
  })

  it("makes Starter and UCL one-time buys, Transfer repeatable", () => {
    expect(PACK_SKUS.starter.oncePerUser).toBe(true)
    expect(PACK_SKUS.ucl.oncePerUser).toBe(true)
    expect(PACK_SKUS.transfer.oncePerUser).toBe(false)
  })

  it("draws the UCL Pack from the UCL pool and the others from released", () => {
    expect(PACK_SKUS.ucl.pool).toBe("ucl")
    expect(PACK_SKUS.starter.pool).toBe("released")
    expect(PACK_SKUS.transfer.pool).toBe("released")
  })
})

describe("weekly booster supply", () => {
  it("takes ~10% of actives", () => {
    expect(weeklyBoosterSupply(10_000)).toBe(1000)
    expect(weeklyBoosterSupply(1_000)).toBe(100)
  })

  it("rounds to a deliberate-looking number", () => {
    expect(roundWeeklyCap(34)).toBe(30)
    expect(roundWeeklyCap(37)).toBe(40)
    expect(roundWeeklyCap(342)).toBe(300)
    expect(roundWeeklyCap(367)).toBe(400)
  })

  it("still yields at least one pack for a tiny user base", () => {
    // Early on, 10% of a handful of users rounds toward zero. Shipping
    // a Thursday drop with no packs in it would read as broken.
    expect(weeklyBoosterSupply(5)).toBeGreaterThanOrEqual(1)
    expect(weeklyBoosterSupply(20)).toBeGreaterThanOrEqual(1)
  })

  it("yields nothing when there are no active users", () => {
    expect(weeklyBoosterSupply(0)).toBe(0)
  })
})

describe("wave composition", () => {
  it("splits waves half new, half existing", () => {
    expect(WAVE_NEW_PLAYER_FRACTION).toBe(0.5)
  })
})
