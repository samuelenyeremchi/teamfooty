#!/usr/bin/env tsx
/**
 * Generate the season's rounds from the real fixture list.
 *
 * A round is a scoring window: picks lock an hour before its first
 * kickoff, and every fixture inside it scores into that round.
 *
 * Two different things are being built here, because the two kinds of
 * competition have two different calendar problems.
 *
 * ── Domestic: equalized gameweeks ──
 *
 * Pep's Madness and the four stat comps score the top five leagues as
 * ONE competition. The five leagues don't share a calendar — different
 * matchday counts (34 against 38), different cup weekends, different
 * winter breaks. "Matchday 12" is five different weekends, so a round
 * built from matchday numbers would lock picks an hour before the
 * earliest of five fixtures scattered across a month.
 *
 * Instead, a round is a week in which all five leagues play a league
 * matchday. Weeks where they don't align are skipped: the competition
 * sits out rather than scoring a lopsided round. ~38 matchdays become
 * roughly 20-25 gameweeks. The clustering lives in
 * `src/lib/gameweeks.ts` — pure and tested, because it cannot be
 * eyeballed against a live API.
 *
 * ── Continental: as published ──
 *
 * Carlo's Stoicism is one competition on one calendar and UEFA rarely
 * moves a fixture, so UCL rounds are taken straight from the fixture
 * list: the Swiss league phase numbered as matchdays, knockouts
 * numbered after it.
 *
 * Run (after migration 075):
 *   npm run seed:rounds
 *   npm run seed:rounds -- --dry-run
 *   npm run seed:rounds -- --fixtures data-raw/fixtures-s2627.json
 *
 * Requires API_FOOTBALL_KEY (unless --fixtures is given),
 * NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
 *
 * Six API calls — one per league plus the UCL — so it fits the free
 * tier's daily allowance many times over. `--fixtures` replays a saved
 * response so re-tuning the clustering costs nothing; every run
 * without `--dry-run` caches what it fetched to that path.
 *
 * Idempotent. Rounds upsert by id, and the gameweek tables are rebuilt
 * from scratch each run, so a reschedule moves windows in place rather
 * than duplicating or stranding them.
 */

import * as fs from "node:fs"
import * as path from "node:path"
import * as dotenv from "dotenv"
import { createClient } from "@supabase/supabase-js"
import { LEAGUES, UCL, SEASON_YEAR, SEASON_ID, getLeague } from "../src/data/leagues"
import { equalizeGameweeks, lockFor, type FixtureRef, type Gameweek } from "../src/lib/gameweeks"

dotenv.config({ path: ".env.local" })

const API_BASE = "https://v3.football.api-sports.io"
const REQUEST_SPACING_MS = 6_500
const DEFAULT_CACHE = path.resolve(process.cwd(), "data-raw/fixtures-s2627.json")
const REPORT_PATH = path.resolve(process.cwd(), "data-raw/gameweek-report.json")

const args = process.argv.slice(2)
const DRY_RUN = args.includes("--dry-run")
const FIXTURES_PATH = (() => {
  const i = args.indexOf("--fixtures")
  return i > -1 ? path.resolve(process.cwd(), args[i + 1]) : null
})()

/** Comps scored over the domestic leagues. They share one round set —
 *  a round is a scoring window, and all five score the same fixtures. */
const DOMESTIC_COMPS = [
  "s2627-peps",
  "s2627-cristianos",
  "s2627-lionels",
  "s2627-ngolos",
  "s2627-thibauts",
]
const CONTINENTAL_COMP = "s2627-carlos"

interface ApiFixture {
  fixture: { id: number; date: string; status?: { short?: string; elapsed?: number | null } }
  league: { id: number; round: string }
  teams?: {
    home?: { id?: number; name?: string; logo?: string | null }
    away?: { id?: number; name?: string; logo?: string | null }
  }
  goals?: { home?: number | null; away?: number | null }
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
  if (!key) throw new Error("API_FOOTBALL_KEY must be set (or pass --fixtures)")
  const res = await fetch(`${API_BASE}${pathAndQuery}`, {
    headers: { "x-apisports-key": key },
  })
  if (!res.ok) throw new Error(`api-football ${res.status} — ${pathAndQuery}`)
  const body = (await res.json()) as { response: T; errors?: unknown }
  // API-Football answers quota and plan problems with HTTP 200 and an
  // `errors` object. Treating that as success is how you end up with
  // an empty calendar and no idea why.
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

async function loadFixtures(): Promise<Record<string, ApiFixture[]>> {
  if (FIXTURES_PATH) {
    console.log(`Replaying fixtures from ${path.relative(process.cwd(), FIXTURES_PATH)}\n`)
    return JSON.parse(fs.readFileSync(FIXTURES_PATH, "utf8")) as Record<string, ApiFixture[]>
  }

  const out: Record<string, ApiFixture[]> = {}
  const targets = [...LEAGUES, UCL]
  for (const [i, league] of targets.entries()) {
    process.stdout.write(`  ${league.name.padEnd(24)} `)
    const f = await apiGet<ApiFixture[]>(`/fixtures?league=${league.id}&season=${SEASON_YEAR}`)
    out[String(league.id)] = f
    console.log(`${f.length} fixtures`)
    if (i < targets.length - 1) await sleep(REQUEST_SPACING_MS)
  }

  // Cache so the next tuning pass costs no quota.
  fs.mkdirSync(path.dirname(DEFAULT_CACHE), { recursive: true })
  fs.writeFileSync(DEFAULT_CACHE, JSON.stringify(out, null, 2))
  console.log(`\n  cached → ${path.relative(process.cwd(), DEFAULT_CACHE)}`)
  return out
}

/** API shape → the reduced records equalization works on. */
function toFixtureRefs(byLeague: Record<string, ApiFixture[]>): FixtureRef[] {
  const refs: FixtureRef[] = []
  for (const league of LEAGUES) {
    for (const f of byLeague[String(league.id)] ?? []) {
      const kickoff = Date.parse(f.fixture.date)
      if (!Number.isFinite(kickoff)) continue
      refs.push({
        fixtureId: f.fixture.id,
        leagueId: league.id,
        kickoff,
        matchday: matchdayFromRound(f.league.round),
      })
    }
  }
  return refs
}

/** One round row per gameweek per domestic competition. */
function domesticRounds(gameweeks: Gameweek[]): RoundRow[] {
  const rows: RoundRow[] = []
  for (const gw of gameweeks) {
    for (const compId of DOMESTIC_COMPS) {
      rows.push({
        id: `${compId}-gw${gw.number}`,
        competition_id: compId,
        round_label: `GW${gw.number}`,
        round_number: gw.number,
        stage: "league",
        first_kickoff_at: new Date(gw.firstKickoff).toISOString(),
        lock_at: new Date(gw.lockAt).toISOString(),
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
function continentalRounds(fixtures: ApiFixture[]): RoundRow[] {
  const leaguePhase = new Map<number, number>()
  const knockouts = new Map<string, number>()

  for (const f of fixtures) {
    const t = Date.parse(f.fixture.date)
    if (!Number.isFinite(t)) continue
    const md = matchdayFromRound(f.league.round)
    if (md !== null) {
      const cur = leaguePhase.get(md)
      if (cur === undefined || t < cur) leaguePhase.set(md, t)
    } else {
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
      lock_at: new Date(lockFor(first)).toISOString(),
    })
  }

  const maxLeagueMd = Math.max(0, ...leaguePhase.keys())
  const ordered = [...knockouts.entries()].sort((a, b) => a[1] - b[1])
  ordered.forEach(([label, first], i) => {
    rows.push({
      id: `${CONTINENTAL_COMP}-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      competition_id: CONTINENTAL_COMP,
      round_label: label,
      round_number: maxLeagueMd + i + 1,
      stage: "knockout",
      first_kickoff_at: new Date(first).toISOString(),
      lock_at: new Date(lockFor(first)).toISOString(),
    })
  })

  return rows
}

function fmtDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

async function main() {
  console.log(`Building rounds for season ${SEASON_YEAR} (${SEASON_ID})\n`)

  const byLeague = await loadFixtures()
  const refs = toFixtureRefs(byLeague)
  const { gameweeks, skipped, unusedByLeague } = equalizeGameweeks(refs, {
    requiredLeagueIds: LEAGUES.map((l) => l.id),
  })

  // ---- What equalization decided, in full ----
  //
  // Printed rather than summarised. A skipped week is indistinguishable
  // from a clustering bug unless you can see which league was missing.

  console.log(`\n── ${gameweeks.length} gameweeks ──`)
  for (const gw of gameweeks) {
    const mds = gw.slots
      .map((s) => `${getLeague(s.leagueId)?.shortName ?? s.leagueId}:${s.matchday}`)
      .join(" ")
    console.log(
      `  GW${String(gw.number).padStart(2)}  ${fmtDate(gw.firstKickoff)}  ` +
        `${String(gw.fixtureIds.length).padStart(3)} fx  ${mds}`,
    )
  }

  console.log(`\n── ${skipped.length} weeks skipped ──`)
  for (const s of skipped) {
    const missing = s.missingLeagueIds
      .map((id) => getLeague(id)?.shortName ?? String(id))
      .join(", ")
    const present = s.present
      .map((p) => `${getLeague(p.leagueId)?.shortName ?? p.leagueId}:${p.matchday}`)
      .join(" ")
    console.log(`  ${fmtDate(s.anchor)}  missing ${missing.padEnd(24)} had ${present}`)
  }

  console.log("\n── matchdays dropped, per league ──")
  for (const league of LEAGUES) {
    const dropped = unusedByLeague.get(league.id) ?? []
    const total = new Set(
      refs.filter((r) => r.leagueId === league.id && r.matchday !== null).map((r) => r.matchday),
    ).size
    console.log(
      `  ${league.shortName.padEnd(9)} ${String(total - dropped.length).padStart(2)}/${String(total).padStart(2)} used` +
        (dropped.length ? `   dropped MD ${dropped.join(", ")}` : ""),
    )
  }

  const domestic = domesticRounds(gameweeks)
  const continental = continentalRounds(byLeague[String(UCL.id)] ?? [])

  console.log(
    `\n${gameweeks.length} gameweeks × ${DOMESTIC_COMPS.length} comps = ${domestic.length} domestic rounds`,
  )
  console.log(
    `${continental.length} UCL rounds (${continental.filter((r) => r.stage === "knockout").length} knockout)`,
  )

  const rounds = [...domestic, ...continental]
  const next = rounds
    .filter((r) => Date.parse(r.lock_at) > Date.now())
    .sort((a, b) => a.lock_at.localeCompare(b.lock_at))[0]
  if (next) {
    console.log(`\nNext lock: ${next.competition_id} ${next.round_label} at ${next.lock_at}`)
  } else {
    console.log("\n⚠ Every round's lock is in the past. Check the season year.")
  }

  // Sanity gates. These are the ways this can be quietly wrong.
  if (gameweeks.length === 0 && refs.length > 0) {
    throw new Error("Fixtures loaded but no gameweek aligned — check league ids and round strings.")
  }
  if (gameweeks.length > 0 && gameweeks.length < 12) {
    console.log(
      `\n⚠ Only ${gameweeks.length} gameweeks. Expected roughly 20-25. Either the fixture` +
        " list is partial, or the cluster span needs widening in src/lib/gameweeks.ts.",
    )
  }

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true })
  fs.writeFileSync(
    REPORT_PATH,
    JSON.stringify(
      {
        seasonId: SEASON_ID,
        generatedFrom: FIXTURES_PATH ? path.relative(process.cwd(), FIXTURES_PATH) : "api-football",
        gameweeks: gameweeks.map((gw) => ({
          number: gw.number,
          lockAt: new Date(gw.lockAt).toISOString(),
          firstKickoff: new Date(gw.firstKickoff).toISOString(),
          lastKickoff: new Date(gw.lastKickoff).toISOString(),
          fixtures: gw.fixtureIds.length,
          slots: gw.slots.map((s) => ({
            league: getLeague(s.leagueId)?.shortName ?? String(s.leagueId),
            matchday: s.matchday,
            fixtures: s.fixtureIds.length,
          })),
        })),
        skipped: skipped.map((s) => ({
          week: fmtDate(s.anchor),
          missing: s.missingLeagueIds.map((id) => getLeague(id)?.shortName ?? String(id)),
          present: s.present.map((p) => ({
            league: getLeague(p.leagueId)?.shortName ?? String(p.leagueId),
            matchday: p.matchday,
          })),
        })),
      },
      null,
      2,
    ),
  )
  console.log(`\nReport → ${path.relative(process.cwd(), REPORT_PATH)}`)

  if (DRY_RUN) {
    console.log("\nDry run — nothing written.")
    return
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Supabase env vars must be set")
  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })

  // ---- Gameweek calendar ----
  //
  // Rebuilt rather than merged. A reschedule can move a fixture from
  // one gameweek to another or drop a week entirely, and a merge would
  // leave the old assignment behind — a fixture scoring into two
  // rounds. The fixture map goes first; the FK cascade would take it
  // anyway, but doing it explicitly keeps the order obvious.

  const gwRows = gameweeks.map((gw) => ({
    season_id: SEASON_ID,
    gameweek: gw.number,
    first_kickoff_at: new Date(gw.firstKickoff).toISOString(),
    last_kickoff_at: new Date(gw.lastKickoff).toISOString(),
    lock_at: new Date(gw.lockAt).toISOString(),
    league_matchdays: Object.fromEntries(gw.slots.map((s) => [String(s.leagueId), s.matchday])),
    updated_at: new Date().toISOString(),
  }))

  {
    const { error } = await db.from("season_gameweek_fixtures").delete().eq("season_id", SEASON_ID)
    if (error) throw new Error(`clearing fixture map failed: ${error.message}`)
  }
  {
    const { error } = await db
      .from("season_gameweeks")
      .delete()
      .eq("season_id", SEASON_ID)
      .gt("gameweek", gameweeks.length)
    if (error) throw new Error(`trimming gameweeks failed: ${error.message}`)
  }
  if (gwRows.length > 0) {
    const { error } = await db
      .from("season_gameweeks")
      .upsert(gwRows, { onConflict: "season_id,gameweek" })
    if (error) throw new Error(`gameweek upsert failed: ${error.message}`)
    console.log(`\n  wrote ${gwRows.length} gameweeks`)
  }

  // Match detail comes straight off the same payload the clustering
  // used, so the fixtures page and the scorer can never be looking at
  // different fixture lists.
  const detailById = new Map<number, ApiFixture>()
  for (const league of LEAGUES) {
    for (const f of byLeague[String(league.id)] ?? []) detailById.set(f.fixture.id, f)
  }

  const kickoffById = new Map(refs.map((r) => [r.fixtureId, r.kickoff]))
  const fixtureRows = gameweeks.flatMap((gw) =>
    gw.slots.flatMap((s) =>
      s.fixtureIds.map((fixtureId) => {
        const d = detailById.get(fixtureId)
        return {
          fixture_id: fixtureId,
          season_id: SEASON_ID,
          gameweek: gw.number,
          league_id: s.leagueId,
          matchday: s.matchday,
          kickoff_at: new Date(kickoffById.get(fixtureId) ?? s.firstKickoff).toISOString(),
          home_team_id: d?.teams?.home?.id ?? null,
          away_team_id: d?.teams?.away?.id ?? null,
          home_team_name: d?.teams?.home?.name ?? null,
          away_team_name: d?.teams?.away?.name ?? null,
          home_team_logo: d?.teams?.home?.logo ?? null,
          away_team_logo: d?.teams?.away?.logo ?? null,
          home_goals: d?.goals?.home ?? null,
          away_goals: d?.goals?.away ?? null,
          status_short: d?.fixture?.status?.short ?? "NS",
          minute: d?.fixture?.status?.elapsed ?? null,
          updated_at: new Date().toISOString(),
        }
      }),
    ),
  )

  const CHUNK = 500
  for (let i = 0; i < fixtureRows.length; i += CHUNK) {
    const slice = fixtureRows.slice(i, i + CHUNK)
    const { error } = await db.from("season_gameweek_fixtures").insert(slice)
    if (error) throw new Error(`fixture map insert failed at row ${i}: ${error.message}`)
    console.log(`  wrote ${Math.min(i + CHUNK, fixtureRows.length)}/${fixtureRows.length} fixtures`)
  }

  // ---- Rounds ----
  //
  // Stale rounds beyond the new gameweek count are deleted, not left:
  // a round with no fixtures still shows in the picks UI and still
  // sends lock notifications.

  for (const compId of DOMESTIC_COMPS) {
    const { error } = await db
      .from("competition_rounds")
      .delete()
      .eq("competition_id", compId)
      .gt("round_number", gameweeks.length)
    if (error) throw new Error(`trimming rounds for ${compId} failed: ${error.message}`)
  }

  for (let i = 0; i < rounds.length; i += 200) {
    const slice = rounds.slice(i, i + 200)
    const { error } = await db.from("competition_rounds").upsert(slice, { onConflict: "id" })
    if (error) throw new Error(`round upsert failed at row ${i}: ${error.message}`)
    console.log(`  wrote ${Math.min(i + 200, rounds.length)}/${rounds.length} rounds`)
  }

  console.log(`\nDone. ${gameweeks.length} gameweeks, ${rounds.length} rounds.`)
}

main().catch((err) => {
  console.error("\n" + String(err))
  process.exit(1)
})
