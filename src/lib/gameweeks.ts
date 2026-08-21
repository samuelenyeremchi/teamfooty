// Fixture equalization — turning five unaligned league calendars into
// one gameweek sequence.
//
// ── The problem ──
//
// Pep's Madness and the four stat comps score across the top five
// leagues at once, as a single competition. But the five leagues do
// not share a calendar:
//
//   * The Bundesliga and Ligue 1 play 34 matchdays; the other three
//     play 38. The extra four are midweek rounds the German and French
//     leagues simply don't have.
//   * Every league loses weekends to its own domestic cup, and they
//     lose different ones. An FA Cup weekend takes out the Premier
//     League while La Liga and Serie A play on.
//   * Winter breaks differ in length and start date. The Bundesliga
//     takes about four weeks in January; England takes none.
//   * Broadcasters move individual fixtures by days.
//
// So "matchday 12" is five different weekends. Scoring a round as
// "everyone's MD12" would mean a round whose fixtures are scattered
// across a month, with a lock time an hour before the earliest of
// them — picks frozen weeks before most of the games.
//
// ── The rule ──
//
// A gameweek is a window in which ALL FIVE leagues play a league
// matchday. Windows where they don't align are skipped entirely — the
// competition sits out that week rather than scoring a lopsided one.
// Over a season that turns ~38 matchdays into roughly 20–25 gameweeks,
// which is the intended trade: fewer rounds, every one of them fair.
//
// The alternative — five separate per-league competitions, each on its
// own calendar — is more faithful and much more complex: five prize
// pools, five leaderboards, five sets of eligibility. Not worth it
// before the game has users. See docs/DECISION_LOG.md.
//
// The UCL does not go through this. Carlo's Stoicism scores one
// competition on one calendar, and UEFA rarely moves a fixture.
//
// ── Why this module is pure ──
//
// The clustering is the part most likely to be wrong, and it is
// impossible to eyeball against a live API. Everything here takes
// plain fixture records and returns plain results so it can be tested
// against hand-built calendars. `scripts/seed-competition-rounds.ts`
// does the I/O.

/** One fixture, reduced to what equalization needs. */
export interface FixtureRef {
  fixtureId: number
  leagueId: number
  /** Kickoff as epoch milliseconds. */
  kickoff: number
  /**
   * League matchday number, or null for anything that isn't one —
   * cup ties, playoffs, knockout rounds. Nulls are dropped: a gameweek
   * is made of league matchdays, and a cup weekend is exactly the kind
   * of week this module exists to skip.
   */
  matchday: number | null
}

/** Every fixture one league plays in one matchday. */
export interface MatchdayBlock {
  leagueId: number
  matchday: number
  fixtureIds: number[]
  firstKickoff: number
  lastKickoff: number
  /** Kickoff at the 50th percentile. See `medianKickoff` below. */
  medianKickoff: number
}

/** One league's contribution to a gameweek. */
export interface GameweekSlot {
  leagueId: number
  matchday: number
  fixtureIds: number[]
  firstKickoff: number
  lastKickoff: number
}

export interface Gameweek {
  /** 1-based, chronological, contiguous. Not a matchday number — GW7
   *  may be La Liga's MD9 and the Bundesliga's MD8. */
  number: number
  slots: GameweekSlot[]
  /**
   * Earliest kickoff among fixtures in the core window. This is the
   * lock anchor, and it deliberately ignores outliers — see
   * `CORE_WINDOW_MS`.
   */
  firstKickoff: number
  /** Latest kickoff of any fixture in the gameweek, outliers included.
   *  The scoring window stays open until this has been played. */
  lastKickoff: number
  /** `firstKickoff - LOCK_LEAD_MS`. */
  lockAt: number
  /** Every fixture that scores into this gameweek, outliers included. */
  fixtureIds: number[]
}

/** A window that failed the all-five test, kept for the seed script to
 *  print. A silently dropped week looks identical to a bug. */
export interface SkippedWindow {
  /** Median kickoff of the block that seeded the window. */
  anchor: number
  present: Array<{ leagueId: number; matchday: number }>
  missingLeagueIds: number[]
}

export interface EqualizeResult {
  gameweeks: Gameweek[]
  skipped: SkippedWindow[]
  /** Matchday blocks that never made it into a gameweek, by league. A
   *  league contributing far fewer matchdays than the others is a
   *  signal the clustering is mis-tuned. */
  unusedByLeague: Map<number, number[]>
}

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * How far apart two leagues' matchdays can sit and still count as the
 * same gameweek, measured median-to-median.
 *
 * Three days, not seven. A calendar week is the wrong unit twice over:
 * a Friday-to-Monday round straddles two ISO weeks, and a league that
 * plays a midweek round on Tuesday and a league round the following
 * Saturday would land both in one week. Three days is wide enough for
 * the real spread (Ligue 1 kicks off Friday, Serie A finishes Monday)
 * and narrow enough that a Tuesday round can't absorb a Saturday one.
 */
export const CLUSTER_SPAN_MS = 3 * DAY_MS

/**
 * Fixtures within this of the gameweek's median count toward the lock
 * anchor; fixtures outside it don't.
 *
 * A postponed match keeps its matchday number, so a game called off in
 * November and replayed in February still belongs to November's
 * gameweek — it should score there. But it must not drag the lock:
 * `firstKickoff` off the raw minimum would freeze picks an hour before
 * whichever fixture the broadcasters moved earliest, which can be days
 * before the round proper. So outliers score into the round without
 * defining its window.
 */
export const CORE_WINDOW_MS = 4 * DAY_MS

/** Picks freeze this long before a gameweek's first kickoff. */
export const LOCK_LEAD_MS = 60 * 60 * 1000

/**
 * Median rather than mean or minimum.
 *
 * The mean drifts when a matchday has one fixture moved to a Tuesday.
 * The minimum IS that Tuesday fixture. The median is the weekend the
 * round actually happened on, which is what we're clustering by.
 */
function medianOf(sorted: number[]): number {
  const n = sorted.length
  if (n === 0) return 0
  const mid = n >> 1
  return n % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2)
}

/**
 * Collapse fixtures into one block per (league, matchday).
 *
 * Fixtures with no matchday number are dropped here — see `FixtureRef`.
 */
export function buildMatchdayBlocks(fixtures: FixtureRef[]): MatchdayBlock[] {
  const byKey = new Map<string, FixtureRef[]>()

  for (const f of fixtures) {
    if (f.matchday === null) continue
    if (!Number.isFinite(f.kickoff)) continue
    const key = `${f.leagueId}:${f.matchday}`
    const bucket = byKey.get(key)
    if (bucket) bucket.push(f)
    else byKey.set(key, [f])
  }

  const blocks: MatchdayBlock[] = []
  for (const group of byKey.values()) {
    const sortedKickoffs = group.map((f) => f.kickoff).sort((a, b) => a - b)
    blocks.push({
      leagueId: group[0].leagueId,
      matchday: group[0].matchday as number,
      // Sorted by kickoff so downstream consumers get a stable,
      // meaningful order rather than API response order.
      fixtureIds: [...group]
        .sort((a, b) => a.kickoff - b.kickoff || a.fixtureId - b.fixtureId)
        .map((f) => f.fixtureId),
      firstKickoff: sortedKickoffs[0],
      lastKickoff: sortedKickoffs[sortedKickoffs.length - 1],
      medianKickoff: medianOf(sortedKickoffs),
    })
  }

  return blocks.sort((a, b) => a.medianKickoff - b.medianKickoff || a.leagueId - b.leagueId)
}

export interface EqualizeOptions {
  /** League ids that must all be present for a window to become a
   *  gameweek. Defaults to every league that appears in the fixtures. */
  requiredLeagueIds?: number[]
  /**
   * How many of the required leagues must be present. Defaults to all
   * of them, which is the rule as specified. Exposed because "all
   * five" is a product decision, not a mathematical one — if the
   * calendar turns out to yield too few gameweeks, relaxing to four is
   * a one-argument change rather than a rewrite.
   */
  minLeagues?: number
  clusterSpanMs?: number
  coreWindowMs?: number
  lockLeadMs?: number
  /**
   * Drop matchday blocks with fewer than this many fixtures before
   * clustering.
   *
   * A block of one or two fixtures isn't a matchday, it's the residue
   * of one — a pair of games rescheduled months later that API-Football
   * still files under the original round string. Left in, such a block
   * becomes the head of its league's queue and anchors a window nobody
   * else can join, consuming a real matchday behind it.
   *
   * Zero disables the filter.
   */
  minFixturesPerBlock?: number
}

/**
 * Group matchday blocks into gameweeks, keeping only the windows where
 * every required league plays.
 *
 * ── The algorithm ──
 *
 * Each league gets a queue of its matchday blocks in chronological
 * order. Repeatedly:
 *
 *   1. Seed a window with the earliest block at the head of any queue.
 *   2. For every other league, take its head block if that block's
 *      median falls within `clusterSpanMs` of the seed's median.
 *   3. Consume everything taken, whether or not the window qualifies.
 *   4. If the window covers `minLeagues` leagues, emit a gameweek.
 *      Otherwise record it as skipped.
 *
 * Step 3 is the load-bearing one. A window that fails still consumes
 * the blocks it gathered — that is what "skip the week" means. Leaving
 * them queued would let La Liga's MD10 wait around for a Premier
 * League matchday two weeks later and pair with it, which is exactly
 * the scattered round this module exists to prevent.
 *
 * Because queues stay in chronological order and the seed is always
 * the earliest available head, every other head's median is at or
 * after the seed's — so a one-sided window suffices and blocks are
 * always consumed oldest-first within a league.
 */
export function equalizeGameweeks(
  fixtures: FixtureRef[],
  options: EqualizeOptions = {},
): EqualizeResult {
  const {
    clusterSpanMs = CLUSTER_SPAN_MS,
    coreWindowMs = CORE_WINDOW_MS,
    lockLeadMs = LOCK_LEAD_MS,
    minFixturesPerBlock = 3,
  } = options

  const allBlocks = buildMatchdayBlocks(fixtures).filter(
    (b) => b.fixtureIds.length >= minFixturesPerBlock,
  )

  const requiredLeagueIds =
    options.requiredLeagueIds ?? [...new Set(allBlocks.map((b) => b.leagueId))].sort((a, b) => a - b)
  const minLeagues = options.minLeagues ?? requiredLeagueIds.length

  // One chronological queue per required league. Blocks from leagues
  // outside the required set are ignored rather than silently folded
  // in — a stray league id in the fixture list is a data problem, not
  // a gameweek.
  const queues = new Map<number, MatchdayBlock[]>()
  for (const id of requiredLeagueIds) queues.set(id, [])
  for (const b of allBlocks) queues.get(b.leagueId)?.push(b)
  for (const q of queues.values()) q.sort((a, b) => a.medianKickoff - b.medianKickoff)

  const cursors = new Map<number, number>(requiredLeagueIds.map((id) => [id, 0]))
  const head = (leagueId: number): MatchdayBlock | undefined =>
    queues.get(leagueId)![cursors.get(leagueId)!]

  const gameweeks: Gameweek[] = []
  const skipped: SkippedWindow[] = []
  const unusedByLeague = new Map<number, number[]>(requiredLeagueIds.map((id) => [id, []]))

  for (;;) {
    // Seed: the earliest head across every queue.
    let seedLeague: number | null = null
    let seedBlock: MatchdayBlock | null = null
    for (const id of requiredLeagueIds) {
      const h = head(id)
      if (!h) continue
      if (!seedBlock || h.medianKickoff < seedBlock.medianKickoff) {
        seedBlock = h
        seedLeague = id
      }
    }
    if (!seedBlock || seedLeague === null) break

    const window: MatchdayBlock[] = [seedBlock]
    cursors.set(seedLeague, cursors.get(seedLeague)! + 1)

    for (const id of requiredLeagueIds) {
      if (id === seedLeague) continue
      const h = head(id)
      if (!h) continue
      if (h.medianKickoff - seedBlock.medianKickoff <= clusterSpanMs) {
        window.push(h)
        cursors.set(id, cursors.get(id)! + 1)
      }
    }

    if (window.length < minLeagues) {
      const present = window.map((b) => ({ leagueId: b.leagueId, matchday: b.matchday }))
      const presentIds = new Set(present.map((p) => p.leagueId))
      skipped.push({
        anchor: seedBlock.medianKickoff,
        present: present.sort((a, b) => a.leagueId - b.leagueId),
        missingLeagueIds: requiredLeagueIds.filter((id) => !presentIds.has(id)),
      })
      for (const b of window) unusedByLeague.get(b.leagueId)!.push(b.matchday)
      continue
    }

    const kickoffs = window.flatMap((b) => [b.firstKickoff, b.lastKickoff]).sort((a, b) => a - b)
    const windowMedian = medianOf(
      window.map((b) => b.medianKickoff).sort((a, b) => a - b),
    )

    // Lock off the earliest kickoff that sits inside the core window.
    // If every fixture is an outlier — which can only happen with an
    // absurdly narrow coreWindowMs — fall back to the raw minimum
    // rather than emitting a round with no lock.
    const coreKickoffs = window
      .map((b) => b.firstKickoff)
      .filter((k) => Math.abs(k - windowMedian) <= coreWindowMs)
    const firstKickoff = coreKickoffs.length > 0 ? Math.min(...coreKickoffs) : kickoffs[0]

    gameweeks.push({
      number: gameweeks.length + 1,
      slots: window
        .map((b) => ({
          leagueId: b.leagueId,
          matchday: b.matchday,
          fixtureIds: b.fixtureIds,
          firstKickoff: b.firstKickoff,
          lastKickoff: b.lastKickoff,
        }))
        .sort((a, b) => a.leagueId - b.leagueId),
      firstKickoff,
      lastKickoff: kickoffs[kickoffs.length - 1],
      lockAt: firstKickoff - lockLeadMs,
      fixtureIds: window.flatMap((b) => b.fixtureIds),
    })
  }

  return { gameweeks, skipped, unusedByLeague }
}

/**
 * UCL rounds need none of this — one competition, one calendar — but
 * they do need the same lock rule, so it lives here rather than being
 * re-derived in the seed script.
 */
export function lockFor(firstKickoff: number, lockLeadMs = LOCK_LEAD_MS): number {
  return firstKickoff - lockLeadMs
}
