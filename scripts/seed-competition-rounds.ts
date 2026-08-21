#!/usr/bin/env tsx
/**
 * Generate `competition_rounds` for the season from the real fixture
 * list.
 *
 * A round is a scoring window: picks lock an hour before its first
 * kickoff, and every fixture inside it scores into that round. The
 * WC-era seed had eight rounds (three group matchdays plus five
 * knockouts). A league season has ~38, and Carlo's has a Swiss league
 * phase followed by knockouts.
 *
 * Run (after ingest:rosters, and after migration 072):
 *   npm run seed:rounds
 *   npm run seed:rounds -- --dry-run
 *
 * Requires API_FOOTBALL_KEY, NEXT_PUBLIC_SUPABASE_URL,
 * SUPABASE_SERVICE_ROLE_KEY.
 *
 * Idempotent — upserts by round id, so re-running after a fixture
 * reschedule updates kickoff and lock times in place rather than
 * duplicating rounds.
 *
 * ── Why rounds come from fixtures, not a calendar ──
 *
 * Matchdays don't fall on tidy weekly boundaries. Domestic cups,
 * international breaks and TV scheduling move them, and the five
 * leagues don't align with each other. Deriving each round's window
 * from the actual earliest kickoff means a rescheduled match moves the
 * lock with it, rather than locking picks before a game that has since
 * been pushed to Tuesday.
 */

import * as dotenv from "dotenv"
import { createClient } from "@supabase/supabase-js"
import { LEAGUES, UCL, SEASON_YEAR, MAX_LEAGUE_MATCHDAYS } from "../src/data/leagues"

dotenv.config({ path: ".env.local" })

const API_BASE = "https://v3.football.api-sports.io"
const DRY_RUN = process.argv.includes("--dry-run")
const REQUEST_SPACING_MS = 6_500

/** Picks freeze this long before a round's first kickoff. */
const LOCK_LEAD_MS = 60 * 60 * 1000

/** Comps scored over the domestic leagues — they share one round set,
 *  since a round is a scoring window and they all score the same
 *  fixtures. */
const DOMESTIC_COMPS = [
  "s2627-peps",
  "s2627-cristianos",
  "s2627-lionels",
  "s2627-ngolos",
  "s2627-thibauts",
]
const CONTINENTAL_COMP = "s2627-carlos"

interface Fixture {
  fixture: { id: number; date: string }
  league: { id: number; round: string }
}

interface RoundRow {
  id: string
  competition_id: string
  round_label: string
  round_number: number
  stage: "league" | "knockout"
  first_kickoff_at: string
  lock_at: string
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

async function apiGet<T>(pathAndQuery: string): Promise<T> {
  const key = process.env.API_FOOTBALL_KEY
  if (!key) throw new Error("API_FOOTBALL_KEY must be set")
  const res = await fetch(`${API_BASE}${pathAndQuery}`, {
    headers: { "x-apisports-key": key },
  })
  if (!res.ok) throw new Error(`api-football ${res.status} — ${pathAndQuery}`)
  const body = (await res.json()) as { response: T; errors?: unknown }
  if (body.errors && Object.keys(body.errors as object).length > 0) {
    throw new Error(`api-football error: ${JSON.stringify(body.errors)}`)
  }
  return body.response
}

/** API-Football round strings look like "Regular Season - 12" or
 *  "Round of 16". Pull the matchday number where there is one. */
function matchdayFromRound(round: string): number | null {
  const m = round.match(/-\s*(\d+)\s*$/)
  return m ? Number(m[1]) : null
}

/** Knockout rounds have no matchday number and shouldn't be weighted
 *  as league fixtures. */
function isKnockoutRound(round: string): boolean {
  return matchdayFromRound(round) === null
}

async function fetchFixtures(leagueId: number): Promise<Fixture[]> {
  return apiGet<Fixture[]>(`/fixtures?league=${leagueId}&season=${SEASON_YEAR}`)
}

/**
 * Domestic rounds: one per matchday number, spanning all five leagues.
 *
 * Pep's is a single competition over five leagues that play different
 * numbers of matchdays and never on the same weekend. A round's window
 * is therefore the EARLIEST kickoff of that matchday number across
 * every league — lock once, and every league's fixtures for that
 * matchday score into it.
 */
function buildDomesticRounds(fixturesByLeague: Map<number, Fixture[]>): RoundRow[] {
  const earliestByMatchday = new Map<number, number>()

  for (const fixtures of fixturesByLeague.values()) {
    for (const f of fixtures) {
      const md = matchdayFromRound(f.league.round)
      if (md === null) continue // domestic cups / playoffs — not our rounds
      const t = new Date(f.fixture.date).getTime()
      const current = earliestByMatchday.get(md)
      if (current === undefined || t < current) earliestByMatchday.set(md, t)
    }
  }

  const rows: RoundRow[] = []
  for (let md = 1; md <= MAX_LEAGUE_MATCHDAYS; md++) {
    const first = earliestByMatchday.get(md)
    if (first === undefined) continue // no league has this matchday
    const kickoff = new Date(first)
    const lock = new Date(first - LOCK_LEAD_MS)

    for (const compId of DOMESTIC_COMPS) {
      rows.push({
        id: `${compId}-md${md}`,
        competition_id: compId,
        round_label: `MD${md}`,
        round_number: md,
        stage: "league",
        first_kickoff_at: kickoff.toISOString(),
        lock_at: lock.toISOString(),
      })
    }
  }
  return rows
}

/**
 * UCL rounds: the Swiss league phase is numbered like a league, the
 * knockouts are not.
 *
 * Knockouts get round numbers continuing after the league phase so
 * `round_number` stays monotonic — the picks UI orders by it, and a
 * knockout sorting before matchday 8 would read as a bug.
 */
function buildContinentalRounds(fixtures: Fixture[]): RoundRow[] {
  const leaguePhase = new Map<number, number>()
  const knockouts = new Map<string, number>()

  for (const f of fixtures) {
    const t = new Date(f.fixture.date).getTime()
    const md = matchdayFromRound(f.league.round)
    if (md !== null) {
      const cur = leaguePhase.get(md)
      if (cur === undefined || t < cur) leaguePhase.set(md, t)
    } else if (isKnockoutRound(f.league.round)) {
      const cur = knockouts.get(f.league.round)
      if (cur === undefined || t < cur) knockouts.set(f.league.round, t)
    }
  }

  const rows: RoundRow[] = []

  for (const [md, first] of [...leaguePhase.entries()].sort((a, b) => a[0] - b[0])) {
    rows.push({
      id: `${CONTINENTAL_COMP}-md${md}`,
      competition_id: CONTINENTAL_COMP,
      round_label: `MD${md}`,
      round_number: md,
      stage: "league",
      first_kickoff_at: new Date(first).toISOString(),
      lock_at: new Date(first - LOCK_LEAD_MS).toISOString(),
    })
  }

  // Knockouts numbered after the league phase, in chronological order.
  const maxLeagueMd = Math.max(0, ...leaguePhase.keys())
  const orderedKnockouts = [...knockouts.entries()].sort((a, b) => a[1] - b[1])

  orderedKnockouts.forEach(([label, first], i) => {
    rows.push({
      id: `${CONTINENTAL_COMP}-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      competition_id: CONTINENTAL_COMP,
      round_label: label,
      round_number: maxLeagueMd + i + 1,
      stage: "knockout",
      first_kickoff_at: new Date(first).toISOString(),
      lock_at: new Date(first - LOCK_LEAD_MS).toISOString(),
    })
  })

  return rows
}

async function main() {
  console.log(`Building rounds for season ${SEASON_YEAR}\n`)

  const fixturesByLeague = new Map<number, Fixture[]>()
  for (const league of LEAGUES) {
    process.stdout.write(`  ${league.name.padEnd(24)} `)
    const f = await fetchFixtures(league.id)
    fixturesByLeague.set(league.id, f)
    console.log(`${f.length} fixtures`)
    await sleep(REQUEST_SPACING_MS)
  }

  process.stdout.write(`  ${UCL.name.padEnd(24)} `)
  const uclFixtures = await fetchFixtures(UCL.id)
  console.log(`${uclFixtures.length} fixtures`)

  const domestic = buildDomesticRounds(fixturesByLeague)
  const continental = buildContinentalRounds(uclFixtures)
  const rows = [...domestic, ...continental]

  const domesticMatchdays = domestic.length / DOMESTIC_COMPS.length
  console.log(`\n${domesticMatchdays} domestic matchdays × ${DOMESTIC_COMPS.length} comps = ${domestic.length} rows`)
  console.log(`${continental.length} UCL rounds (${continental.filter((r) => r.stage === "knockout").length} knockout)`)

  const next = rows
    .filter((r) => new Date(r.lock_at).getTime() > Date.now())
    .sort((a, b) => a.lock_at.localeCompare(b.lock_at))[0]
  if (next) {
    console.log(`\nNext lock: ${next.competition_id} ${next.round_label} at ${next.lock_at}`)
  } else {
    console.log("\n⚠ Every round's lock is in the past. Check the season year.")
  }

  if (DRY_RUN) {
    console.log("\nDry run — nothing written.")
    return
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Supabase env vars must be set")
  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })

  // Chunked so one oversized request doesn't fail the whole seed.
  const CHUNK = 200
  for (let i = 0; i < rows.length; i += CHUNK) {
    const slice = rows.slice(i, i + CHUNK)
    const { error } = await db.from("competition_rounds").upsert(slice, { onConflict: "id" })
    if (error) throw new Error(`upsert failed at row ${i}: ${error.message}`)
    console.log(`  wrote ${Math.min(i + CHUNK, rows.length)}/${rows.length}`)
  }

  console.log(`\nDone. ${rows.length} rounds.`)
}

main().catch((err) => {
  console.error("\n" + String(err))
  process.exit(1)
})
