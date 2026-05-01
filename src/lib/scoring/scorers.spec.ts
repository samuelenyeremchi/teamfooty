import { describe, it, expect } from "vitest"
import type { RawMatchStats } from "../scoring"
import {
  scoreVicentes,
  scoreCristianos,
  scoreLionels,
  scoreLukas,
  scoreNgolos,
  scoreThibauts,
  getScorer,
  ACTIVE_SCORER_COMP_IDS,
} from "./index"
import type { Position } from "@/types"

// Per-comp scoring rules from WC_BUILD_PLAN.md. Each test is one event
// reconstruction so a regression names the exact rule that broke.

function zeroStats(position: Position = "MID", minutesPlayed: number = 90): RawMatchStats {
  return {
    playerId: "p", matchId: "m", position, minutesPlayed,
    goals: 0, assists: 0, yellowCards: 0, redCards: 0, ownGoals: 0,
    cleanSheet: false, saves: 0, goalsConceded: 0, penaltySaves: 0,
    tacklesWon: 0, interceptions: 0, blocks: 0, clearances: 0,
    chancesCreated: 0, keyPasses: 0, throughBalls: 0,
    dribblesCompleted: 0, passCompletionPct: 0, shotsOnTarget: 0,
    bigChancesMissed: 0, dribbledPast: 0, errorsLeadingToGoal: 0,
    manOfTheMatch: false,
    goalsInBox: 0, goalsOutsideBox: 0, freekickGoals: 0, penaltyGoals: 0,
    bigChancesCreated: 0, goalLineClearances: 0,
  }
}

describe("scoreVicentes — wraps legacy fantasy scoring", () => {
  it("matches calculateMatchPoints for a 90-minute appearance", () => {
    expect(scoreVicentes(zeroStats("MID", 90))).toBe(2)
  })

  it("awards position-weighted goals (FWD = 4, MID = 5, DEF = 6, GK = 10)", () => {
    const fwdGoal = zeroStats("FWD"); fwdGoal.goals = 1
    const midGoal = zeroStats("MID"); midGoal.goals = 1
    const defGoal = zeroStats("DEF"); defGoal.goals = 1
    const gkGoal = zeroStats("GK"); gkGoal.goals = 1
    // appearance (2) + goal value
    expect(scoreVicentes(fwdGoal)).toBeCloseTo(2 + 4)
    expect(scoreVicentes(midGoal)).toBeCloseTo(2 + 5)
    expect(scoreVicentes(defGoal)).toBeCloseTo(2 + 6)
    expect(scoreVicentes(gkGoal)).toBeCloseTo(2 + 10)
  })

  it("ignores paid-API fields (no double-count)", () => {
    const s = zeroStats("FWD"); s.goals = 1; s.goalsInBox = 1; s.bigChancesCreated = 5
    // Should be appearance (2) + FWD goal (4) — Vicente's never reads
    // the paid-API breakdowns.
    expect(scoreVicentes(s)).toBeCloseTo(2 + 4)
  })
})

describe("scoreCristianos — goals breakdown", () => {
  it("3 pts per in-box goal", () => {
    const s = zeroStats("FWD"); s.goalsInBox = 2
    expect(scoreCristianos(s)).toBe(6)
  })

  it("4 pts per outside-box goal", () => {
    const s = zeroStats("MID"); s.goalsOutsideBox = 2
    expect(scoreCristianos(s)).toBe(8)
  })

  it("5 pts per free-kick goal", () => {
    const s = zeroStats("MID"); s.freekickGoals = 1
    expect(scoreCristianos(s)).toBe(5)
  })

  it("2 pts per penalty goal", () => {
    const s = zeroStats("FWD"); s.penaltyGoals = 3
    expect(scoreCristianos(s)).toBe(6)
  })

  it("composes mixed goal types correctly", () => {
    // Mbappé final hat-trick reconstruction: 1 in-box + 1 outside + 1 pen = 3+4+2 = 9
    const s = zeroStats("FWD")
    s.goalsInBox = 1; s.goalsOutsideBox = 1; s.penaltyGoals = 1
    expect(scoreCristianos(s)).toBe(9)
  })

  it("ignores total-goals field (only breakdown counts)", () => {
    // Total goals=2 but no breakdown set → score is 0. The breakdown is
    // the source of truth. Free-tier matches with goals=2 but breakdown=0
    // produce 0 points — by design.
    const s = zeroStats("FWD"); s.goals = 2
    expect(scoreCristianos(s)).toBe(0)
  })

  it("ignores assists, cards, MOTM, appearance", () => {
    const s = zeroStats("FWD")
    s.assists = 3; s.yellowCards = 1; s.manOfTheMatch = true; s.minutesPlayed = 90
    expect(scoreCristianos(s)).toBe(0)
  })
})

describe("scoreLionels — assists only", () => {
  it("4 pts per assist", () => {
    const s = zeroStats("MID"); s.assists = 3
    expect(scoreLionels(s)).toBe(12)
  })

  it("ignores goals, cards, appearance — assists only", () => {
    const s = zeroStats("MID")
    s.goals = 2; s.yellowCards = 1; s.minutesPlayed = 90
    expect(scoreLionels(s)).toBe(0)
  })

  it("position-agnostic (a defender who assists scores normally)", () => {
    const s = zeroStats("DEF"); s.assists = 2
    expect(scoreLionels(s)).toBe(8)
  })
})

describe("scoreLukas — chances + big-chances created", () => {
  it("2 pts per chance created", () => {
    const s = zeroStats("MID"); s.chancesCreated = 4
    expect(scoreLukas(s)).toBe(8)
  })

  it("5 pts per big-chance created", () => {
    const s = zeroStats("MID"); s.bigChancesCreated = 2
    expect(scoreLukas(s)).toBe(10)
  })

  it("CC + big-CC stack additively", () => {
    const s = zeroStats("MID"); s.chancesCreated = 5; s.bigChancesCreated = 2
    expect(scoreLukas(s)).toBe(20) // 5×2 + 2×5
  })

  it("ignores goals, assists, defensive actions", () => {
    const s = zeroStats("MID")
    s.goals = 1; s.assists = 1; s.tacklesWon = 5
    expect(scoreLukas(s)).toBe(0)
  })
})

describe("scoreNgolos — defensive actions", () => {
  it("2 pts per tackle won", () => {
    const s = zeroStats("DEF"); s.tacklesWon = 5
    expect(scoreNgolos(s)).toBe(10)
  })

  it("2 pts per interception", () => {
    const s = zeroStats("DEF"); s.interceptions = 3
    expect(scoreNgolos(s)).toBe(6)
  })

  it("0.5 pts per clearance", () => {
    const s = zeroStats("DEF"); s.clearances = 8
    expect(scoreNgolos(s)).toBe(4)
  })

  it("3 pts per goal-line clearance", () => {
    const s = zeroStats("DEF"); s.goalLineClearances = 1
    expect(scoreNgolos(s)).toBe(3)
  })

  it("composes a typical CB performance", () => {
    // Van Dijk @ 4 tackles, 2 intercepts, 6 clearances = 8 + 4 + 3 = 15
    const s = zeroStats("DEF")
    s.tacklesWon = 4; s.interceptions = 2; s.clearances = 6
    expect(scoreNgolos(s)).toBe(15)
  })

  it("ignores goals, assists, GK-only fields", () => {
    const s = zeroStats("DEF")
    s.goals = 1; s.assists = 1; s.saves = 5
    expect(scoreNgolos(s)).toBe(0)
  })
})

describe("scoreThibauts — GK actions", () => {
  it("1 pt per save", () => {
    const s = zeroStats("GK"); s.saves = 7
    expect(scoreThibauts(s)).toBe(7)
  })

  it("5 pts per penalty save", () => {
    const s = zeroStats("GK"); s.penaltySaves = 1
    expect(scoreThibauts(s)).toBe(5)
  })

  it("3 pts for clean sheet (boolean flag, not multiplied)", () => {
    const s = zeroStats("GK"); s.cleanSheet = true
    expect(scoreThibauts(s)).toBe(3)
  })

  it("composes a busy-GK performance", () => {
    // 9 saves + clean sheet + pen save = 9 + 3 + 5 = 17
    const s = zeroStats("GK")
    s.saves = 9; s.cleanSheet = true; s.penaltySaves = 1
    expect(scoreThibauts(s)).toBe(17)
  })

  it("ignores outfield stats", () => {
    const s = zeroStats("GK")
    s.goals = 1; s.assists = 1; s.tacklesWon = 5
    expect(scoreThibauts(s)).toBe(0)
  })
})

describe("scoring registry", () => {
  it("getScorer returns the correct scorer for each active comp", () => {
    expect(getScorer("wc2026-vicentes")).toBe(scoreVicentes)
    expect(getScorer("wc2026-cristianos")).toBe(scoreCristianos)
    expect(getScorer("wc2026-lionels")).toBe(scoreLionels)
    expect(getScorer("wc2026-lukas")).toBe(scoreLukas)
    expect(getScorer("wc2026-ngolos")).toBe(scoreNgolos)
    expect(getScorer("wc2026-thibauts")).toBe(scoreThibauts)
  })

  it("returns null for placeholder comps (Juninho's, Sergio's)", () => {
    expect(getScorer("wc2026-juninhos")).toBeNull()
    expect(getScorer("wc2026-sergios")).toBeNull()
  })

  it("returns null for unknown comp ids", () => {
    expect(getScorer("nonexistent")).toBeNull()
  })

  it("ACTIVE_SCORER_COMP_IDS lists exactly the 6 active WC comps", () => {
    expect(ACTIVE_SCORER_COMP_IDS).toHaveLength(6)
    expect(ACTIVE_SCORER_COMP_IDS).toContain("wc2026-vicentes")
    expect(ACTIVE_SCORER_COMP_IDS).toContain("wc2026-cristianos")
    expect(ACTIVE_SCORER_COMP_IDS).not.toContain("wc2026-juninhos")
    expect(ACTIVE_SCORER_COMP_IDS).not.toContain("wc2026-sergios")
  })
})
