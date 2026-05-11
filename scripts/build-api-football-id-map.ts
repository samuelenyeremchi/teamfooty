#!/usr/bin/env tsx
// scripts/build-api-football-id-map.ts
//
// One-time pre-WC script. For each nation in WC_2026_NATIONS, hits
// API-Football's /players/squads endpoint to retrieve that team's
// player list with API-Football player ids, then matches each
// returned player against our seed by normalised name + nationality
// and writes back `apiFootballId` onto src/data/wc26-provisional.json.
//
// Run:
//   npm run map:api-football-ids
//   npm run map:api-football-ids -- --dry-run
// (loads API_FOOTBALL_KEY from .env.local, falling back to .env)
//
// Required env: API_FOOTBALL_KEY (your api-sports.io / RapidAPI key)
// Output: src/data/wc26-provisional.json updated in-place +
//         data-raw/api-football-id-map-report.json diagnostic report

// Load env BEFORE reading process.env — tsx doesn't auto-load .env*.
// .env.local first so operator overrides win, .env as fallback.
import * as fs from "node:fs"
import * as path from "node:path"
import { config as loadEnv } from "dotenv"
loadEnv({ path: path.resolve(process.cwd(), ".env.local") })
loadEnv({ path: path.resolve(process.cwd(), ".env") })

import { WC_2026_NATIONS } from "./scrape/common"

const API_BASE = "https://v3.football.api-sports.io"
const SEED_PATH = path.resolve(process.cwd(), "src/data/wc26-provisional.json")
const REPORT_PATH = path.resolve(process.cwd(), "data-raw/api-football-id-map-report.json")

interface SquadResponse {
  response: Array<{
    team: { id: number; name: string }
    players: Array<{
      id: number
      name: string
      age: number | null
      number: number | null
      position: string | null
    }>
  }>
}

interface SeedPlayer {
  id: string
  name: string
  shortName: string
  nationality: string
  nationalityCode: string
  apiFootballId?: number
  // …other fields preserved as-is
  [key: string]: unknown
}

function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[.\-']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

async function fetchTeamSquad(apiKey: string, teamId: number): Promise<SquadResponse> {
  const res = await fetch(`${API_BASE}/players/squads?team=${teamId}`, {
    headers: { "x-apisports-key": apiKey },
  })
  if (!res.ok) throw new Error(`api-football ${res.status} ${res.statusText} (team ${teamId})`)
  return (await res.json()) as SquadResponse
}

async function main() {
  const apiKey = process.env.API_FOOTBALL_KEY
  if (!apiKey) {
    console.error("API_FOOTBALL_KEY missing")
    process.exit(1)
  }
  const dryRun = process.argv.includes("--dry-run")

  if (!fs.existsSync(SEED_PATH)) {
    console.error(`seed missing: ${SEED_PATH} — run scrape:wc-squads first`)
    process.exit(1)
  }
  const seed = JSON.parse(fs.readFileSync(SEED_PATH, "utf-8")) as SeedPlayer[]
  if (!Array.isArray(seed) || seed.length === 0) {
    console.error("seed is empty — run scrape:wc-squads to populate")
    process.exit(1)
  }

  // Build lookup by (nationalityCode, normalised name) for the seed.
  const seedByKey = new Map<string, SeedPlayer>()
  for (const p of seed) {
    seedByKey.set(`${p.nationalityCode}|${normalizeName(p.name)}`, p)
  }

  const matched: { seedId: string; apiFootballId: number; name: string; nationalityCode: string }[] = []
  const unmatchedFromApi: { apiName: string; apiId: number; nationalityCode: string }[] = []
  const unmatchedFromSeed: { seedName: string; nationalityCode: string }[] = []

  // API-Football's WC nation team IDs aren't the same as Sofifa /
  // Transfermarkt ids. The team-id is required for /players/squads.
  // Nations missing `apiFootballTeamId` are skipped + warned about
  // rather than crashing — partial population is fine.
  for (const nation of WC_2026_NATIONS) {
    const apiTeamId = nation.apiFootballTeamId
    if (!apiTeamId) {
      console.warn(`[${nation.code}] no apiFootballTeamId set on WC_2026_NATIONS — skipping`)
      continue
    }
    console.log(`[${nation.code}] fetching squad (api team ${apiTeamId})`)
    let squad: SquadResponse
    try {
      squad = await fetchTeamSquad(apiKey, apiTeamId)
    } catch (err) {
      console.error(`[${nation.code}] fetch failed: ${String(err)}`)
      continue
    }
    const players = squad.response[0]?.players ?? []
    for (const p of players) {
      const key = `${nation.code}|${normalizeName(p.name)}`
      const seedRow = seedByKey.get(key)
      if (!seedRow) {
        unmatchedFromApi.push({ apiName: p.name, apiId: p.id, nationalityCode: nation.code })
        continue
      }
      seedRow.apiFootballId = p.id
      matched.push({ seedId: seedRow.id, apiFootballId: p.id, name: p.name, nationalityCode: nation.code })
    }
    // ≤20 req/min courtesy throttle
    await new Promise((r) => setTimeout(r, 3_000))
  }

  // Find seed players missing a match (data drift / transliteration).
  for (const p of seed) {
    if (!p.apiFootballId) {
      unmatchedFromSeed.push({ seedName: p.name, nationalityCode: p.nationalityCode })
    }
  }

  console.log(`\nmatched: ${matched.length}`)
  console.log(`unmatched from API: ${unmatchedFromApi.length}`)
  console.log(`unmatched from seed: ${unmatchedFromSeed.length}`)

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true })
  fs.writeFileSync(REPORT_PATH, JSON.stringify({
    matched: matched.length,
    unmatchedFromApi,
    unmatchedFromSeed,
  }, null, 2) + "\n")
  console.log(`report: ${REPORT_PATH}`)

  if (dryRun) {
    console.log("dry-run — seed file NOT modified")
    return
  }

  fs.writeFileSync(SEED_PATH, JSON.stringify(seed, null, 2) + "\n")
  console.log(`seed updated: ${SEED_PATH}`)
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
