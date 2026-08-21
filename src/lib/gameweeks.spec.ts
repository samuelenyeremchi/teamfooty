import { describe, it, expect } from "vitest"
import {
  buildMatchdayBlocks,
  equalizeGameweeks,
  CLUSTER_SPAN_MS,
  LOCK_LEAD_MS,
  type FixtureRef,
} from "./gameweeks"

// Five leagues, named after the real ones so the failures read
// sensibly. Ids are the API-Football ones.
const EPL = 39
const LIGA = 140
const BUN = 78
const SERIE = 135
const L1 = 61
const ALL = [EPL, LIGA, BUN, SERIE, L1]

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

/** A Saturday 15:00 UTC, for anchoring calendars. */
const SAT = Date.parse("2026-08-15T14:00:00Z")

let nextFixtureId = 1

/**
 * One league's matchday: `count` fixtures spread over `spreadDays`
 * starting at `start`. Defaults to a realistic ten-game weekend.
 */
function matchday(
  leagueId: number,
  md: number,
  start: number,
  { count = 10, spreadDays = 2 }: { count?: number; spreadDays?: number } = {},
): FixtureRef[] {
  const step = count > 1 ? (spreadDays * DAY) / (count - 1) : 0
  return Array.from({ length: count }, (_, i) => ({
    fixtureId: nextFixtureId++,
    leagueId,
    kickoff: Math.round(start + i * step),
    matchday: md,
  }))
}

/** Every league plays matchday `md` on the same weekend. */
function alignedWeek(md: number, start: number, leagues = ALL): FixtureRef[] {
  return leagues.flatMap((id) => matchday(id, md, start))
}

describe("buildMatchdayBlocks", () => {
  it("collapses fixtures into one block per league and matchday", () => {
    const blocks = buildMatchdayBlocks([
      ...matchday(EPL, 1, SAT),
      ...matchday(LIGA, 1, SAT + DAY),
    ])
    expect(blocks).toHaveLength(2)
    expect(blocks.map((b) => b.leagueId).sort((a, b) => a - b)).toEqual([EPL, LIGA])
    expect(blocks[0].fixtureIds).toHaveLength(10)
  })

  it("drops fixtures with no matchday number — cup ties are not gameweeks", () => {
    const cup: FixtureRef[] = [
      { fixtureId: 9001, leagueId: EPL, kickoff: SAT, matchday: null },
      { fixtureId: 9002, leagueId: EPL, kickoff: SAT, matchday: null },
    ]
    expect(buildMatchdayBlocks([...matchday(EPL, 1, SAT), ...cup])).toHaveLength(1)
  })

  it("takes the median kickoff, not the minimum, so one moved game does not shift the block", () => {
    // Nine games on the Saturday, one dragged forward to the Tuesday
    // before. The block is still that Saturday.
    const moved: FixtureRef = {
      fixtureId: 9100,
      leagueId: EPL,
      kickoff: SAT - 4 * DAY,
      matchday: 1,
    }
    const [block] = buildMatchdayBlocks([
      ...matchday(EPL, 1, SAT, { count: 9, spreadDays: 1 }),
      moved,
    ])
    expect(block.firstKickoff).toBe(SAT - 4 * DAY)
    expect(block.medianKickoff).toBeGreaterThan(SAT - DAY)
  })

  it("orders fixture ids by kickoff", () => {
    const [block] = buildMatchdayBlocks([
      { fixtureId: 3, leagueId: EPL, kickoff: SAT + 2 * HOUR, matchday: 1 },
      { fixtureId: 1, leagueId: EPL, kickoff: SAT, matchday: 1 },
      { fixtureId: 2, leagueId: EPL, kickoff: SAT + HOUR, matchday: 1 },
    ])
    expect(block.fixtureIds).toEqual([1, 2, 3])
  })
})

describe("equalizeGameweeks", () => {
  it("emits one gameweek per fully aligned week", () => {
    const fixtures = [
      ...alignedWeek(1, SAT),
      ...alignedWeek(2, SAT + 7 * DAY),
      ...alignedWeek(3, SAT + 14 * DAY),
    ]
    const { gameweeks, skipped } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })
    expect(gameweeks.map((g) => g.number)).toEqual([1, 2, 3])
    expect(skipped).toHaveLength(0)
    for (const gw of gameweeks) expect(gw.slots).toHaveLength(5)
  })

  it("skips a week where one league has a cup weekend", () => {
    // Week 2: everyone but the Premier League plays. This is the exact
    // case in the brief — La Liga and Serie A have league games, the
    // EPL has the FA Cup.
    const others = ALL.filter((id) => id !== EPL)
    const fixtures = [
      ...alignedWeek(1, SAT),
      ...alignedWeek(2, SAT + 7 * DAY, others),
      // The EPL's next league matchday is a week later; the others
      // move on to their third.
      ...matchday(EPL, 2, SAT + 14 * DAY),
      ...alignedWeek(3, SAT + 14 * DAY, others),
    ]

    const { gameweeks, skipped } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })

    expect(gameweeks).toHaveLength(2)
    expect(skipped).toHaveLength(1)
    expect(skipped[0].missingLeagueIds).toEqual([EPL])
    expect(skipped[0].present.map((p) => p.leagueId)).toEqual(
      others.slice().sort((a, b) => a - b),
    )
  })

  it("consumes the blocks of a skipped week instead of re-pairing them later", () => {
    // This is the failure mode the whole design turns on. If the four
    // leagues that played in week 2 stayed queued, they would pair
    // with the EPL's week-3 matchday and produce a round whose
    // fixtures span two weekends.
    const others = ALL.filter((id) => id !== EPL)
    const fixtures = [
      ...alignedWeek(2, SAT + 7 * DAY, others),
      ...matchday(EPL, 2, SAT + 14 * DAY),
      ...alignedWeek(3, SAT + 14 * DAY, others),
    ]

    const { gameweeks } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })

    expect(gameweeks).toHaveLength(1)
    const gw = gameweeks[0]
    // Every slot is the week-3 weekend — nothing from week 2 leaked in.
    for (const slot of gw.slots) {
      expect(slot.firstKickoff).toBeGreaterThanOrEqual(SAT + 14 * DAY)
    }
    // The EPL contributes its MD2, the others their MD3. Gameweek
    // numbers and matchday numbers are not the same thing.
    const epl = gw.slots.find((s) => s.leagueId === EPL)!
    const liga = gw.slots.find((s) => s.leagueId === LIGA)!
    expect(epl.matchday).toBe(2)
    expect(liga.matchday).toBe(3)
  })

  it("does not merge a midweek round with the following weekend", () => {
    // The Premier League plays a Tuesday round the Bundesliga and
    // Ligue 1 do not have (38 matchdays against 34). Four days later
    // everyone plays. The Tuesday must not swallow the Saturday.
    const TUE = SAT - 4 * DAY
    const fixtures = [
      ...matchday(EPL, 2, TUE, { spreadDays: 1 }),
      ...matchday(LIGA, 2, TUE, { spreadDays: 1 }),
      ...matchday(SERIE, 2, TUE, { spreadDays: 1 }),
      ...alignedWeek(3, SAT, [EPL, LIGA, SERIE]),
      ...matchday(BUN, 2, SAT),
      ...matchday(L1, 2, SAT),
    ]

    const { gameweeks, skipped } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })

    expect(skipped).toHaveLength(1)
    expect(skipped[0].missingLeagueIds.sort((a, b) => a - b)).toEqual([L1, BUN].sort((a, b) => a - b))
    expect(gameweeks).toHaveLength(1)
    for (const slot of gameweeks[0].slots) {
      expect(slot.firstKickoff).toBeGreaterThanOrEqual(SAT)
    }
  })

  it("tolerates the real spread — Ligue 1 Friday to Serie A Monday", () => {
    const FRI = SAT - DAY
    const fixtures = [
      ...matchday(L1, 1, FRI, { spreadDays: 2 }),
      ...matchday(BUN, 1, FRI, { spreadDays: 2 }),
      ...matchday(EPL, 1, SAT, { spreadDays: 2 }),
      ...matchday(LIGA, 1, SAT, { spreadDays: 2 }),
      ...matchday(SERIE, 1, SAT + DAY, { spreadDays: 2 }),
    ]
    const { gameweeks, skipped } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })
    expect(skipped).toHaveLength(0)
    expect(gameweeks).toHaveLength(1)
    expect(gameweeks[0].slots).toHaveLength(5)
  })

  it("locks an hour before the first kickoff in the core window", () => {
    const fixtures = alignedWeek(1, SAT)
    const { gameweeks } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })
    expect(gameweeks[0].firstKickoff).toBe(SAT)
    expect(gameweeks[0].lockAt).toBe(SAT - LOCK_LEAD_MS)
  })

  it("does not let a postponed fixture drag the lock, but still scores it", () => {
    // One Premier League game called off and replayed three weeks
    // later. It keeps its matchday number, so it belongs to this
    // gameweek — but it must not define the window.
    const postponed: FixtureRef = {
      fixtureId: 9200,
      leagueId: EPL,
      kickoff: SAT + 21 * DAY,
      matchday: 1,
    }
    const early: FixtureRef = {
      fixtureId: 9201,
      leagueId: EPL,
      kickoff: SAT - 10 * DAY,
      matchday: 1,
    }
    const fixtures = [...alignedWeek(1, SAT), postponed, early]

    const { gameweeks } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })

    expect(gameweeks).toHaveLength(1)
    const gw = gameweeks[0]
    // The lock ignores the fixture moved ten days early...
    expect(gw.firstKickoff).toBe(SAT)
    // ...but both outliers still score into the round.
    expect(gw.fixtureIds).toContain(9200)
    expect(gw.fixtureIds).toContain(9201)
    expect(gw.lastKickoff).toBe(SAT + 21 * DAY)
  })

  it("drops stub blocks so a pair of rearranged games cannot anchor a week", () => {
    // Two Serie A games from a long-abandoned matchday, replayed in
    // isolation. Without the filter this becomes the head of Serie A's
    // queue, seeds a window nobody joins, and burns a real matchday.
    const stub = matchday(SERIE, 99, SAT - 2 * DAY, { count: 2, spreadDays: 0 })
    const fixtures = [...stub, ...alignedWeek(1, SAT)]

    const { gameweeks, skipped } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })
    expect(skipped).toHaveLength(0)
    expect(gameweeks).toHaveLength(1)
    expect(gameweeks[0].slots.find((s) => s.leagueId === SERIE)!.matchday).toBe(1)
  })

  it("numbers gameweeks contiguously from 1 across skipped weeks", () => {
    const others = ALL.filter((id) => id !== BUN)
    const fixtures = [
      ...alignedWeek(1, SAT),
      ...alignedWeek(2, SAT + 7 * DAY, others), // Bundesliga winter break
      ...matchday(BUN, 2, SAT + 14 * DAY),
      ...alignedWeek(3, SAT + 14 * DAY, others),
      ...matchday(BUN, 3, SAT + 21 * DAY),
      ...alignedWeek(4, SAT + 21 * DAY, others),
    ]
    const { gameweeks } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })
    expect(gameweeks.map((g) => g.number)).toEqual([1, 2, 3])
  })

  it("reports the matchdays it threw away, per league", () => {
    const others = ALL.filter((id) => id !== EPL)
    const fixtures = [
      ...alignedWeek(1, SAT),
      ...alignedWeek(2, SAT + 7 * DAY, others),
    ]
    const { unusedByLeague } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })
    expect(unusedByLeague.get(EPL)).toEqual([])
    for (const id of others) expect(unusedByLeague.get(id)).toEqual([2])
  })

  it("relaxing minLeagues rescues the weeks that all-five rejects", () => {
    const others = ALL.filter((id) => id !== EPL)
    const fixtures = [...alignedWeek(1, SAT), ...alignedWeek(2, SAT + 7 * DAY, others)]

    const strict = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })
    const loose = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL, minLeagues: 4 })

    expect(strict.gameweeks).toHaveLength(1)
    expect(loose.gameweeks).toHaveLength(2)
    expect(loose.gameweeks[1].slots).toHaveLength(4)
  })

  it("ignores fixtures from leagues outside the required set", () => {
    const UCL = 2
    const fixtures = [...alignedWeek(1, SAT), ...matchday(UCL, 1, SAT + DAY)]
    const { gameweeks } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })
    expect(gameweeks).toHaveLength(1)
    expect(gameweeks[0].slots.map((s) => s.leagueId)).not.toContain(UCL)
  })

  it("returns nothing rather than throwing on an empty fixture list", () => {
    const { gameweeks, skipped } = equalizeGameweeks([], { requiredLeagueIds: ALL })
    expect(gameweeks).toHaveLength(0)
    expect(skipped).toHaveLength(0)
  })

  it("emits gameweeks in chronological order with non-overlapping locks", () => {
    const fixtures = Array.from({ length: 6 }, (_, i) =>
      alignedWeek(i + 1, SAT + i * 7 * DAY),
    ).flat()
    const { gameweeks } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })
    for (let i = 1; i < gameweeks.length; i++) {
      expect(gameweeks[i].lockAt).toBeGreaterThan(gameweeks[i - 1].lockAt)
      expect(gameweeks[i].firstKickoff).toBeGreaterThan(gameweeks[i - 1].firstKickoff)
    }
  })

  it("never assigns a fixture to two gameweeks", () => {
    const others = ALL.filter((id) => id !== L1)
    const fixtures = [
      ...alignedWeek(1, SAT),
      ...alignedWeek(2, SAT + 7 * DAY, others),
      ...matchday(L1, 2, SAT + 14 * DAY),
      ...alignedWeek(3, SAT + 14 * DAY, others),
    ]
    const { gameweeks } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })
    const seen = new Set<number>()
    for (const gw of gameweeks) {
      for (const id of gw.fixtureIds) {
        expect(seen.has(id)).toBe(false)
        seen.add(id)
      }
    }
  })

  it("treats the cluster span as inclusive at its boundary", () => {
    const fixtures = [
      ...matchday(EPL, 1, SAT, { count: 3, spreadDays: 0 }),
      ...matchday(LIGA, 1, SAT + CLUSTER_SPAN_MS, { count: 3, spreadDays: 0 }),
      ...matchday(BUN, 1, SAT, { count: 3, spreadDays: 0 }),
      ...matchday(SERIE, 1, SAT, { count: 3, spreadDays: 0 }),
      ...matchday(L1, 1, SAT, { count: 3, spreadDays: 0 }),
    ]
    const { gameweeks } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })
    expect(gameweeks).toHaveLength(1)
  })
})

describe("a season-shaped calendar", () => {
  // A rough stand-in for a real season: 38 weekends, with the Premier
  // League losing four to cups, the Bundesliga four to its winter
  // break and four more to its shorter season, and Ligue 1 three.
  it("lands in the 20-25 gameweek range the design targets", () => {
    const eplCupWeeks = new Set([12, 20, 25, 30])
    const bunOffWeeks = new Set([15, 16, 17, 18, 22, 27, 33, 36])
    const l1OffWeeks = new Set([16, 17, 28])
    const ligaOffWeeks = new Set([16, 24])
    const serieOffWeeks = new Set([16, 17, 31])

    const fixtures: FixtureRef[] = []
    const counters = new Map<number, number>(ALL.map((id) => [id, 0]))

    for (let week = 1; week <= 38; week++) {
      const start = SAT + (week - 1) * 7 * DAY
      const off: Record<number, boolean> = {
        [EPL]: eplCupWeeks.has(week),
        [BUN]: bunOffWeeks.has(week),
        [L1]: l1OffWeeks.has(week),
        [LIGA]: ligaOffWeeks.has(week),
        [SERIE]: serieOffWeeks.has(week),
      }
      for (const id of ALL) {
        if (off[id]) continue
        const md = counters.get(id)! + 1
        counters.set(id, md)
        fixtures.push(...matchday(id, md, start))
      }
    }

    const { gameweeks, skipped } = equalizeGameweeks(fixtures, { requiredLeagueIds: ALL })

    // 38 weekends minus the 14 distinct weeks at least one league sits
    // out. The point of the assertion is the range, not the exact
    // number — a real calendar will differ.
    expect(gameweeks.length).toBeGreaterThanOrEqual(20)
    expect(gameweeks.length).toBeLessThanOrEqual(25)
    expect(gameweeks.length + skipped.length).toBe(38)
    for (const gw of gameweeks) expect(gw.slots).toHaveLength(5)
  })
})
