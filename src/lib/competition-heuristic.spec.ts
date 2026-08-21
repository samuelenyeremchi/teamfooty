import { describe, it, expect } from "vitest"
import type { Player, PlayerCard, PlayerRank, Position } from "@/types"
import {
  pickBestForComp,
  getPickConfig,
  type StatsHistory,
} from "./competition-heuristic"

// Heuristic test pattern: build a small inventory of cards with
// distinct positions / ratings, run the heuristic for each comp, and
// assert the top picks land where intended.

function mkPlayer(opts: {
  id: string
  name?: string
  position: Position
  rating: number
  rank?: PlayerRank
}): Player {
  return {
    id: opts.id,
    name: opts.name ?? opts.id,
    shortName: opts.name ?? opts.id,
    nationality: "France",
    nationalityCode: "FR",
    position: opts.position,
    rank: opts.rank ?? "elite",
    rating: opts.rating,
    stats: { pace: 80, shooting: 80, passing: 80, dribbling: 80, defending: 80, physical: 80 },
  }
}

function mkCard(player: Player, mintNumber = 1): PlayerCard {
  return {
    id: `card-${player.id}-${mintNumber}`,
    playerId: player.id,
    player,
    mintNumber,
    ownerId: "u1",
    isListed: false,
    acquiredAt: new Date(),
  }
}

// Realistic-ish small inventory mirroring an opened pack.
const inv = [
  mkCard(mkPlayer({ id: "fwd-99", position: "FWD", rating: 99 })),     // top forward
  mkCard(mkPlayer({ id: "fwd-88", position: "FWD", rating: 88 })),
  mkCard(mkPlayer({ id: "fwd-78", position: "FWD", rating: 78 })),
  mkCard(mkPlayer({ id: "mid-94", position: "MID", rating: 94 })),     // top midfielder
  mkCard(mkPlayer({ id: "mid-86", position: "MID", rating: 86 })),
  mkCard(mkPlayer({ id: "mid-77", position: "MID", rating: 77 })),
  mkCard(mkPlayer({ id: "def-92", position: "DEF", rating: 92 })),     // top defender
  mkCard(mkPlayer({ id: "def-82", position: "DEF", rating: 82 })),
  mkCard(mkPlayer({ id: "def-75", position: "DEF", rating: 75 })),
  mkCard(mkPlayer({ id: "gk-90",  position: "GK",  rating: 90 })),     // top GK
  mkCard(mkPlayer({ id: "gk-72",  position: "GK",  rating: 72 })),
  mkCard(mkPlayer({ id: "gk-68",  position: "GK",  rating: 68 })),     // third GK fills Thibaut's bench
]

describe("getPickConfig", () => {
  it("returns 3+2 for stat comps except Thibaut's", () => {
    expect(getPickConfig("s2627-cristianos")).toEqual({ starters: 3, bench: 2 })
    expect(getPickConfig("s2627-lionels")).toEqual({ starters: 3, bench: 2 })
    expect(getPickConfig("s2627-ngolos")).toEqual({ starters: 3, bench: 2 })
  })

  it("returns 2+1 for Thibaut's (GK supply constraint)", () => {
    expect(getPickConfig("s2627-thibauts")).toEqual({ starters: 2, bench: 1 })
  })

  it("returns null for both lineup comps (user-driven)", () => {
    // A pre-filled formation would be presumptuous where a pre-filled
    // stat pick is a convenience.
    expect(getPickConfig("s2627-peps")).toBeNull()
    expect(getPickConfig("s2627-carlos")).toBeNull()
  })

  it("returns null for parked comps", () => {
    expect(getPickConfig("s2627-sergios")).toBeNull()
    expect(getPickConfig("s2627-juninhos")).toBeNull()
    expect(getPickConfig("s2627-lukas")).toBeNull()
  })

  it("returns null for placeholder comps", () => {
    expect(getPickConfig("s2627-juninhos")).toBeNull()
    expect(getPickConfig("s2627-lukas")).toBeNull()
  })

  it("returns null for unknown comp ids", () => {
    expect(getPickConfig("nonexistent")).toBeNull()
  })
})

describe("pickBestForComp — Cristiano's Verdict", () => {
  it("ranks forwards highest, then mids, then defenders", () => {
    const result = pickBestForComp(inv, "s2627-cristianos")
    expect(result).not.toBeNull()
    // Top 3 starters should be the highest-affinity-rating combo.
    // FWDs win at rating 99 / 88 / 78 with affinity 1.0.
    // MID-94 = 94 × 0.7 = 65.8; FWD-78 = 78 × 1.0 = 78. So FWD-78 > MID-94.
    const starterIds = result!.starters.map((c) => c.player.id)
    expect(starterIds).toEqual(["fwd-99", "fwd-88", "fwd-78"])
    expect(result!.bench).toHaveLength(2)
  })

  it("returns null for Pep's (heuristic doesn't run)", () => {
    expect(pickBestForComp(inv, "s2627-peps")).toBeNull()
  })
})

describe("pickBestForComp — Lionel's Needle", () => {
  it("includes mids, fwds, and full-backs (assist-friendly)", () => {
    const result = pickBestForComp(inv, "s2627-lionels")
    expect(result).not.toBeNull()
    // Lionel's affinity: MID=1.0, FWD=0.9, DEF=0.7.
    // MID-94 = 94, FWD-99 = 89.1, DEF-92 = 64.4 → starters: mid-94, fwd-99, mid-86
    // mid-86 = 86; FWD-88 × 0.9 = 79.2 → mid-86 wins.
    const starterIds = result!.starters.map((c) => c.player.id)
    expect(starterIds[0]).toBe("mid-94")
  })
})

describe("pickBestForComp — Ngolo's Shield", () => {
  it("ranks defenders highest", () => {
    const result = pickBestForComp(inv, "s2627-ngolos")
    expect(result).not.toBeNull()
    // Ngolo's affinity: DEF=1.0, MID=0.8, FWD=0.2.
    // DEF-92 = 92, DEF-82 = 82, MID-94 × 0.8 = 75.2 → starters: def-92, def-82, mid-94
    const starterIds = result!.starters.map((c) => c.player.id)
    expect(starterIds.slice(0, 2)).toEqual(["def-92", "def-82"])
  })
})

describe("pickBestForComp — Thibaut's Wall", () => {
  it("filters out non-GKs entirely", () => {
    const result = pickBestForComp(inv, "s2627-thibauts")
    expect(result).not.toBeNull()
    const allIds = [...result!.starters, ...result!.bench].map((c) => c.player.id)
    expect(allIds.every((id) => id.startsWith("gk-"))).toBe(true)
  })

  it("picks 2 starters + 1 bench from GK inventory", () => {
    const result = pickBestForComp(inv, "s2627-thibauts")
    expect(result!.starters).toHaveLength(2)
    expect(result!.bench).toHaveLength(1)
  })

  it("ranks GKs by base rating", () => {
    const result = pickBestForComp(inv, "s2627-thibauts")
    const starterIds = result!.starters.map((c) => c.player.id)
    expect(starterIds).toEqual(["gk-90", "gk-72"])
  })

  it("returns partial picks when inventory is GK-poor", () => {
    const onlyOneGK = inv.filter((c) => c.player.id === "gk-90")
    const result = pickBestForComp(onlyOneGK, "s2627-thibauts")
    expect(result!.starters).toHaveLength(1)
    expect(result!.bench).toHaveLength(0)
  })
})

describe("pickBestForComp — stats history weighting", () => {
  it("real-world performance overrides position affinity", () => {
    // History: a defender has scored 5 goals and a forward
    // has scored 1. Cristiano's-relevant scoring: DEF = 5×4 = 20,
    // FWD = 1×4 = 4. Even at lower rating, the defender ranks higher.
    const history: StatsHistory = {
      "def-92": { goals: 5 },
      "fwd-99": { goals: 1 },
    }
    const result = pickBestForComp(inv, "s2627-cristianos", history)
    const top = result!.starters[0]
    expect(top.player.id).toBe("def-92")
  })

  it("falls back to position affinity when no history present for player", () => {
    // Empty history → pre-tournament behavior.
    const history: StatsHistory = {}
    const result = pickBestForComp(inv, "s2627-cristianos", history)
    const starterIds = result!.starters.map((c) => c.player.id)
    expect(starterIds[0]).toBe("fwd-99")
  })
})

describe("pickBestForComp — mint number tiebreaker", () => {
  it("older mints rank higher when scores are tied", () => {
    const player = mkPlayer({ id: "tied", position: "FWD", rating: 80 })
    const inventory = [
      mkCard(player, 999),   // newer
      mkCard(player, 1),     // oldest
      mkCard(player, 50),    // middle
    ]
    const result = pickBestForComp(inventory, "s2627-cristianos")
    expect(result!.starters[0].mintNumber).toBe(1)
    expect(result!.starters[1].mintNumber).toBe(50)
    expect(result!.starters[2].mintNumber).toBe(999)
  })
})
