#!/usr/bin/env tsx
// scripts/smoke-test-api-football-ratings.ts
//
// 5-minute reality check before we spend more time on the ratings
// problem. Hits api-football /players?id={id}&season=2025 for 10
// recognizable stars and prints what the response contains. Decision
// criteria after running:
//
//   YES  — every player returns a statistics[] array with a non-zero
//          games.rating between 6.0 and 8.5. Pro tier gives us the
//          data we need. Stop, build the integration, no new vendor.
//
//   NO   — ratings are null / "0.0" / missing. Pro tier doesn't expose
//          per-player season ratings for free-to-mid leagues. Evaluate
//          Sofascore on RapidAPI as the next step.
//
//   PARTIAL — some players have ratings, some don't (e.g., Premier
//             League stars yes, less-tracked leagues no). We can still
//             use api-football for the players we have data for + fall
//             back to curated overrides for the rest.
//
// Run:
//   npm run smoke:api-football-ratings
//
// Output: prints each player's full statistics[] block. Look at the
// `games.rating` field per competition.

import { config as loadEnv } from "dotenv"
import * as path from "node:path"
loadEnv({ path: path.resolve(process.cwd(), ".env.local") })
loadEnv({ path: path.resolve(process.cwd(), ".env") })

const API_BASE = "https://v3.football.api-sports.io"

// 10 famous players with known api-football team IDs. Mix of leagues
// so we test coverage breadth.
const TEST_PLAYERS = [
  { name: "Kylian Mbappé",       teamHint: "France",      teamId: 2    },   // Real Madrid (La Liga)
  { name: "Erling Haaland",      teamHint: "Norway",      teamId: 1090 },   // Man City (PL)
  { name: "Jude Bellingham",     teamHint: "England",     teamId: 10   },   // Real Madrid (La Liga)
  { name: "Vinicius Jr",         teamHint: "Brazil",      teamId: 6    },   // Real Madrid (La Liga)
  { name: "Mohamed Salah",       teamHint: "Egypt",       teamId: 32   },   // Liverpool (PL)
  { name: "Lautaro Martínez",    teamHint: "Argentina",   teamId: 26   },   // Inter (Serie A)
  { name: "Achraf Hakimi",       teamHint: "Morocco",     teamId: 31   },   // PSG (Ligue 1)
  { name: "Heung-min Son",       teamHint: "South Korea", teamId: 17   },   // Tottenham (PL — bench check)
  { name: "Khvicha Kvaratskhelia", teamHint: "Georgia",   teamId: 27   },   // PSG (Ligue 1) [Portugal team_id used as wildcard]
  { name: "Mehdi Taremi",        teamHint: "Iran",        teamId: 22   },   // Inter (Serie A) - tests lower-league nation
]

interface SquadResponse {
  response: Array<{
    team: { id: number; name: string }
    players: Array<{ id: number; name: string }>
  }>
}

interface PlayerResponse {
  response: Array<{
    player: {
      id: number
      name: string
      firstname: string
      lastname: string
      age: number
      nationality: string
      photo: string
    }
    statistics: Array<{
      team: { id: number; name: string }
      league: { id: number; name: string; country: string; season: number }
      games: {
        appearences: number | null
        lineups: number | null
        minutes: number | null
        rating: string | null  // <-- THIS is what we're after
      }
      goals: { total: number | null; assists: number | null }
      shots: { total: number | null; on: number | null }
    }>
  }>
}

async function findPlayerId(apiKey: string, teamId: number, nameHint: string): Promise<number | null> {
  const res = await fetch(`${API_BASE}/players/squads?team=${teamId}`, {
    headers: { "x-apisports-key": apiKey },
  })
  if (!res.ok) {
    console.log(`  squad fetch failed: ${res.status}`)
    return null
  }
  const data = (await res.json()) as SquadResponse
  const players = data.response[0]?.players ?? []
  const normalized = nameHint.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  const match = players.find((p) => {
    const n = p.name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    return n.includes(normalized.split(" ").pop() ?? "")
  })
  return match?.id ?? null
}

async function fetchPlayerStats(apiKey: string, playerId: number, season: number): Promise<PlayerResponse> {
  const res = await fetch(`${API_BASE}/players?id=${playerId}&season=${season}`, {
    headers: { "x-apisports-key": apiKey },
  })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return (await res.json()) as PlayerResponse
}

async function main() {
  const apiKey = process.env.API_FOOTBALL_KEY
  if (!apiKey) {
    console.error("API_FOOTBALL_KEY missing — set it in .env.local")
    process.exit(1)
  }

  console.log("Testing api-football /players?id={id}&season=2025 for ratings…\n")

  let withRating = 0
  let withoutRating = 0
  const results: Array<{ name: string; found: boolean; ratings: { league: string; rating: string | null; minutes: number | null }[] }> = []

  for (const p of TEST_PLAYERS) {
    console.log(`\n=== ${p.name} (national team: ${p.teamHint}) ===`)
    const playerId = await findPlayerId(apiKey, p.teamId, p.name)
    if (!playerId) {
      console.log("  ✗ NOT FOUND in national-team squad — skipping")
      results.push({ name: p.name, found: false, ratings: [] })
      await new Promise((r) => setTimeout(r, 3000))
      continue
    }
    console.log(`  apiFootballId: ${playerId}`)
    try {
      const stats = await fetchPlayerStats(apiKey, playerId, 2025)
      const entries = stats.response[0]?.statistics ?? []
      if (entries.length === 0) {
        console.log("  ✗ No statistics entries returned for season 2025")
        results.push({ name: p.name, found: true, ratings: [] })
      } else {
        const rs: { league: string; rating: string | null; minutes: number | null }[] = []
        for (const s of entries) {
          const rating = s.games.rating
          const mins = s.games.minutes
          console.log(`  ${s.league.name.padEnd(30)} ${s.league.country.padEnd(12)} rating=${rating ?? "NULL"}  minutes=${mins ?? 0}`)
          rs.push({ league: s.league.name, rating, minutes: mins })
          if (rating && Number(rating) > 0) withRating++
          else withoutRating++
        }
        results.push({ name: p.name, found: true, ratings: rs })
      }
    } catch (err) {
      console.log(`  ✗ Stats fetch failed: ${err}`)
      results.push({ name: p.name, found: true, ratings: [] })
    }
    await new Promise((r) => setTimeout(r, 3000))
  }

  console.log(`\n\n=== VERDICT ===`)
  console.log(`Players with at least one non-null rating: ${results.filter((r) => r.ratings.some((rr) => rr.rating && Number(rr.rating) > 0)).length} / ${TEST_PLAYERS.length}`)
  console.log(`Total league-rows with rating: ${withRating}`)
  console.log(`Total league-rows without rating: ${withoutRating}`)

  if (withRating > withoutRating && withRating >= TEST_PLAYERS.length * 0.7) {
    console.log(`\n✅ DECISION: api-football has the ratings you need. No new vendor.`)
    console.log(`   Build the integration: query /players?id=X&season=2025 per player,`)
    console.log(`   pick the entry with highest minutes (their main club), map rating → overall.`)
  } else if (withRating > 0) {
    console.log(`\n⚠ DECISION: PARTIAL coverage. Use api-football for the players that have data,`)
    console.log(`   fall back to curated overrides for those without (typically lower-tier leagues).`)
  } else {
    console.log(`\n❌ DECISION: api-football's Pro tier doesn't expose per-player ratings on this key.`)
    console.log(`   Evaluate Sofascore on RapidAPI as the next option.`)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
