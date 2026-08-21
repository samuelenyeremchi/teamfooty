#!/usr/bin/env tsx
/**
 * Pull club squads for the top five leagues (and optionally the UCL)
 * from API-Football, and write the player seed + club registry.
 *
 * This is the migration that makes the game work at all. The WC-era
 * seed is national-team data with no club information, and
 * `isCardEligibleIn` gates every domestic and continental competition
 * on `player.clubId ∈ participatingClubs`. With no clubId on any
 * player, nothing is eligible for anything.
 *
 * Run:
 *   npm run ingest:rosters
 *   npm run ingest:rosters -- --dry-run
 *   npm run ingest:rosters -- --league 39      # one league only
 *
 * Writes:
 *   src/data/clubs.json          club registry (id, name, league)
 *   src/data/players-s2627.json  player seed with clubId
 *
 * Requires API_FOOTBALL_KEY. Rate-limited deliberately: the free tier
 * allows a handful of requests per minute and there are ~98 clubs, so
 * a burst gets throttled and returns partial squads that look like
 * successful small ones. Slow and complete beats fast and wrong.
 */

import * as fs from "node:fs"
import * as path from "node:path"
import * as dotenv from "dotenv"
import { LEAGUES, UCL, SEASON_YEAR, type LeagueRef } from "../src/data/leagues"

dotenv.config({ path: ".env.local" })

const API_BASE = "https://v3.football.api-sports.io"
const OUT_DIR = path.resolve(process.cwd(), "src/data")
const CLUBS_OUT = path.join(OUT_DIR, "clubs.json")
const PLAYERS_OUT = path.join(OUT_DIR, "players-s2627.json")

/** Pause between requests. The free tier is ~10/min; 6.5s keeps us
 *  comfortably under and finishes ~98 clubs in about 11 minutes. */
const REQUEST_SPACING_MS = 6_500

type Position = "GK" | "DEF" | "MID" | "FWD"
type PlayerRank = "world-class" | "elite" | "first-team" | "squad-player"

interface Club {
  id: number
  name: string
  shortName: string
  leagueId: number
  logo: string | null
}

interface SeedPlayer {
  id: string
  name: string
  shortName: string
  position: Position
  /** API-Football team id, as a string. The eligibility check compares
   *  this against competitions.participating_clubs. */
  clubId: string
  clubName: string
  leagueId: number
  nationality: string
  nationalityCode: string
  rating: number
  rank: PlayerRank
  apiFootballId: number
}

const args = process.argv.slice(2)
const DRY_RUN = args.includes("--dry-run")
const leagueFilter = (() => {
  const i = args.indexOf("--league")
  return i > -1 ? Number(args[i + 1]) : null
})()

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

async function apiGet<T>(pathAndQuery: string): Promise<T> {
  const key = process.env.API_FOOTBALL_KEY
  if (!key) throw new Error("API_FOOTBALL_KEY must be set in .env.local")

  const res = await fetch(`${API_BASE}${pathAndQuery}`, {
    headers: { "x-apisports-key": key },
  })
  if (!res.ok) {
    throw new Error(`api-football ${res.status} ${res.statusText} — ${pathAndQuery}`)
  }
  const body = (await res.json()) as { response: T; errors?: unknown }

  // API-Football returns HTTP 200 with an `errors` object for quota and
  // key problems. Treating that as success is how you end up with an
  // empty seed and no idea why.
  if (body.errors && Object.keys(body.errors as object).length > 0) {
    throw new Error(`api-football error: ${JSON.stringify(body.errors)}`)
  }
  return body.response
}

/** API-Football's granular position strings → our four buckets. */
function toPosition(raw: string | null | undefined): Position {
  const p = (raw ?? "").toLowerCase()
  if (p.startsWith("goal")) return "GK"
  if (p.startsWith("def")) return "DEF"
  if (p.startsWith("mid")) return "MID"
  if (p.startsWith("att")) return "FWD"
  return "MID" // unknown → midfield, the least distorting default
}

/**
 * Class from rating.
 *
 * Ratings never reach the card face — they exist solely to assign a
 * class, which is what drives supply caps and pull rates. See
 * docs/REBUILD_S2627.md.
 *
 * These thresholds are a starting point, not a finished curve. The
 * launch pool wants roughly equal counts per class, and a threshold
 * split won't produce that on its own — see `--dry-run` output for the
 * actual distribution and expect to rebalance.
 */
function rankFromRating(rating: number): PlayerRank {
  if (rating >= 87) return "world-class"
  if (rating >= 82) return "elite"
  if (rating >= 75) return "first-team"
  return "squad-player"
}

/** Squad endpoints don't carry ratings, so derive a usable one from
 *  season aggregates. Crude but consistent, and it only has to sort
 *  players into four buckets. */
function deriveRating(stats: {
  games?: { appearences?: number | null; minutes?: number | null; rating?: string | null }
  goals?: { total?: number | null; assists?: number | null }
} | undefined): number {
  if (!stats) return 68
  const apiRating = stats.games?.rating ? Number(stats.games.rating) : null
  if (apiRating && Number.isFinite(apiRating)) {
    // API-Football match ratings sit ~6.0–8.0. Map onto our 60–95 band.
    return Math.round(Math.min(95, Math.max(60, (apiRating - 6) * 17.5 + 70)))
  }
  const mins = stats.games?.minutes ?? 0
  const contributions = (stats.goals?.total ?? 0) + (stats.goals?.assists ?? 0)
  return Math.round(Math.min(88, 62 + Math.min(15, mins / 200) + Math.min(11, contributions * 1.2)))
}

function shortenName(full: string): string {
  const parts = full.trim().split(/\s+/)
  if (parts.length === 1) return parts[0]
  return `${parts[0][0]}. ${parts[parts.length - 1]}`
}

async function fetchClubsForLeague(league: LeagueRef): Promise<Club[]> {
  const teams = await apiGet<Array<{
    team: { id: number; name: string; code: string | null; logo: string | null }
  }>>(`/teams?league=${league.id}&season=${SEASON_YEAR}`)

  return teams.map((t) => ({
    id: t.team.id,
    name: t.team.name,
    shortName: t.team.code ?? t.team.name.slice(0, 3).toUpperCase(),
    leagueId: league.id,
    logo: t.team.logo,
  }))
}

async function fetchSquad(club: Club): Promise<SeedPlayer[]> {
  const rows = await apiGet<Array<{
    player: {
      id: number
      name: string
      firstname: string | null
      lastname: string | null
      nationality: string | null
    }
    statistics: Array<{
      games?: { appearences?: number | null; minutes?: number | null; position?: string | null; rating?: string | null }
      goals?: { total?: number | null; assists?: number | null }
    }>
  }>>(`/players?team=${club.id}&season=${SEASON_YEAR}`)

  return rows.map((r) => {
    const stat = r.statistics?.[0]
    const rating = deriveRating(stat)
    return {
      id: `af-${r.player.id}`,
      name: r.player.name,
      shortName: shortenName(r.player.name),
      position: toPosition(stat?.games?.position),
      clubId: String(club.id),
      clubName: club.name,
      leagueId: club.leagueId,
      nationality: r.player.nationality ?? "Unknown",
      nationalityCode: "",
      rating,
      rank: rankFromRating(rating),
      apiFootballId: r.player.id,
    }
  })
}

async function main() {
  const leagues = leagueFilter
    ? [...LEAGUES, UCL].filter((l) => l.id === leagueFilter)
    : LEAGUES

  if (leagues.length === 0) {
    throw new Error(`No league matches --league ${leagueFilter}`)
  }

  console.log(`Ingesting ${leagues.length} league(s), season ${SEASON_YEAR}`)
  if (DRY_RUN) console.log("DRY RUN — nothing will be written\n")

  const clubs: Club[] = []
  for (const league of leagues) {
    process.stdout.write(`  ${league.name.padEnd(24)} `)
    const found = await fetchClubsForLeague(league)
    clubs.push(...found)
    console.log(`${found.length} clubs`)
    await sleep(REQUEST_SPACING_MS)
  }

  console.log(`\n${clubs.length} clubs total. Fetching squads — roughly ${Math.ceil((clubs.length * REQUEST_SPACING_MS) / 60_000)} minutes.\n`)

  const players: SeedPlayer[] = []
  const failed: string[] = []

  for (const [i, club] of clubs.entries()) {
    const label = `[${String(i + 1).padStart(3)}/${clubs.length}] ${club.name}`
    try {
      const squad = await fetchSquad(club)
      players.push(...squad)
      console.log(`${label.padEnd(44)} ${squad.length} players`)
    } catch (err) {
      // Keep going. One club failing shouldn't cost the other 97, and
      // the summary at the end says exactly what to re-run.
      failed.push(club.name)
      console.log(`${label.padEnd(44)} FAILED — ${String(err)}`)
    }
    await sleep(REQUEST_SPACING_MS)
  }

  // Summary
  const byRank = players.reduce<Record<string, number>>((acc, p) => {
    acc[p.rank] = (acc[p.rank] ?? 0) + 1
    return acc
  }, {})

  console.log(`\n${players.length} players across ${clubs.length - failed.length} clubs`)
  console.log("\nClass distribution:")
  for (const rank of ["world-class", "elite", "first-team", "squad-player"] as const) {
    console.log(`  ${rank.padEnd(14)} ${String(byRank[rank] ?? 0).padStart(5)}`)
  }
  console.log(
    "\n⚠ The supply model assumes roughly EQUAL counts per class — that is\n" +
    "  what makes every class exhaust together instead of World Class\n" +
    "  running dry ~40x early. A threshold split will not produce that.\n" +
    "  Rebalance rankFromRating (or curate the top end by hand) until the\n" +
    "  four numbers above are close, then re-run.\n" +
    "  See docs/REBUILD_S2627.md, 'Card supply model'.",
  )

  if (failed.length > 0) {
    console.log(`\n${failed.length} club(s) failed: ${failed.join(", ")}`)
  }

  if (DRY_RUN) {
    console.log("\nDry run — nothing written.")
    return
  }

  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.writeFileSync(CLUBS_OUT, JSON.stringify(clubs, null, 2))
  fs.writeFileSync(PLAYERS_OUT, JSON.stringify(players, null, 2))
  console.log(`\nWrote ${CLUBS_OUT}`)
  console.log(`Wrote ${PLAYERS_OUT}`)
  console.log("\nNext: npm run seed:competitions — populates participating_clubs.")
}

main().catch((err) => {
  console.error("\n" + String(err))
  process.exit(1)
})
