#!/usr/bin/env tsx
// scripts/seed-from-api-football.ts
//
// Build src/data/wc26-provisional.json from api-football using a
// two-call-per-team chain (the league-wide /players?league=1&
// season=2026 endpoint is empty until matches start, despite the
// API-Football WC 2026 guide implying otherwise):
//
//   1. /players/squads?team={NAT_TEAM_ID}    → called-up WC squad list
//                                              (id, jersey, position;
//                                               partial `name` only).
//   2. /players?team={NAT_TEAM_ID}&season=2025
//                                            → every player who featured
//                                              for that nation in 2025
//                                              with firstname + lastname
//                                              split. Paginated.
//   3. (fallback) /players?id={X}&season=2025/2024 for any squad member
//                                              missing from the team-
//                                              players list (uncapped
//                                              debutants).
//
// Merge by player_id so the squad list is the source of "who's at the
// WC" and the team-players list is the source of "what's the actual
// firstname + lastname". Display name + rating come from the enrich
// step (matches against Kaggle FC26 — see enrich-from-fc26-csv.ts).
//
// Run:
//   npm run seed:api-football
//   npm run seed:api-football -- --dry-run

import { config as loadEnv } from "dotenv"
import * as fs from "node:fs"
import * as path from "node:path"
loadEnv({ path: path.resolve(process.cwd(), ".env.local") })
loadEnv({ path: path.resolve(process.cwd(), ".env") })

import { WC_2026_NATIONS } from "./scrape/common"

const API_BASE = "https://v3.football.api-sports.io"
const SEED_PATH = path.resolve(process.cwd(), "src/data/wc26-provisional.json")
// 2025 = current international season; 2024 = previous (fallback for
// players who haven't featured in any 2025 international fixtures).
const PLAYERS_PRIMARY_SEASON = 2025
const PLAYERS_FALLBACK_SEASON = 2024
// Default tier is 75 req/min = 800 ms/req; pad for headroom. With
// 48 nations × 2 calls = 96 baseline calls, this finishes in ~96s.
// Paid tiers (450/min+) effectively ignore this throttle since each
// request also has its own network cost.
const RATE_LIMIT_MS = 800

type Position = "GK" | "DEF" | "MID" | "FWD"
type PlayerRank = "world-class" | "elite" | "first-team" | "squad-player"
interface PlayerStats {
  pace: number; shooting: number; passing: number
  dribbling: number; defending: number; physical: number
}
interface SeedPlayer {
  id: string
  name: string                  // placeholder, enrich overwrites
  shortName: string             // placeholder, enrich overwrites
  nationality: string
  nationalityCode: string
  position: Position
  rank: PlayerRank              // placeholder, enrich overwrites
  rating: number                // placeholder, enrich overwrites
  stats: PlayerStats            // placeholder, enrich overwrites
  apiFootballId: number
  apiFirstname: string
  apiLastname: string
  apiFullName: string
  jerseyNumber?: number
  dateOfBirth?: string
  heightCm?: number
  imageUrl?: string
}

// /players/squads?team=X — partial-name roster, returns called-up squad.
interface SquadsResponse {
  response: Array<{
    team: { id: number; name: string }
    players: Array<{
      id: number
      name: string                // partial / display form ("Mohsen")
      age: number | null
      number: number | null
      position: string | null     // "Goalkeeper" / "Defender" / "Midfielder" / "Attacker"
    }>
  }>
  errors?: unknown[]
}

// /players?team=X&season=Y or /players?id=X&season=Y — rich profile,
// returns firstname + lastname split.
interface PlayersResponse {
  response: Array<{
    player: {
      id: number
      name: string
      firstname: string
      lastname: string
      age: number | null
      birth: { date: string | null; place: string | null; country: string | null }
      nationality: string
      height: string | null         // "175 cm"
      weight: string | null         // "71 kg"
      photo: string
    }
    statistics: Array<{
      team: { id: number; name: string }
      league: { id: number; name: string; season: number }
      games: {
        position: string | null
        number?: number | null
        appearences?: number | null
      }
    }>
  }>
  paging: { current: number; total: number }
  errors?: unknown[]
}

function mapPosition(raw: string | null): Position {
  const p = raw?.toLowerCase() ?? ""
  if (p.startsWith("goal")) return "GK"
  if (p.startsWith("def")) return "DEF"
  if (p.startsWith("mid")) return "MID"
  if (p.startsWith("att") || p.startsWith("for")) return "FWD"
  return "MID"
}

const NAME_SUFFIXES = new Set([
  "jr", "jr.", "junior", "júnior",
  "sr", "sr.", "senior",
  "ii", "iii", "iv",
])
const SURNAME_PARTICLES = new Set([
  "van", "von", "de", "der", "den", "do", "da", "dos", "des",
  "le", "la", "el", "al", "bin", "ibn", "ten", "ter", "di",
])
const COMMON_SURNAMES = new Set([
  "silva", "santos", "costa", "alves", "souza", "sousa", "lima",
  "pereira", "oliveira", "rocha", "carvalho", "ribeiro", "mendes",
  "barbosa", "fernandes", "dias", "ferreira", "almeida", "neves",
  "rodrigues", "martins", "monteiro", "gomes", "lopes",
  "garcia", "rodriguez", "martinez", "lopez", "gonzalez", "perez",
  "sanchez", "ramirez", "torres", "flores", "rivera", "morales",
  "ortiz", "vargas", "diaz", "hernandez", "ruiz", "navarro",
  "romero", "alvarez", "gutierrez", "molina", "delgado", "soto",
  "ahmed", "hassan", "ibrahim", "khan", "ali",
  "kim", "lee", "park", "choi", "yamamoto", "tanaka", "suzuki",
  "watanabe", "ito", "sato", "saito", "kato",
  "smith", "jones", "williams", "brown", "johnson", "wilson",
  "muller", "schmidt", "schneider", "fischer", "weber",
])

/** Fallback short-name derivation — only used as PLACEHOLDER until
 *  enrich runs. Real short names come from Kaggle's `short_name`. */
function deriveShortName(name: string): string {
  const trimmed = decodeHtmlEntities(name).trim()
  const parts = trimmed.split(/\s+/).filter((p) => !NAME_SUFFIXES.has(p.toLowerCase()))
  if (parts.length === 0) return trimmed
  if (parts.length === 1) return parts[0]

  let surnameStart = parts.length - 1
  while (surnameStart > 0 && SURNAME_PARTICLES.has(parts[surnameStart - 1].toLowerCase())) {
    surnameStart--
  }
  const surname = parts.slice(surnameStart)
    .map((p, i) => i === 0 && SURNAME_PARTICLES.has(p.toLowerCase()) ? p[0].toUpperCase() + p.slice(1).toLowerCase() : p)
    .join(" ")
  if (surnameStart === 0) return surname

  const lastNormalized = parts[parts.length - 1]
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
  if (COMMON_SURNAMES.has(lastNormalized)) {
    const firstInitial = parts[0][0].toUpperCase()
    return `${firstInitial}. ${surname}`
  }
  return surname
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
}

function parseHeightCm(h: string | null): number | undefined {
  if (!h) return undefined
  const m = h.match(/(\d+)\s*cm/i)
  return m ? Number(m[1]) : undefined
}

function placeholderStats(position: Position): PlayerStats {
  switch (position) {
    case "GK":  return { pace: 50, shooting: 22, passing: 55, dribbling: 30, defending: 40, physical: 70 }
    case "DEF": return { pace: 65, shooting: 45, passing: 60, dribbling: 55, defending: 70, physical: 72 }
    case "MID": return { pace: 65, shooting: 60, passing: 70, dribbling: 65, defending: 60, physical: 65 }
    case "FWD": return { pace: 70, shooting: 70, passing: 60, dribbling: 70, defending: 35, physical: 65 }
  }
}

async function fetchSquad(apiKey: string, teamId: number): Promise<SquadsResponse> {
  const res = await fetch(`${API_BASE}/players/squads?team=${teamId}`, {
    headers: { "x-apisports-key": apiKey },
  })
  if (!res.ok) throw new Error(`squads team=${teamId}: ${res.status} ${res.statusText}`)
  return (await res.json()) as SquadsResponse
}

/** /players?team=X&season=Y paginated — returns full profile for
 *  every player who featured for that team in the requested season. */
async function fetchTeamPlayers(apiKey: string, teamId: number, season: number): Promise<PlayersResponse["response"]> {
  const all: PlayersResponse["response"] = []
  let page = 1
  while (true) {
    const url = `${API_BASE}/players?team=${teamId}&season=${season}&page=${page}`
    const res = await fetch(url, { headers: { "x-apisports-key": apiKey } })
    if (!res.ok) throw new Error(`team-players team=${teamId} season=${season} p${page}: ${res.status} ${res.statusText}`)
    const data = (await res.json()) as PlayersResponse
    all.push(...data.response)
    const total = data.paging?.total ?? 1
    if (page >= total) break
    page++
    await new Promise((r) => setTimeout(r, RATE_LIMIT_MS))
  }
  return all
}

/** /players?id=X&season=Y for individual fallback. Returns null when
 *  the API has no record for the player in that season (uncapped /
 *  brand-new / etc). Caller can try a different season or just use
 *  the partial-name placeholder. */
async function fetchPlayerProfile(apiKey: string, playerId: number, season: number): Promise<PlayersResponse["response"][0] | null> {
  const url = `${API_BASE}/players?id=${playerId}&season=${season}`
  const res = await fetch(url, { headers: { "x-apisports-key": apiKey } })
  if (!res.ok) {
    // 404 / 429 / 500 — silent fallback. Caller decides what to do.
    return null
  }
  const data = (await res.json()) as PlayersResponse
  return data.response[0] ?? null
}

async function main() {
  const apiKey = process.env.API_FOOTBALL_KEY
  if (!apiKey) {
    console.error("API_FOOTBALL_KEY missing — set it in .env.local")
    process.exit(1)
  }
  const dryRun = process.argv.includes("--dry-run")

  const seed: SeedPlayer[] = []
  const seenIds = new Set<number>()
  const unresolvedNames: { code: string; name: string; playerId: number }[] = []
  let teamsProcessed = 0
  let teamsFailed = 0

  for (const nation of WC_2026_NATIONS) {
    if (!nation.apiFootballTeamId) {
      console.warn(`[${nation.code}] no apiFootballTeamId — skipping`)
      continue
    }
    process.stdout.write(`[${nation.code}] ${nation.name}… `)
    let squadList: SquadsResponse["response"][0]["players"] = []
    let teamPlayers: PlayersResponse["response"] = []
    try {
      const squadData = await fetchSquad(apiKey, nation.apiFootballTeamId)
      squadList = squadData.response[0]?.players ?? []
    } catch (err) {
      console.log(`FAILED (squads): ${err instanceof Error ? err.message : String(err)}`)
      teamsFailed++
      continue
    }
    await new Promise((r) => setTimeout(r, RATE_LIMIT_MS))

    try {
      teamPlayers = await fetchTeamPlayers(apiKey, nation.apiFootballTeamId, PLAYERS_PRIMARY_SEASON)
    } catch (err) {
      console.log(`squads ok, team-players FAILED: ${err instanceof Error ? err.message : String(err)} (will use partial names)`)
      teamPlayers = []
    }
    await new Promise((r) => setTimeout(r, RATE_LIMIT_MS))

    const playersById = new Map(teamPlayers.map((e) => [e.player.id, e]))

    for (const sp of squadList) {
      if (seenIds.has(sp.id)) continue
      seenIds.add(sp.id)

      let profile = playersById.get(sp.id) ?? null
      // Fallback: individual /players?id=X&season=2025, then 2024
      if (!profile) {
        profile = await fetchPlayerProfile(apiKey, sp.id, PLAYERS_PRIMARY_SEASON)
        await new Promise((r) => setTimeout(r, RATE_LIMIT_MS))
      }
      if (!profile) {
        profile = await fetchPlayerProfile(apiKey, sp.id, PLAYERS_FALLBACK_SEASON)
        await new Promise((r) => setTimeout(r, RATE_LIMIT_MS))
      }

      const apiName = decodeHtmlEntities(sp.name || "").trim()
      const firstname = profile ? decodeHtmlEntities(profile.player.firstname || "").trim() : ""
      const lastname = profile ? decodeHtmlEntities(profile.player.lastname || "").trim() : ""
      const apiFullName = `${firstname} ${lastname}`.replace(/\s+/g, " ").trim() || apiName

      if (!firstname && !lastname) {
        // Recorded for diagnostics — we still write the player using
        // the partial-name placeholder so enrich can attempt a match
        // (probably won't succeed but the row exists).
        unresolvedNames.push({ code: nation.code, name: apiName, playerId: sp.id })
      }

      const position = mapPosition(sp.position)
      const player: SeedPlayer = {
        id: `af-${sp.id}`,
        name: apiFullName,
        shortName: deriveShortName(apiFullName),
        nationality: nation.name,
        nationalityCode: nation.code,
        position,
        rank: "squad-player",
        rating: 60,
        stats: placeholderStats(position),
        apiFootballId: sp.id,
        apiFirstname: firstname,
        apiLastname: lastname,
        apiFullName,
      }
      if (sp.number != null) player.jerseyNumber = sp.number
      if (profile?.player.birth?.date) player.dateOfBirth = profile.player.birth.date
      const h = profile ? parseHeightCm(profile.player.height) : undefined
      if (h != null) player.heightCm = h
      if (profile?.player.photo) player.imageUrl = profile.player.photo

      seed.push(player)
    }

    teamsProcessed++
    console.log(`${squadList.length} squad / ${teamPlayers.length} profiles`)
  }

  console.log(`\n=== SUMMARY ===`)
  console.log(`Teams processed: ${teamsProcessed} / 48`)
  console.log(`Teams failed:    ${teamsFailed}`)
  console.log(`Total players:   ${seed.length}`)
  if (unresolvedNames.length > 0) {
    console.log(`\n${unresolvedNames.length} player(s) had no /players profile in either season — kept partial name from /players/squads:`)
    for (const u of unresolvedNames.slice(0, 30)) {
      console.log(`  [${u.code}] ${u.name}  (id ${u.playerId})`)
    }
    if (unresolvedNames.length > 30) console.log(`  …+${unresolvedNames.length - 30} more`)
  }

  if (dryRun) {
    console.log(`\n--dry-run: not writing ${SEED_PATH}`)
    return
  }
  fs.writeFileSync(SEED_PATH, JSON.stringify(seed, null, 2) + "\n")
  console.log(`\nWrote ${SEED_PATH}`)
  console.log(`Next: npm run enrich:fc26`)
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
