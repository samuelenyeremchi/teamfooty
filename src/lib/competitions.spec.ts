import { describe, it, expect } from "vitest"
import { isCardEligibleIn, type Competition } from "./competitions"
import type { Player } from "@/types"

// Helpers — minimal Player shapes; only the fields isCardEligibleIn
// reads need to be populated.
function player(over: Partial<Player>): Player {
  return {
    id: "p-test",
    name: "Test Player",
    shortName: "Test",
    nationality: "Testland",
    nationalityCode: "TS",
    position: "FWD",
    rank: "elite",
    rating: 80,
    stats: { pace: 80, shooting: 80, passing: 80, dribbling: 80, defending: 80, physical: 80 },
    ...over,
  }
}

function competition(over: Partial<Competition>): Competition {
  return {
    id: "test",
    name: "Test",
    type: "world_cup",
    seasonId: null,
    startDate: null,
    endDate: null,
    participatingClubs: [],
    isPublic: true,
    parentCompetitionId: null,
    phase: "pre-start",
    ...over,
  }
}

describe("isCardEligibleIn — World Cup", () => {
  it("admits every nationality when participatingClubs is empty", () => {
    const wc = competition({ type: "world_cup", participatingClubs: [] })
    expect(isCardEligibleIn(player({ nationalityCode: "FR" }), wc)).toBe(true)
    expect(isCardEligibleIn(player({ nationalityCode: "BR" }), wc)).toBe(true)
    expect(isCardEligibleIn(player({ nationalityCode: "JP" }), wc)).toBe(true)
  })

  it("admits only listed nations when participatingClubs is non-empty", () => {
    const wc = competition({ type: "world_cup", participatingClubs: ["FR", "BR", "ARG"] })
    expect(isCardEligibleIn(player({ nationalityCode: "FR" }), wc)).toBe(true)
    expect(isCardEligibleIn(player({ nationalityCode: "BR" }), wc)).toBe(true)
    expect(isCardEligibleIn(player({ nationalityCode: "ARG" }), wc)).toBe(true)
    expect(isCardEligibleIn(player({ nationalityCode: "JP" }), wc)).toBe(false)
  })
})

describe("isCardEligibleIn — domestic / continental", () => {
  it("requires clubId membership; empty list is a setup error, not 'everyone'", () => {
    const epl = competition({ type: "domestic", participatingClubs: ["arsenal", "city", "liverpool"] })
    expect(isCardEligibleIn(player({ clubId: "arsenal" }), epl)).toBe(true)
    expect(isCardEligibleIn(player({ clubId: "city" }), epl)).toBe(true)
    expect(isCardEligibleIn(player({ clubId: "psg" }), epl)).toBe(false)
    // No clubId → not eligible (WC-only player like a national-team-only roster pick)
    expect(isCardEligibleIn(player({ clubId: undefined }), epl)).toBe(false)
  })

  it("treats empty participatingClubs on domestic / continental as a misconfig (returns false)", () => {
    const ucl = competition({ type: "continental", participatingClubs: [] })
    expect(isCardEligibleIn(player({ clubId: "anything" }), ucl)).toBe(false)
    // Empty + no clubId → false (no clubs match an empty list anyway).
    expect(isCardEligibleIn(player({ clubId: undefined }), ucl)).toBe(false)
  })
})

describe("isCardEligibleIn — private", () => {
  it("returns true for unresolved private competitions (membership-gated upstream)", () => {
    const priv = competition({ type: "private", participatingClubs: [] })
    expect(isCardEligibleIn(player({}), priv)).toBe(true)
  })
})
