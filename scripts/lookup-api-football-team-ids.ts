#!/usr/bin/env tsx
// scripts/lookup-api-football-team-ids.ts
//
// One-shot operator script that hits api-football's /teams?search=
// endpoint for every nation in WC_2026_NATIONS missing apiFootballTeamId,
// then prints the resolved IDs as ready-to-paste edits for scripts/scrape/
// common.ts. Doesn't mutate the file directly (the nation list is
// hand-curated TypeScript; safer to paste than autogenerate).
//
// Usage:
//   API_FOOTBALL_KEY=... npx tsx scripts/lookup-api-football-team-ids.ts
//
// Output format (one per line for each missing nation):
//   <ISO>  apiFootballTeamId: <id>   (matched: "<api name>", country: "<api country>")
//
// If multiple national-team results come back for a nation (e.g., W/U21
// teams polluting the search), the script picks the row whose `country`
// matches the nation name and `national=true`. False positives are
// flagged so the operator can spot-check.

import { WC_2026_NATIONS } from "./scrape/common"

const API_BASE = "https://v3.football.api-sports.io"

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

async function fetchTeams(apiKey: string, query: string): Promise<TeamsResponse> {
  const url = `${API_BASE}/teams?search=${encodeURIComponent(query)}`
  const res = await fetch(url, { headers: { "x-apisports-key": apiKey } })
  if (!res.ok) throw new Error(`api-football ${res.status} ${res.statusText} (search ${query})`)
  return (await res.json()) as TeamsResponse
}

async function main() {
  const apiKey = process.env.API_FOOTBALL_KEY
  if (!apiKey) {
    console.error("API_FOOTBALL_KEY missing — set it in .env.local or export it")
    process.exit(1)
  }

  const missing = WC_2026_NATIONS.filter((n) => !n.apiFootballTeamId)
  if (missing.length === 0) {
    console.log("All nations already have apiFootballTeamId. Nothing to do.")
    return
  }

  console.log(`Looking up ${missing.length} nations…\n`)

  for (const nation of missing) {
    try {
      const data = await fetchTeams(apiKey, nation.name)
      const candidates = data.response.filter((r) => r.team.national)

      // Prefer exact-country match; fall back to first national result.
      const exact = candidates.find(
        (r) => r.team.country.toLowerCase() === nation.name.toLowerCase(),
      )
      const pick = exact ?? candidates[0]

      if (!pick) {
        console.log(`${nation.code}  // NO RESULT — search "${nation.name}" returned no national teams`)
      } else {
        const flag = exact ? "" : "  ⚠ no exact country match"
        console.log(
          `${nation.code}  apiFootballTeamId: ${pick.team.id}` +
          `   (matched: "${pick.team.name}", country: "${pick.team.country}")${flag}`,
        )
      }
    } catch (err) {
      console.log(`${nation.code}  // ERROR — ${String(err)}`)
    }
    // Courtesy throttle — paid tier is 7500/day but ≤20/min is safer
    await new Promise((r) => setTimeout(r, 3_000))
  }

  console.log(`\nDone. Paste these into scripts/scrape/common.ts as apiFootballTeamId on each row.`)
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
