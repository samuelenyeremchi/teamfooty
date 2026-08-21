import { describe, it, expect } from "vitest"
import type { RawMatchStats } from "../scoring"
import {
  scoreLineup,
  scoreCristianos,
  scoreLionels,
  scoreSergios,
  scoreNgolos,
  scoreThibauts,
  getScorer,
  ACTIVE_SCORER_COMP_IDS,
} from "./index"
import { ACTIVE_COMPETITIONS } from "../competitions-meta"
import type { Position } from "@/types"

// Per-comp scoring rules from the WC '26 spec. Each test is one event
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

describe("scoreLineup — wraps legacy fantasy scoring", () => {
  it("matches calculateMatchPoints for a 90-minute appearance", () => {
    expect(scoreLineup(zeroStats("MID", 90))).toBe(2)
  })

  it("awards position-weighted goals (FWD = 4, MID = 5, DEF = 6, GK = 10)", () => {
    const fwdGoal = zeroStats("FWD"); fwdGoal.goals = 1
    const midGoal = zeroStats("MID"); midGoal.goals = 1
    const defGoal = zeroStats("DEF"); defGoal.goals = 1
    const gkGoal = zeroStats("GK"); gkGoal.goals = 1
    // appearance (2) + goal value
    expect(scoreLineup(fwdGoal)).toBeCloseTo(2 + 4)
    expect(scoreLineup(midGoal)).toBeCloseTo(2 + 5)
    expect(scoreLineup(defGoal)).toBeCloseTo(2 + 6)
    expect(scoreLineup(gkGoal)).toBeCloseTo(2 + 10)
  })

  it("ignores dropped Opta-only fields", () => {
    const s = zeroStats("DEF"); s.goals = 1; s.clearances = 10; s.errorsLeadingToGoal = 1
    // appearance (2) + DEF goal (6) — clearances + errorsLeadingToGoal dropped
    expect(scoreLineup(s)).toBeCloseTo(2 + 6)
  })

  it("MID 85%+ pass completion gives +1", () => {
    const s = zeroStats("MID", 90); s.passCompletionPct = 87
    // appearance (2) + 85%+ bonus (1)
    expect(scoreLineup(s)).toBeCloseTo(3)
  })

  it("FWD shot on target is +1 each", () => {
    const s = zeroStats("FWD", 90); s.shotsOnTarget = 3
    // appearance (2) + 3 × +1
    expect(scoreLineup(s)).toBeCloseTo(5)
  })

  it("FWD successful dribble is +1 each", () => {
    const s = zeroStats("FWD", 90); s.dribblesCompleted = 4
    // appearance (2) + 4 × +1
    expect(scoreLineup(s)).toBeCloseTo(6)
  })

  it("MID tackle won + interception each +0.5", () => {
    const s = zeroStats("MID", 90); s.tacklesWon = 4; s.interceptions = 3
    // appearance (2) + 4 × 0.5 + 3 × 0.5
    expect(scoreLineup(s)).toBeCloseTo(5.5)
  })

  it("no MOTM bonus", () => {
    const s = zeroStats("FWD", 90); s.manOfTheMatch = true
    // appearance only — MOTM dropped from scoring
    expect(scoreLineup(s)).toBeCloseTo(2)
  })
})

describe("scoreCristianos — open-play vs penalty goals", () => {
  it("4 pts per open-play goal", () => {
    const s = zeroStats("FWD"); s.goals = 2
    expect(scoreCristianos(s)).toBe(8)
  })

  it("2 pts per penalty goal (subset of goals)", () => {
    const s = zeroStats("FWD"); s.goals = 1; s.penaltyGoals = 1
    expect(scoreCristianos(s)).toBe(2)
  })

  it("mixed goal types compose correctly", () => {
    // Hat-trick: 2 open-play + 1 penalty = 4×2 + 2×1 = 10
    const s = zeroStats("FWD"); s.goals = 3; s.penaltyGoals = 1
    expect(scoreCristianos(s)).toBe(10)
  })

  it("0 goals → 0 pts", () => {
    const s = zeroStats("FWD")
    expect(scoreCristianos(s)).toBe(0)
  })

  it("ignores assists, cards, appearance", () => {
    const s = zeroStats("FWD"); s.assists = 3; s.yellowCards = 1; s.minutesPlayed = 90
    expect(scoreCristianos(s)).toBe(0)
  })
})

describe("scoreLionels — assists + key passes", () => {
  it("4 pts per assist", () => {
    const s = zeroStats("MID"); s.assists = 3
    expect(scoreLionels(s)).toBe(12)
  })

  it("1 pt per key pass", () => {
    const s = zeroStats("MID"); s.keyPasses = 4
    expect(scoreLionels(s)).toBe(4)
  })

  it("assists + key passes stack additively", () => {
    const s = zeroStats("MID"); s.assists = 2; s.keyPasses = 3
    expect(scoreLionels(s)).toBe(11)
  })

  it("ignores goals, cards, appearance", () => {
    const s = zeroStats("MID"); s.goals = 2; s.yellowCards = 1; s.minutesPlayed = 90
    expect(scoreLionels(s)).toBe(0)
  })

  it("position-agnostic (a defender who creates scores normally)", () => {
    const s = zeroStats("DEF"); s.assists = 1; s.keyPasses = 2
    expect(scoreLionels(s)).toBe(6)
  })
})

describe("scoreNgolos — defensive actions (tackle/intercept/block)", () => {
  it("1 pt per tackle won", () => {
    const s = zeroStats("DEF"); s.tacklesWon = 5
    expect(scoreNgolos(s)).toBe(5)
  })

  it("1 pt per interception", () => {
    const s = zeroStats("DEF"); s.interceptions = 3
    expect(scoreNgolos(s)).toBe(3)
  })

  it("1 pt per block", () => {
    const s = zeroStats("DEF"); s.blocks = 2
    expect(scoreNgolos(s)).toBe(2)
  })

  it("composes a busy CB performance", () => {
    // Van Dijk @ 4 tackles, 2 intercepts, 2 blocks = 4 + 2 + 2 = 8
    const s = zeroStats("DEF"); s.tacklesWon = 4; s.interceptions = 2; s.blocks = 2
    expect(scoreNgolos(s)).toBe(8)
  })

  it("ignores clearances + goal-line clearances (dropped from scoring)", () => {
    const s = zeroStats("DEF"); s.clearances = 10; s.goalLineClearances = 2
    expect(scoreNgolos(s)).toBe(0)
  })

  it("ignores goals, assists, GK-only fields", () => {
    const s = zeroStats("DEF"); s.goals = 1; s.assists = 1; s.saves = 5
    expect(scoreNgolos(s)).toBe(0)
  })
})

describe("scoreSergios — card-magnet defenders", () => {
  it("2 pts per yellow card earned", () => {
    const s = zeroStats("DEF"); s.yellowCards = 1
    expect(scoreSergios(s)).toBe(2)
  })

  it("5 pts per red card earned", () => {
    const s = zeroStats("DEF"); s.redCards = 1
    expect(scoreSergios(s)).toBe(5)
  })

  it("yellow + red stack", () => {
    const s = zeroStats("DEF"); s.yellowCards = 2; s.redCards = 1
    expect(scoreSergios(s)).toBe(9)
  })

  it("ignores goals, assists, defensive actions", () => {
    const s = zeroStats("DEF"); s.goals = 1; s.assists = 1; s.tacklesWon = 5
    expect(scoreSergios(s)).toBe(0)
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
    const s = zeroStats("GK"); s.saves = 9; s.cleanSheet = true; s.penaltySaves = 1
    expect(scoreThibauts(s)).toBe(17)
  })

  it("ignores outfield stats", () => {
    const s = zeroStats("GK"); s.goals = 1; s.assists = 1; s.tacklesWon = 5
    expect(scoreThibauts(s)).toBe(0)
  })
})

describe("scoring registry", () => {
  it("getScorer returns the correct scorer for each active comp", () => {
    expect(getScorer("s2627-peps")).toBe(scoreLineup)
    expect(getScorer("s2627-carlos")).toBe(scoreLineup)
    expect(getScorer("s2627-cristianos")).toBe(scoreCristianos)
    expect(getScorer("s2627-lionels")).toBe(scoreLionels)
    expect(getScorer("s2627-ngolos")).toBe(scoreNgolos)
    expect(getScorer("s2627-thibauts")).toBe(scoreThibauts)
  })

  it("shares one scorer across both lineup comps", () => {
    // Pep's and Carlo's differ in which fixtures feed them, not in how
    // a performance is valued. Two copies could drift; one cannot.
    expect(getScorer("s2627-peps")).toBe(getScorer("s2627-carlos"))
  })

  it("returns null for parked comps", () => {
    expect(getScorer("s2627-sergios")).toBeNull()
    expect(getScorer("s2627-juninhos")).toBeNull()
    expect(getScorer("s2627-lukas")).toBeNull()
  })

  it("keeps Sergio's scorer importable even though it is unregistered", () => {
    // Parking is a registry omission, not a deletion — reviving the
    // comp should stay a one-line change.
    expect(typeof scoreSergios).toBe("function")
  })

  it("returns null for unknown comp ids", () => {
    expect(getScorer("nonexistent")).toBeNull()
  })

  it("ACTIVE_SCORER_COMP_IDS lists exactly the 6 live comps", () => {
    expect(ACTIVE_SCORER_COMP_IDS).toHaveLength(6)
    expect(ACTIVE_SCORER_COMP_IDS).toContain("s2627-peps")
    expect(ACTIVE_SCORER_COMP_IDS).toContain("s2627-carlos")
    expect(ACTIVE_SCORER_COMP_IDS).not.toContain("s2627-sergios")
    expect(ACTIVE_SCORER_COMP_IDS).not.toContain("s2627-juninhos")
    expect(ACTIVE_SCORER_COMP_IDS).not.toContain("s2627-lukas")
  })

  it("agrees with competitions-meta on which comps are live", () => {
    // The two lists are maintained separately; drift between them
    // means a comp renders in the UI but never scores, or vice versa.
    const activeMetaIds = ACTIVE_COMPETITIONS.map((c) => c.id).sort()
    expect([...ACTIVE_SCORER_COMP_IDS].sort()).toEqual(activeMetaIds)
  })
})
