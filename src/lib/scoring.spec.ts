import { describe, it, expect } from "vitest"
import {
  calculateMatchPoints,
  applyCaptainMultiplier,
  calculateWeightedScore,
  classifyMatchday,
  type RawMatchStats,
} from "./scoring"
import { Position } from "@/types"

// Scoring invariants from the rulebook. Each test is a single
// position × event reconstruction so when a regression hits, the failing
// assertion names the rule that broke.
//
// Pattern: `zeroStats({ position })` gives a baseline with zero everything,
// then each test twiddles only the field under test + the required
// `minutesPlayed` so the appearance bonus doesn't confound the assert.

function zeroStats(position: Position, minutesPlayed: number = 90): RawMatchStats {
  return {
    playerId: "p",
    matchId: "m",
    position,
    minutesPlayed,
    goals: 0,
    assists: 0,
    yellowCards: 0,
    redCards: 0,
    ownGoals: 0,
    cleanSheet: false,
    saves: 0,
    goalsConceded: 0,
    penaltySaves: 0,
    tacklesWon: 0,
    interceptions: 0,
    blocks: 0,
    clearances: 0,
    chancesCreated: 0,
    keyPasses: 0,
    throughBalls: 0,
    dribblesCompleted: 0,
    passCompletionPct: 0,
    shotsOnTarget: 0,
    bigChancesMissed: 0,
    dribbledPast: 0,
    errorsLeadingToGoal: 0,
    manOfTheMatch: false,
    goalsInBox: 0,
    goalsOutsideBox: 0,
    freekickGoals: 0,
    penaltyGoals: 0,
    bigChancesCreated: 0,
    goalLineClearances: 0,
  }
}

describe("calculateMatchPoints — appearance", () => {
  it("awards 2 pts for 60+ minutes", () => {
    expect(calculateMatchPoints(zeroStats("MID", 90))).toBe(2)
    expect(calculateMatchPoints(zeroStats("MID", 60))).toBe(2)
  })

  it("awards 1 pt for <60 minutes but >0", () => {
    expect(calculateMatchPoints(zeroStats("MID", 59))).toBe(1)
    expect(calculateMatchPoints(zeroStats("MID", 1))).toBe(1)
  })

  it("awards 0 pts for no minutes played", () => {
    expect(calculateMatchPoints(zeroStats("MID", 0))).toBe(0)
  })
})

describe("calculateMatchPoints — goals (position-weighted)", () => {
  it("FWD goal = 4", () => {
    const s = zeroStats("FWD"); s.goals = 1
    expect(calculateMatchPoints(s)).toBe(2 + 4) // appearance + goal
  })
  it("MID goal = 5", () => {
    const s = zeroStats("MID"); s.goals = 1
    expect(calculateMatchPoints(s)).toBe(2 + 5)
  })
  it("DEF goal = 6 (plus clean-sheet if applicable)", () => {
    const s = zeroStats("DEF"); s.goals = 1
    expect(calculateMatchPoints(s)).toBe(2 + 6)
  })
  it("GK goal = 10 (rare but possible)", () => {
    const s = zeroStats("GK"); s.goals = 1
    expect(calculateMatchPoints(s)).toBe(2 + 10)
  })
})

describe("calculateMatchPoints — universal events", () => {
  it("assist = 3 pts", () => {
    const s = zeroStats("MID"); s.assists = 1
    expect(calculateMatchPoints(s)).toBe(2 + 3)
  })
  it("yellow card = -1", () => {
    const s = zeroStats("MID"); s.yellowCards = 1
    expect(calculateMatchPoints(s)).toBe(2 - 1)
  })
  it("red card = -3", () => {
    const s = zeroStats("MID"); s.redCards = 1
    expect(calculateMatchPoints(s)).toBe(2 - 3)
  })
  it("own goal = -2", () => {
    const s = zeroStats("DEF"); s.ownGoals = 1
    expect(calculateMatchPoints(s)).toBe(2 - 2)
  })
  // MOTM bonus dropped — FIFA-awarded MOTM isn't sourceable from
  // the data feed; passing the field still type-checks but should
  // contribute 0 points.
  it("MOTM flag contributes nothing", () => {
    const s = zeroStats("MID"); s.manOfTheMatch = true
    expect(calculateMatchPoints(s)).toBe(2)
  })
})

describe("calculateMatchPoints — GK-specific", () => {
  it("clean sheet = +4", () => {
    const s = zeroStats("GK"); s.cleanSheet = true
    expect(calculateMatchPoints(s)).toBe(2 + 4)
  })
  it("3 saves = +1, <3 saves = 0 (floor division)", () => {
    const a = zeroStats("GK"); a.saves = 3
    expect(calculateMatchPoints(a)).toBe(2 + 1)
    const b = zeroStats("GK"); b.saves = 2
    expect(calculateMatchPoints(b)).toBe(2)
  })
  it("penalty save = +5", () => {
    const s = zeroStats("GK"); s.penaltySaves = 1
    expect(calculateMatchPoints(s)).toBe(2 + 5)
  })
  it("2 goals conceded = -1 (floor division)", () => {
    const a = zeroStats("GK"); a.goalsConceded = 2
    expect(calculateMatchPoints(a)).toBe(2 - 1)
    const b = zeroStats("GK"); b.goalsConceded = 1
    expect(calculateMatchPoints(b)).toBe(2)
  })
})

describe("calculateMatchPoints — DEF-specific", () => {
  it("clean sheet = +4", () => {
    const s = zeroStats("DEF"); s.cleanSheet = true
    expect(calculateMatchPoints(s)).toBe(2 + 4)
  })
  it("tackle / interception / block = +0.5 each", () => {
    const s = zeroStats("DEF")
    s.tacklesWon = 2; s.interceptions = 2; s.blocks = 2
    expect(calculateMatchPoints(s)).toBe(2 + 3) // 6 actions × 0.5
  })
  // Clearances, dribbled-past, and errors-leading-to-goal dropped —
  // not exposed by API-Football paid tier (Opta-only). Setting them
  // in stats should be a no-op.
  it("clearances no longer scored", () => {
    const s = zeroStats("DEF"); s.clearances = 10
    expect(calculateMatchPoints(s)).toBe(2)
  })
  it("dribbled-past no longer scored", () => {
    const s = zeroStats("DEF"); s.dribbledPast = 2
    expect(calculateMatchPoints(s)).toBe(2)
  })
})

describe("calculateMatchPoints — MID-specific", () => {
  it("key pass = +1 (absorbs old chance-created weight)", () => {
    const s = zeroStats("MID"); s.keyPasses = 2
    expect(calculateMatchPoints(s)).toBe(2 + 2)
  })
  it("tackle / interception = +0.5 each", () => {
    const s = zeroStats("MID"); s.tacklesWon = 2; s.interceptions = 2
    expect(calculateMatchPoints(s)).toBe(2 + 2) // 4 actions × 0.5
  })
  it("dribble = +0.5", () => {
    const s = zeroStats("MID"); s.dribblesCompleted = 2
    expect(calculateMatchPoints(s)).toBe(2 + 1)
  })
  it("85%+ pass completion = +1, <85% = 0", () => {
    const hi = zeroStats("MID"); hi.passCompletionPct = 85
    expect(calculateMatchPoints(hi)).toBe(2 + 1)
    const lo = zeroStats("MID"); lo.passCompletionPct = 84.9
    expect(calculateMatchPoints(lo)).toBe(2)
  })
  // chancesCreated + throughBalls dropped — API-Football paid only
  // exposes passes.key (== keyPasses) and through balls aren't broken
  // out separately.
  it("chancesCreated no longer scored", () => {
    const s = zeroStats("MID"); s.chancesCreated = 5
    expect(calculateMatchPoints(s)).toBe(2)
  })
  it("throughBalls no longer scored", () => {
    const s = zeroStats("MID"); s.throughBalls = 3
    expect(calculateMatchPoints(s)).toBe(2)
  })
})

describe("calculateMatchPoints — FWD-specific", () => {
  it("shot on target = +1", () => {
    const s = zeroStats("FWD"); s.shotsOnTarget = 2
    expect(calculateMatchPoints(s)).toBe(2 + 2)
  })
  it("dribble = +1", () => {
    const s = zeroStats("FWD"); s.dribblesCompleted = 2
    expect(calculateMatchPoints(s)).toBe(2 + 2)
  })
  it("key pass = +1", () => {
    const s = zeroStats("FWD"); s.keyPasses = 2
    expect(calculateMatchPoints(s)).toBe(2 + 2)
  })
  // bigChancesMissed + chancesCreated dropped — Opta-only / paid-tier
  // gaps; the FWD ledger relies on shots, dribbles, key passes.
  it("bigChancesMissed no longer scored", () => {
    const s = zeroStats("FWD"); s.bigChancesMissed = 3
    expect(calculateMatchPoints(s)).toBe(2)
  })
  it("chancesCreated no longer scored", () => {
    const s = zeroStats("FWD"); s.chancesCreated = 3
    expect(calculateMatchPoints(s)).toBe(2)
  })
})

describe("calculateMatchPoints — reconstructed real cases", () => {
  // Messi vs France 2022 WC Final (FWD, 120 min, 2 goals, 0 assists, 0 cards).
  // Post-MOTM-removal: 2 (appearance) + 8 (2 goals × 4) = 10.
  // Shots / dribbles / key passes held at 0 so the number is deterministic.
  it("Messi-ish 2-goal forward = 10", () => {
    const s = zeroStats("FWD", 120)
    s.goals = 2
    expect(calculateMatchPoints(s)).toBe(10)
  })

  // Martinez GK, 1 clean sheet, 3 saves, 1 penalty save. 2 + 4 + 1 + 5 = 12.
  it("Emi-Martinez-ish GK clean sheet + pen save = 12", () => {
    const s = zeroStats("GK", 120)
    s.cleanSheet = true
    s.saves = 3
    s.penaltySaves = 1
    expect(calculateMatchPoints(s)).toBe(12)
  })
})

describe("applyCaptainMultiplier", () => {
  it("multiplies by 1.5 when captain", () => {
    expect(applyCaptainMultiplier(10, true)).toBe(15)
    expect(applyCaptainMultiplier(4, true)).toBe(6)
  })
  it("passes through unchanged when not captain", () => {
    expect(applyCaptainMultiplier(10, false)).toBe(10)
  })
})

describe("calculateWeightedScore (per-competition stage weights)", () => {
  it("weights a single-stage comp flat — a plain sum", () => {
    // Pep's and the stat comps run over a league with no stage
    // boundary, so neither term is discounted.
    expect(calculateWeightedScore(100, 0, "s2627-peps")).toBe(100)
    expect(calculateWeightedScore(60, 40, "s2627-peps")).toBe(100)
  })

  it("defaults to flat when no comp is given", () => {
    // The cross-comp user rollup omits compId deliberately.
    expect(calculateWeightedScore(60, 40)).toBe(100)
  })

  it("applies 40/60 to the two-phase comp", () => {
    // Carlo's has a real UCL league-phase → knockout split.
    expect(calculateWeightedScore(100, 100, "s2627-carlos")).toBe(100)
    expect(calculateWeightedScore(0, 100, "s2627-carlos")).toBe(60)
    expect(calculateWeightedScore(100, 0, "s2627-carlos")).toBe(40)
  })

  it("rounds to 1 decimal", () => {
    // 37 * 0.40 + 41 * 0.60 = 14.8 + 24.6 = 39.4
    expect(calculateWeightedScore(37, 41, "s2627-carlos")).toBe(39.4)
  })

  it("treats an unknown comp as single-stage rather than throwing", () => {
    expect(calculateWeightedScore(50, 50, "s2627-does-not-exist")).toBe(100)
  })
})

describe("classifyMatchday", () => {
  it("buckets group stage (1-3) as 'group'", () => {
    expect(classifyMatchday(1)).toBe("group")
    expect(classifyMatchday(2)).toBe("group")
    expect(classifyMatchday(3)).toBe("group")
  })
  it("buckets knockout (4-9) as 'knockout'", () => {
    // 4=R32, 5=R16, 6=QF, 7=SF, 8=3rd place, 9=Final.
    // The 9-matchday model accommodates the 3rd-place playoff.
    expect(classifyMatchday(4)).toBe("knockout")
    expect(classifyMatchday(5)).toBe("knockout")
    expect(classifyMatchday(8)).toBe("knockout")
    expect(classifyMatchday(9)).toBe("knockout")
  })
  it("returns 'unknown' for out-of-range or non-finite", () => {
    expect(classifyMatchday(0)).toBe("unknown")
    expect(classifyMatchday(10)).toBe("unknown")
    expect(classifyMatchday(-1)).toBe("unknown")
    expect(classifyMatchday(NaN)).toBe("unknown")
    expect(classifyMatchday(Infinity)).toBe("unknown")
  })
})
