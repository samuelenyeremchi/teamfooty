import { describe, it, expect } from "vitest"
import { generatePack, calculatePackValue } from "./pack-generator"
import { ALL_PLAYERS } from "@/data/players"

// Invariants we care about for WC 2026 Season Zero:
//   * Every pack has exactly 11 cards
//   * Positional guarantee: at least 1 GK, 1 DEF, 1 MID, 1 FWD
//   * Formation feasibility: DEF >= 3, MID >= 3 (so the 1-3-3-1 default
//     is buildable from the claim without immediate barter)
//   * Max 2 per nationality
//   * Max 2 GK
//   * No duplicate player within a pack
//   * Long-run rarity distribution approximates 2 / 8 / 25 / 65

describe("generatePack — structural invariants", () => {
  it("produces exactly 11 cards per pack", () => {
    for (let i = 0; i < 50; i++) {
      const pack = generatePack(`user-${i}`)
      expect(pack.cards).toHaveLength(11)
    }
  })

  it("guarantees at least one GK, DEF, MID, FWD", () => {
    for (let i = 0; i < 50; i++) {
      const pack = generatePack(`user-${i}`)
      const positions = pack.cards.map((c) => c.player.position)
      expect(positions).toContain("GK")
      expect(positions).toContain("DEF")
      expect(positions).toContain("MID")
      expect(positions).toContain("FWD")
    }
  })

  it("keeps the pack formation-feasible (>=3 DEF, >=3 MID)", () => {
    // Formation rebalancing in generatePack should leave every pack
    // capable of fielding the 1-3-3-1 default without further trades.
    for (let i = 0; i < 50; i++) {
      const pack = generatePack(`user-${i}`)
      const positions = pack.cards.map((c) => c.player.position)
      const defs = positions.filter((p) => p === "DEF").length
      const mids = positions.filter((p) => p === "MID").length
      expect(defs).toBeGreaterThanOrEqual(3)
      expect(mids).toBeGreaterThanOrEqual(3)
    }
  })

  it("caps each nationality at 2 per pack", () => {
    for (let i = 0; i < 50; i++) {
      const pack = generatePack(`user-${i}`)
      const counts: Record<string, number> = {}
      for (const c of pack.cards) {
        counts[c.player.nationalityCode] = (counts[c.player.nationalityCode] || 0) + 1
      }
      for (const [code, n] of Object.entries(counts)) {
        expect(n, `nationality ${code} appeared ${n} times`).toBeLessThanOrEqual(2)
      }
    }
  })

  it("caps goalkeepers at 2 per pack", () => {
    for (let i = 0; i < 50; i++) {
      const pack = generatePack(`user-${i}`)
      const gks = pack.cards.filter((c) => c.player.position === "GK").length
      expect(gks).toBeLessThanOrEqual(2)
    }
  })

  it("never duplicates a player within a pack", () => {
    for (let i = 0; i < 50; i++) {
      const pack = generatePack(`user-${i}`)
      const ids = pack.cards.map((c) => c.playerId)
      expect(new Set(ids).size).toBe(ids.length)
    }
  })

  it("only references players from the seed roster", () => {
    const known = new Set(ALL_PLAYERS.map((p) => p.id))
    for (let i = 0; i < 20; i++) {
      const pack = generatePack(`user-${i}`)
      for (const c of pack.cards) {
        expect(known.has(c.playerId)).toBe(true)
      }
    }
  })
})

describe("generatePack — long-run rarity distribution (10k packs)", () => {
  // Target rates from pack-generator: WC 2%, Elite 8%, First Team 25%,
  // Squad Player 65%. With 11 cards × 10,000 packs = 110k draws and
  // guaranteed positional slots re-rolling rank on each, the observed
  // fractions should be within ±3pp of the target. Tolerance is deliberately
  // loose because the fallback-rank path can nudge the mix when a pool is
  // thin (e.g. not many WC defenders). Tighter asserts would produce
  // flaky tests without catching real regressions.
  const tolerance = 0.03 // 3 percentage points
  const iterations = 10_000

  it("approximates 2 / 8 / 25 / 65 rank distribution", () => {
    const totals = { "world-class": 0, "elite": 0, "first-team": 0, "squad-player": 0 }
    for (let i = 0; i < iterations; i++) {
      const p = calculatePackValue(generatePack(`user-${i}`))
      totals["world-class"] += p.worldClassCount
      totals["elite"] += p.eliteCount
      totals["first-team"] += p.firstTeamCount
      totals["squad-player"] += p.squadPlayerCount
    }
    const totalCards = iterations * 11

    expect(totals["world-class"] / totalCards).toBeGreaterThan(0.02 - tolerance)
    expect(totals["world-class"] / totalCards).toBeLessThan(0.02 + tolerance)

    expect(totals["elite"] / totalCards).toBeGreaterThan(0.08 - tolerance)
    expect(totals["elite"] / totalCards).toBeLessThan(0.08 + tolerance)

    expect(totals["first-team"] / totalCards).toBeGreaterThan(0.25 - tolerance)
    expect(totals["first-team"] / totalCards).toBeLessThan(0.25 + tolerance)

    expect(totals["squad-player"] / totalCards).toBeGreaterThan(0.65 - tolerance)
    expect(totals["squad-player"] / totalCards).toBeLessThan(0.65 + tolerance)
  }, 60_000)
})
