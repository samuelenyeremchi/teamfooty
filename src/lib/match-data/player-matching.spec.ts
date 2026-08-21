import { describe, it, expect } from "vitest"
import {
  buildPlayerLookups,
  resolveApiPlayer,
  matchdayFromRound,
} from "./player-matching"

const LIVERPOOL = "40"
const ARSENAL = "42"
const CHELSEA = "49"

const ROSTER = [
  { id: "ea-1", name: "Mohamed Salah", shortName: "Salah", position: "MID" as const, clubId: LIVERPOOL, apiFootballId: 306 },
  { id: "ea-2", name: "Alisson Becker", shortName: "Alisson", position: "GK" as const, clubId: LIVERPOOL },
  // Two Silvas, different clubs — the case the club scope exists for.
  { id: "ea-3", name: "Thiago Silva", position: "DEF" as const, clubId: CHELSEA },
  { id: "ea-4", name: "Bernardo Silva", position: "MID" as const, clubId: ARSENAL },
  { id: "ea-5", name: "Martin Ødegaard", position: "MID" as const, clubId: ARSENAL },
  // No club: a leftover from the hand-typed fallback roster.
  { id: "ea-6", name: "Clubless Player", position: "FWD" as const },
]

const INDEX = buildPlayerLookups(ROSTER)

describe("buildPlayerLookups", () => {
  it("indexes by API-Football id only where one is known", () => {
    expect(INDEX.byApiId.get(306)?.playerId).toBe("ea-1")
    expect(INDEX.byApiId.size).toBe(1)
  })

  it("nests names under the club", () => {
    expect(INDEX.byClubThenName.get(LIVERPOOL)?.size).toBeGreaterThan(0)
    expect(INDEX.byClubThenName.get(ARSENAL)?.has("bernardo silva")).toBe(true)
    expect(INDEX.byClubThenName.get(CHELSEA)?.has("bernardo silva")).toBe(false)
  })

  it("indexes short names too", () => {
    expect(INDEX.byClubThenName.get(LIVERPOOL)?.has("salah")).toBe(true)
  })

  it("skips players with no club", () => {
    for (const names of INDEX.byClubThenName.values()) {
      expect(names.has("clubless player")).toBe(false)
    }
  })
})

describe("resolveApiPlayer", () => {
  const bothClubs = new Set([LIVERPOOL, ARSENAL])

  it("matches on API-Football id when the roster has been linked", () => {
    const m = resolveApiPlayer(306, "M. Salah", Number(LIVERPOOL), bothClubs, INDEX)
    expect(m?.playerId).toBe("ea-1")
  })

  it("falls back to a name within the club", () => {
    const m = resolveApiPlayer(999999, "Alisson Becker", Number(LIVERPOOL), bothClubs, INDEX)
    expect(m?.playerId).toBe("ea-2")
  })

  it("scopes the name fallback to the club", () => {
    // Bernardo Silva is at Arsenal in this roster. An entry filed under
    // Liverpool with that name is not him, and matching it would credit
    // a goal to the wrong player.
    const m = resolveApiPlayer(0, "Bernardo Silva", Number(LIVERPOOL), bothClubs, INDEX)
    expect(m).toBeNull()
  })

  it("does not confuse two players of the same surname at different clubs", () => {
    const chelseaAndArsenal = new Set([CHELSEA, ARSENAL])
    expect(
      resolveApiPlayer(0, "Thiago Silva", Number(CHELSEA), chelseaAndArsenal, INDEX)?.playerId,
    ).toBe("ea-3")
    expect(
      resolveApiPlayer(0, "Bernardo Silva", Number(ARSENAL), chelseaAndArsenal, INDEX)?.playerId,
    ).toBe("ea-4")
  })

  it("rejects a club that isn't in this fixture, even on an exact id", () => {
    // An entry filed under a club that isn't playing means the response
    // and our record disagree. Scoring on it would credit the wrong side.
    const elsewhere = new Set([CHELSEA])
    expect(resolveApiPlayer(306, "Mohamed Salah", Number(LIVERPOOL), elsewhere, INDEX)).toBeNull()
  })

  it("handles the accents the shared normaliser handles", () => {
    // Ødegaard is the regression: NFD doesn't decompose Ø, so a
    // normaliser that only strips combining marks turns it into
    // "degaard" and matches nothing.
    const m = resolveApiPlayer(0, "Martin Odegaard", Number(ARSENAL), new Set([ARSENAL]), INDEX)
    expect(m?.playerId).toBe("ea-5")
  })

  it("returns null for a player we don't hold", () => {
    expect(resolveApiPlayer(0, "Nobody At All", Number(ARSENAL), new Set([ARSENAL]), INDEX)).toBeNull()
  })
})

describe("matchdayFromRound", () => {
  it("reads a league matchday", () => {
    expect(matchdayFromRound("Regular Season - 12")).toBe(12)
    expect(matchdayFromRound("Regular Season - 1")).toBe(1)
  })

  it("returns null for a round with no number", () => {
    // Cup and knockout rounds. Null is the right answer — the gameweek
    // comes from the calendar, not from arithmetic on the round string.
    expect(matchdayFromRound("Round of 16")).toBeNull()
    expect(matchdayFromRound("Semi-finals")).toBeNull()
    expect(matchdayFromRound("Final")).toBeNull()
  })

  it("reads the UCL's numbered league phase", () => {
    expect(matchdayFromRound("League Stage - 3")).toBe(3)
  })
})
