import { describe, it, expect } from "vitest"
import { generatePack, calculatePackValue } from "./pack-generator"
import { filterPoolForSku, canFillPack } from "./player-pool"
import { PACK_SKUS } from "./packs"
import { ALL_PLAYERS } from "@/data/players"
import type { PlayerRank } from "@/types"

// Invariants that must hold for every pack, at any SKU:
//   * Card count matches the SKU
//   * Positional guarantee: at least 1 GK, 1 DEF, 1 MID, 1 FWD
//   * Formation feasibility (packs of 5+): DEF >= 3, MID >= 3, so a
//     first pack can field a valid XI without immediate trading
//   * Max 2 per club, max 2 GK, no duplicate player
//   * Long-run rarity approximates the configured pull rates

const POOL = ALL_PLAYERS
const opts = { pool: POOL }

describe("generatePack — structural invariants", () => {
  it("produces exactly the SKU's card count", () => {
    for (const sku of [PACK_SKUS.starter, PACK_SKUS.transfer]) {
      for (let i = 0; i < 25; i++) {
        const pack = generatePack(`user-${i}`, sku, opts)
        expect(pack.cards).toHaveLength(sku.cards)
      }
    }
  })

  it("guarantees at least one GK, DEF, MID, FWD", () => {
    for (const sku of [PACK_SKUS.starter, PACK_SKUS.transfer]) {
      for (let i = 0; i < 25; i++) {
        const positions = generatePack(`user-${i}`, sku, opts).cards.map((c) => c.player.position)
        expect(positions).toContain("GK")
        expect(positions).toContain("DEF")
        expect(positions).toContain("MID")
        expect(positions).toContain("FWD")
      }
    }
  })

  it("gives the 4-card booster exactly one of each position", () => {
    // The whole reason the mini-pack is four cards and not three:
    // composition becomes deterministic and only rank rolls.
    for (let i = 0; i < 25; i++) {
      const positions = generatePack(`u-${i}`, PACK_SKUS.transfer, opts)
        .cards.map((c) => c.player.position).sort()
      expect(positions).toEqual(["DEF", "FWD", "GK", "MID"])
    }
  })

  it("keeps an 11-card pack formation-feasible (>=3 DEF, >=3 MID)", () => {
    for (let i = 0; i < 40; i++) {
      const cards = generatePack(`user-${i}`, PACK_SKUS.starter, opts).cards
      const def = cards.filter((c) => c.player.position === "DEF").length
      const mid = cards.filter((c) => c.player.position === "MID").length
      expect(def).toBeGreaterThanOrEqual(3)
      expect(mid).toBeGreaterThanOrEqual(3)
    }
  })

  it("caps each club at 2 per pack", () => {
    for (let i = 0; i < 40; i++) {
      const cards = generatePack(`user-${i}`, PACK_SKUS.starter, opts).cards
      const counts: Record<string, number> = {}
      for (const c of cards) {
        // clubId falls back to nationality pre-ingest — same key the
        // generator uses.
        const key = c.player.clubId ?? c.player.nationalityCode
        counts[key] = (counts[key] ?? 0) + 1
      }
      for (const n of Object.values(counts)) expect(n).toBeLessThanOrEqual(2)
    }
  })

  it("caps goalkeepers at 2 per pack", () => {
    for (let i = 0; i < 40; i++) {
      const gks = generatePack(`user-${i}`, PACK_SKUS.starter, opts)
        .cards.filter((c) => c.player.position === "GK").length
      expect(gks).toBeLessThanOrEqual(2)
    }
  })

  it("never duplicates a player within a pack", () => {
    for (let i = 0; i < 40; i++) {
      const ids = generatePack(`user-${i}`, PACK_SKUS.starter, opts).cards.map((c) => c.playerId)
      expect(new Set(ids).size).toBe(ids.length)
    }
  })

  it("only draws from the pool it was given", () => {
    // The pool is the contract: a pack must never reach past it into
    // the wider roster, or release waves mean nothing.
    const narrow = POOL.filter((p) => p.rank !== "world-class")
    const narrowIds = new Set(narrow.map((p) => p.id))
    for (let i = 0; i < 25; i++) {
      const pack = generatePack(`u-${i}`, PACK_SKUS.starter, { pool: narrow })
      for (const card of pack.cards) {
        expect(narrowIds.has(card.playerId)).toBe(true)
        expect(card.player.rank).not.toBe("world-class")
      }
    }
  })

  it("ships a short pack rather than looping when the pool is tiny", () => {
    const tiny = POOL.slice(0, 3)
    const pack = generatePack("u", PACK_SKUS.starter, { pool: tiny })
    expect(pack.cards.length).toBeLessThanOrEqual(3)
  })
})

describe("filterPoolForSku", () => {
  const base = {
    all: POOL,
    releasedPlayerIds: null,
    uclClubIds: new Set<string>(),
    soldOutPlayerIds: new Set<string>(),
  }

  it("treats a null released set as 'everything released'", () => {
    expect(filterPoolForSku(PACK_SKUS.starter, base)).toHaveLength(POOL.length)
  })

  it("restricts to the released set when one is configured", () => {
    const released = new Set(POOL.slice(0, 20).map((p) => p.id))
    const pool = filterPoolForSku(PACK_SKUS.starter, { ...base, releasedPlayerIds: released })
    expect(pool).toHaveLength(20)
  })

  it("drops sold-out players permanently", () => {
    const soldOut = new Set([POOL[0].id, POOL[1].id])
    const pool = filterPoolForSku(PACK_SKUS.starter, { ...base, soldOutPlayerIds: soldOut })
    expect(pool.some((p) => soldOut.has(p.id))).toBe(false)
    expect(pool).toHaveLength(POOL.length - 2)
  })

  it("returns nothing for the UCL Pack when no club list is ingested", () => {
    // Selling a "UCL pack" of arbitrary players would be worse than
    // having nothing to sell.
    expect(filterPoolForSku(PACK_SKUS.ucl, base)).toEqual([])
  })

  it("restricts the UCL Pack to clubs in the competition", () => {
    const withClubs = POOL.map((p, i) => ({ ...p, clubId: i % 2 === 0 ? "club-a" : "club-b" }))
    const pool = filterPoolForSku(PACK_SKUS.ucl, {
      ...base,
      all: withClubs,
      uclClubIds: new Set(["club-a"]),
    })
    expect(pool.length).toBeGreaterThan(0)
    expect(pool.every((p) => p.clubId === "club-a")).toBe(true)
  })
})

describe("canFillPack", () => {
  it("refuses a sale the pool can't cover", () => {
    expect(canFillPack(PACK_SKUS.starter, POOL.slice(0, 10))).toBe(false)
    expect(canFillPack(PACK_SKUS.starter, POOL.slice(0, 11))).toBe(true)
    expect(canFillPack(PACK_SKUS.transfer, POOL.slice(0, 4))).toBe(true)
  })
})

describe("generatePack — long-run rarity distribution", () => {
  it("approximates the configured pull rates over 5k packs", () => {
    const counts: Record<PlayerRank, number> = {
      "world-class": 0, "elite": 0, "first-team": 0, "squad-player": 0,
    }
    let total = 0
    for (let i = 0; i < 5000; i++) {
      const pack = generatePack(`u-${i}`, PACK_SKUS.starter, opts)
      const v = calculatePackValue(pack)
      for (const rank of Object.keys(counts) as PlayerRank[]) {
        counts[rank] += v[rank]
        total += v[rank]
      }
    }
    const pct = (r: PlayerRank) => (counts[r] / total) * 100

    // Wide tolerances on purpose: the positional guarantee and the
    // formation rebalance both bias selection away from a pure roll,
    // and rank fallback skews further when a rank's pool is thin. This
    // asserts the shape of the ladder, not exact rates.
    expect(pct("world-class")).toBeLessThan(pct("elite"))
    expect(pct("elite")).toBeLessThan(pct("first-team"))
    expect(pct("first-team")).toBeLessThan(pct("squad-player"))
    expect(pct("world-class")).toBeLessThan(10)
    expect(pct("squad-player")).toBeGreaterThan(35)
  })
})
