import { describe, it, expect } from "vitest"
import {
  normalizeName,
  surnameKey,
  assignClassesByQuota,
  thresholdSplit,
  selectLaunchPool,
  CLASS_ORDER,
} from "./player-ratings"
import { CLASS_MAX_SUPPLY, CLASS_PULL_RATE } from "./packs"

describe("normalizeName", () => {
  it("strips accents so the two datasets agree", () => {
    expect(normalizeName("Rodrigo Hernández")).toBe("rodrigo hernandez")
  })

  it("transliterates the letters NFD leaves whole", () => {
    // Ø, ł, đ and ß are letters, not accented letters — NFD does not
    // split them, so the non-ASCII filter would delete them outright.
    // "Ødegaard" becoming "degaard" matches nothing.
    expect(normalizeName("Ødegaard")).toBe("odegaard")
    expect(normalizeName("Łukasz Skorupski")).toBe("lukasz skorupski")
    expect(normalizeName("Đorđe")).toBe("dorde")
    expect(normalizeName("Weiß")).toBe("weiss")
  })

  it("decodes the HTML entities API-Football ships", () => {
    expect(normalizeName("Matt O&apos;Riley")).toBe("matt o riley")
  })

  it("collapses punctuation and whitespace", () => {
    expect(normalizeName("  N'Golo   Kanté ")).toBe("n golo kante")
  })

  it("is idempotent", () => {
    const once = normalizeName("Kylian Mbappé Lottin")
    expect(normalizeName(once)).toBe(once)
  })
})

describe("surnameKey", () => {
  it("takes the last token", () => {
    expect(surnameKey("Mohamed Salah")).toBe("salah")
    expect(surnameKey("Vinícius Júnior")).toBe("junior")
  })

  it("returns the whole thing for a mononym", () => {
    expect(surnameKey("Rodri")).toBe("rodri")
  })
})

/** Ratings descending, ids stable. */
function pool(ratings: number[]) {
  return ratings.map((rating, i) => ({ id: `p${String(i).padStart(3, "0")}`, rating }))
}

describe("assignClassesByQuota", () => {
  it("splits a pool into four equal classes", () => {
    const { counts } = assignClassesByQuota(pool(Array.from({ length: 200 }, (_, i) => 90 - i * 0.2)))
    expect(counts["world-class"]).toBe(50)
    expect(counts.elite).toBe(50)
    expect(counts["first-team"]).toBe(50)
    expect(counts["squad-player"]).toBe(50)
  })

  it("ranks by rating, best first", () => {
    const { assignments } = assignClassesByQuota(pool([91, 88, 85, 82, 79, 76, 73, 70]))
    expect(assignments.get("p000")).toBe("world-class")
    expect(assignments.get("p001")).toBe("world-class")
    expect(assignments.get("p006")).toBe("squad-player")
    expect(assignments.get("p007")).toBe("squad-player")
  })

  it("gives the remainder to the lowest class, not the highest", () => {
    // 203 players: 50 each in the top three, 53 squad players. The
    // other way round means more gold cards than grey, which inverts
    // the scarcity the supply caps exist to create.
    const { counts } = assignClassesByQuota(pool(Array.from({ length: 203 }, (_, i) => 90 - i * 0.1)))
    expect(counts["world-class"]).toBe(50)
    expect(counts.elite).toBe(50)
    expect(counts["first-team"]).toBe(50)
    expect(counts["squad-player"]).toBe(53)
  })

  it("is deterministic when ratings tie", () => {
    // Every player on 80. Without a tie-break the split depends on
    // input order, and a player silently changes class between
    // ingests — after cards have already been minted at the old one.
    const flat = pool(Array(80).fill(80))
    const a = assignClassesByQuota(flat)
    const b = assignClassesByQuota([...flat].reverse())
    for (const p of flat) {
      expect(a.assignments.get(p.id)).toBe(b.assignments.get(p.id))
    }
  })

  it("reports where the cuts fell", () => {
    const { ranges } = assignClassesByQuota(pool([90, 89, 88, 87, 80, 79, 78, 77]))
    expect(ranges["world-class"]).toEqual({ min: 89, max: 90 })
    expect(ranges["squad-player"]).toEqual({ min: 77, max: 78 })
  })

  it("assigns every player exactly once", () => {
    const p = pool(Array.from({ length: 97 }, (_, i) => 90 - i * 0.3))
    const { assignments, counts } = assignClassesByQuota(p)
    expect(assignments.size).toBe(97)
    expect(CLASS_ORDER.reduce((n, c) => n + counts[c], 0)).toBe(97)
  })

  it("puts everyone in the bottom class rather than dividing by zero on a tiny pool", () => {
    const { counts } = assignClassesByQuota(pool([90, 80, 70]))
    expect(counts["squad-player"]).toBe(3)
  })

  it("handles an empty pool", () => {
    const { assignments, ordered } = assignClassesByQuota([])
    expect(assignments.size).toBe(0)
    expect(ordered).toHaveLength(0)
  })

  it("keeps a locked player's class no matter where they now rank", () => {
    // A card's class is baked into an on-chain supply cap the contract
    // refuses to re-register. Reclassifying a minted player would put
    // the database and the chain into permanent disagreement about how
    // many of that card can exist.
    const p = pool([90, 88, 86, 84, 82, 80, 78, 76])
    const locked = new Map([["p000", "squad-player" as const]])
    const { assignments } = assignClassesByQuota(p, { locked })
    expect(assignments.get("p000")).toBe("squad-player")
  })

  it("quotas everyone who isn't locked", () => {
    // Four locked, eight free: the free eight split two per class, and
    // the locked four sit wherever they already were.
    const p = pool([95, 94, 93, 92, 90, 88, 86, 84, 82, 80, 78, 76])
    const locked = new Map([
      ["p000", "squad-player" as const],
      ["p001", "squad-player" as const],
      ["p002", "squad-player" as const],
      ["p003", "squad-player" as const],
    ])
    const { assignments, counts } = assignClassesByQuota(p, { locked })
    expect(counts["squad-player"]).toBe(4 + 2)
    expect(counts["world-class"]).toBe(2)
    // The best unlocked player takes the top class even though four
    // higher-rated players exist.
    expect(assignments.get("p004")).toBe("world-class")
  })

  it("is unchanged when nothing is locked", () => {
    const p = pool(Array.from({ length: 40 }, (_, i) => 90 - i * 0.5))
    const a = assignClassesByQuota(p)
    const b = assignClassesByQuota(p, { locked: new Map() })
    expect([...b.assignments]).toEqual([...a.assignments])
  })

  it("keeps every class exhausting at the same point, which is why quotas exist", () => {
    // The economy invariant: cap = pull rate × 1000, so a class of N
    // players runs dry after 1000 × N cards. Equal N is what makes
    // that the same number for every class.
    const { counts } = assignClassesByQuota(pool(Array.from({ length: 400 }, (_, i) => 95 - i * 0.1)))
    const exhaustsAfter = CLASS_ORDER.map(
      (c) => (counts[c] * CLASS_MAX_SUPPLY[c]) / CLASS_PULL_RATE[c],
    )
    for (const n of exhaustsAfter) expect(n).toBeCloseTo(exhaustsAfter[0], 6)
  })
})

describe("thresholdSplit", () => {
  it("shows the pyramid that fixed thresholds produce", () => {
    // The comparison the quota split exists to beat: a real squad list
    // under fixed cut-offs is bottom-heavy by an order of magnitude.
    const realistic = pool([
      ...Array(4).fill(88),
      ...Array(20).fill(84),
      ...Array(70).fill(78),
      ...Array(106).fill(70),
    ])
    const counts = thresholdSplit(realistic)
    expect(counts["world-class"]).toBe(4)
    expect(counts["squad-player"]).toBe(106)
    expect(counts["squad-player"] / counts["world-class"]).toBeGreaterThan(20)
  })
})

/** Ratings spread across `clubs` clubs, `perClub` players each. */
function candidates(clubs: number, perClub: number) {
  const out: Array<{ id: string; rating: number; clubId: string; position: string }> = []
  for (let c = 0; c < clubs; c++) {
    for (let i = 0; i < perClub; i++) {
      out.push({
        id: `c${c}-p${i}`,
        // Club 0 is the strongest, and within a club the first player
        // is the best — so a naive top-N picks club 0 entirely.
        rating: 90 - c * 0.4 - i * 0.5,
        clubId: `club-${c}`,
        position: ["GK", "DEF", "MID", "FWD"][i % 4],
      })
    }
  }
  return out
}

describe("selectLaunchPool", () => {
  it("rounds the pool down to a multiple of four so quotas come out even", () => {
    const { pool: chosen } = selectLaunchPool(candidates(98, 25), {
      size: 202,
      maxPerClub: 6,
      minPerClub: 2,
    })
    expect(chosen).toHaveLength(200)
  })

  it("spreads across clubs instead of taking the strongest six", () => {
    const { pool: chosen, clubsRepresented } = selectLaunchPool(candidates(98, 25), {
      size: 200,
      maxPerClub: 6,
      minPerClub: 2,
    })
    expect(clubsRepresented).toBeGreaterThan(90)
    const perClub = new Map<string, number>()
    for (const p of chosen) perClub.set(p.clubId, (perClub.get(p.clubId) ?? 0) + 1)
    expect(Math.max(...perClub.values())).toBeLessThanOrEqual(6)
  })

  it("never exceeds the per-club ceiling when filling by rating", () => {
    const { pool: chosen } = selectLaunchPool(candidates(20, 30), {
      size: 200,
      maxPerClub: 5,
      minPerClub: 1,
    })
    const perClub = new Map<string, number>()
    for (const p of chosen) perClub.set(p.clubId, (perClub.get(p.clubId) ?? 0) + 1)
    expect(Math.max(...perClub.values())).toBeLessThanOrEqual(5)
  })

  it("scales the floor down rather than starving the weakest clubs", () => {
    // 98 clubs and a 100-player pool can't give everyone two. Without
    // scaling, the first 50 clubs take everything and the rest — the
    // weaker half of the five leagues — appear on no card at all.
    const { pool: chosen, clubsRepresented } = selectLaunchPool(candidates(98, 25), {
      size: 100,
      maxPerClub: 6,
      minPerClub: 2,
    })
    expect(chosen).toHaveLength(100)
    expect(clubsRepresented).toBeGreaterThanOrEqual(98)
  })

  it("produces a pool that spans the real rating range", () => {
    // This is the point of spreading: a top-200-by-rating pool is
    // uniformly excellent, so cutting it into four classes makes
    // "squad player" mean an 84-rated international. A spread pool has
    // a genuine bottom quarter.
    const all = candidates(98, 25)
    const { pool: chosen } = selectLaunchPool(all, { size: 200, maxPerClub: 6, minPerClub: 2 })
    const spread = Math.max(...chosen.map((p) => p.rating)) - Math.min(...chosen.map((p) => p.rating))
    const naive = all.slice().sort((a, b) => b.rating - a.rating).slice(0, 200)
    const naiveSpread = Math.max(...naive.map((p) => p.rating)) - Math.min(...naive.map((p) => p.rating))
    expect(spread).toBeGreaterThan(naiveSpread)
  })

  it("counts positions so the operator can see the pool is playable", () => {
    const { positionCounts } = selectLaunchPool(candidates(98, 25), {
      size: 200,
      maxPerClub: 6,
      minPerClub: 2,
    })
    for (const pos of ["GK", "DEF", "MID", "FWD"]) {
      expect(positionCounts[pos] ?? 0).toBeGreaterThan(0)
    }
  })

  it("returns everything available when the pool is smaller than the target", () => {
    const { pool: chosen } = selectLaunchPool(candidates(3, 4), {
      size: 200,
      maxPerClub: 6,
      minPerClub: 2,
    })
    expect(chosen.length).toBeLessThanOrEqual(12)
    expect(new Set(chosen.map((p) => p.id)).size).toBe(chosen.length)
  })

  it("never picks the same player twice", () => {
    const { pool: chosen } = selectLaunchPool(candidates(50, 20), {
      size: 400,
      maxPerClub: 10,
      minPerClub: 2,
    })
    expect(new Set(chosen.map((p) => p.id)).size).toBe(chosen.length)
  })
})
