#!/usr/bin/env tsx
// scripts/lookup-api-football-team-ids.ts
//
// One-shot operator script that pulls all 48 WC 2026 teams from
// api-football in a single call (GET /teams?league=1&season=2026)
// and cross-references against WC_2026_NATIONS. Prints:
//   - apiFootballTeamId for each nation, ready to paste back into
//     scripts/scrape/common.ts
//   - Any nations in our list that DON'T show up on api-football's
//     roster (likely typo / wrong qualifier)
//   - Any teams api-football returns that DON'T appear in our list
//     (likely operator missed a qualifier or naming mismatch)
//
// Doesn't mutate common.ts directly — hand-curated TypeScript is safer
// to paste than autogenerate.
//
// Usage:
//   npm run lookup:api-football-team-ids
// (loads API_FOOTBALL_KEY from .env.local, falling back to .env)

// Load env BEFORE reading process.env — tsx doesn't auto-load .env*.
// .env.local first so operator overrides win, .env as fallback.
import { config as loadEnv } from "dotenv"
import * as path from "node:path"
loadEnv({ path: path.resolve(process.cwd(), ".env.local") })
loadEnv({ path: path.resolve(process.cwd(), ".env") })

import { WC_2026_NATIONS } from "./scrape/common"

const API_BASE = "https://v3.football.api-sports.io"
const WC_LEAGUE_ID = 1
const WC_SEASON = 2026

interface TeamsResponse {
  response: Array<{
    team: {
      id: number
      name: string
      code: string | null
      country: string
      national: boolean
    }
  }>
}

function normalizeForMatch(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
}

/** Lookup table — both api-football and our names normalise through
 *  this so the two sides land on the same key. Keys are post-normalise
 *  (lowercase + diacritic-stripped + alphanumeric-only). Add a row
 *  when one side spells a nation differently from the other. */
const NAME_ALIASES: Record<string, string> = {
  "korearepublic": "southkorea",            // api: "Korea Republic"
  "usa": "unitedstates",                    // api: "USA"
  "czechrepublic": "czechia",               // api: "Czech Republic"
  "bosniaherzegovina": "bosniaandherzegovina", // api: "Bosnia & Herzegovina"
  "congodr": "drcongo",                     // api: "Congo DR"
  "capeverdeislands": "capeverde",          // api: "Cape Verde Islands"
  "republicofireland": "ireland",
}

function nationMatchKey(s: string): string {
  const n = normalizeForMatch(s)
  return NAME_ALIASES[n] ?? n
}

async function main() {
  const apiKey = process.env.API_FOOTBALL_KEY
  if (!apiKey) {
    console.error("API_FOOTBALL_KEY missing — set it in .env.local or export it")
    process.exit(1)
  }

  console.log(`Fetching all WC ${WC_SEASON} teams from api-football…\n`)
  const res = await fetch(
    `${API_BASE}/teams?league=${WC_LEAGUE_ID}&season=${WC_SEASON}`,
    { headers: { "x-apisports-key": apiKey } },
  )
  if (!res.ok) {
    console.error(`api-football ${res.status} ${res.statusText}`)
    process.exit(1)
  }
  const data = (await res.json()) as TeamsResponse
  const apiTeams = data.response
  console.log(`api-football returned ${apiTeams.length} teams.\n`)

  // Build lookup by normalised name.
  const apiByKey = new Map<string, (typeof apiTeams)[number]["team"]>()
  for (const r of apiTeams) {
    apiByKey.set(nationMatchKey(r.team.name), r.team)
  }

  const matched: { code: string; name: string; apiId: number; apiName: string }[] = []
  const unmatchedFromSeed: { code: string; name: string }[] = []

  for (const nation of WC_2026_NATIONS) {
    const key = nationMatchKey(nation.name)
    const apiTeam = apiByKey.get(key)
    if (apiTeam) {
      matched.push({ code: nation.code, name: nation.name, apiId: apiTeam.id, apiName: apiTeam.name })
      apiByKey.delete(key) // remove so leftover = unmatched-from-api
    } else {
      unmatchedFromSeed.push({ code: nation.code, name: nation.name })
    }
  }

  console.log("=== MATCHED ===  (paste each apiFootballTeamId into common.ts)\n")
  for (const m of matched) {
    const note = m.name === m.apiName ? "" : `   (api name: "${m.apiName}")`
    console.log(`${m.code}  apiFootballTeamId: ${m.apiId}${note}`)
  }

  if (unmatchedFromSeed.length > 0) {
    console.log("\n=== IN OUR LIST BUT NOT IN API-FOOTBALL ===  (likely wrong qualifier or naming mismatch)\n")
    for (const u of unmatchedFromSeed) {
      console.log(`${u.code}  ${u.name}`)
    }
  }

  if (apiByKey.size > 0) {
    console.log("\n=== IN API-FOOTBALL BUT NOT IN OUR LIST ===  (likely operator missed adding this nation)\n")
    for (const [, team] of apiByKey) {
      console.log(`(id ${team.id})  ${team.name} — country: ${team.country}`)
    }
  }

  console.log(`\nSummary: ${matched.length} matched / ${unmatchedFromSeed.length} unmatched seed / ${apiByKey.size} unmatched api`)
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
