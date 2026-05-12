#!/usr/bin/env tsx
// scripts/seed-from-api-football.ts
//
// Build src/data/wc26-provisional.json from api-football's WC 2026
// player pool via the `/players?league=1&season=2026` endpoint. This
// endpoint returns every player in every WC 48 squad on a single
// paginated query (~48 pages × ~25 players), with firstname + lastname
// split as separate fields — critical for downstream matching against
// the Kaggle FC26 datasets where names are canonical full forms.
//
// NAMING POLICY (post-suspension of multi-position):
//   * `apiFirstname` + `apiLastname` are stored UNCHANGED from API-Football.
//     They are NEVER the displayed name — they exist only to feed the
//     enrich-from-fc26-csv matcher.
//   * `name` + `shortName` get PLACEHOLDER values here (derived from
//     apiFullName). The enrich step OVERWRITES them with Kaggle's
//     canonical Name on match. Unmatched players keep the placeholders
//     and show up in the unmatched-report for hand-curation.
//
// RATING / STATS POLICY:
//   * Rating + stats are placeholders here (rating=60, rank=squad-player,
//     stats=conservative). Enrich populates real values from Kaggle.
//     The old jersey-number-derived rating (which produced "G. Rodrigues
//     = World Class") is gone — no auto-promotion at the seed layer.
//
// Output: src/data/wc26-provisional.json — array of Player records.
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
const WC_LEAGUE_ID = 1
const WC_SEASON = 2026
// Default tier is 75 req/min = 800 ms/req; pad a touch for headroom.
const RATE_LIMIT_MS = 1_000

// Mirror of the Player shape from src/types/index.ts — kept inline so
// this script doesn't import the app's TypeScript path aliases. New
// optional fields beyond the canonical type (apiFirstname, apiLastname,
// apiFullName, imageUrl, dateOfBirth, heightCm) ride along on the JSON
// without breaking the runtime app — TypeScript discards them at the
// type boundary unless explicitly read.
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
  apiFootballId: number         // canonical join key
  apiFirstname: string          // matching feed for enrich; never displayed
  apiLastname: string           // matching feed for enrich; never displayed
  apiFullName: string           // firstname + " " + lastname
  jerseyNumber?: number
  dateOfBirth?: string
  heightCm?: number
  imageUrl?: string             // photo URL — stored, NOT displayed (see CLAUDE.md "Card art Option A")
}

// API-Football /players response shape — only the fields we read.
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
  return "MID"  // fallback — practice-mode tolerant
}

// Suffixes that are virtually always rank markers (English / Spanish /
// Portuguese), not part of the actual surname. "Vinicius Junior" → strip
// "junior" → "Vinicius" reads correctly.
const NAME_SUFFIXES = new Set([
  "jr", "jr.", "junior", "júnior",
  "sr", "sr.", "senior",
  "ii", "iii", "iv",
])

// Surname particles that should stay attached to the last token —
// "van Dijk" reads as "Van Dijk", not "Dijk".
const SURNAME_PARTICLES = new Set([
  "van", "von", "de", "der", "den", "do", "da", "dos", "des",
  "le", "la", "el", "al", "bin", "ibn", "ten", "ter", "di",
])

// Surnames common across many WC qualifiers — prefix with first initial
// to disambiguate. Unique surnames keep just the last name (FIFA card
// convention for iconic players).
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

/**
 * Fallback short-name derivation — only used as a PLACEHOLDER until
 * enrich runs. Real short names come from Kaggle's `short_name` column
 * (rovnez ships it; local CSV doesn't, falls back to this rule).
 */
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

/** Conservative placeholder stats — enrich overwrites with Kaggle data.
 *  Kept intentionally bland so unmatched players don't masquerade as
 *  elites. The user-facing rating stays low until Kaggle confirms. */
function placeholderStats(position: Position): PlayerStats {
  switch (position) {
    case "GK":  return { pace: 50, shooting: 22, passing: 55, dribbling: 30, defending: 40, physical: 70 }
    case "DEF": return { pace: 65, shooting: 45, passing: 60, dribbling: 55, defending: 70, physical: 72 }
    case "MID": return { pace: 65, shooting: 60, passing: 70, dribbling: 65, defending: 60, physical: 65 }
    case "FWD": return { pace: 70, shooting: 70, passing: 60, dribbling: 70, defending: 35, physical: 65 }
  }
}

// Build lookups: API-Football team_id → (code, name) and
// normalized nationality string → (code, name). The team-id path is
// authoritative — every WC player should resolve via team_id since
// the /players?league=1 endpoint scopes to WC squads. Nationality
// string is a fallback for the rare case where statistics[] is empty.
const TEAM_ID_TO_NATION = new Map<number, { code: string; name: string }>()
const NATIONALITY_TO_NATION = new Map<string, { code: string; name: string }>()
for (const n of WC_2026_NATIONS) {
  if (n.apiFootballTeamId) {
    TEAM_ID_TO_NATION.set(n.apiFootballTeamId, { code: n.code, name: n.name })
  }
  NATIONALITY_TO_NATION.set(n.name.toLowerCase(), { code: n.code, name: n.name })
}

async function fetchPlayersPage(apiKey: string, page: number): Promise<PlayersResponse> {
  const url = `${API_BASE}/players?league=${WC_LEAGUE_ID}&season=${WC_SEASON}&page=${page}`
  const res = await fetch(url, { headers: { "x-apisports-key": apiKey } })
  if (!res.ok) throw new Error(`page ${page}: ${res.status} ${res.statusText}`)
  return (await res.json()) as PlayersResponse
}

async function fetchAllPages(apiKey: string): Promise<PlayersResponse["response"]> {
  const all: PlayersResponse["response"] = []
  let page = 1
  while (true) {
    process.stdout.write(`page ${page}… `)
    const data = await fetchPlayersPage(apiKey, page)
    all.push(...data.response)
    const total = data.paging?.total ?? 1
    console.log(`${data.response.length} players (cum ${all.length}, ${page}/${total})`)
    if (page >= total) break
    page++
    await new Promise((r) => setTimeout(r, RATE_LIMIT_MS))
  }
  return all
}

async function main() {
  const apiKey = process.env.API_FOOTBALL_KEY
  if (!apiKey) {
    console.error("API_FOOTBALL_KEY missing — set it in .env.local")
    process.exit(1)
  }
  const dryRun = process.argv.includes("--dry-run")

  console.log(`Fetching WC 2026 player pool via /players?league=${WC_LEAGUE_ID}&season=${WC_SEASON}…\n`)
  const entries = await fetchAllPages(apiKey)
  console.log(`\nTotal entries returned: ${entries.length}`)

  const seen = new Set<number>()
  const seed: SeedPlayer[] = []
  const unknownTeam: { name: string; teamId?: number; teamName?: string }[] = []
  const noStatistics: string[] = []

  for (const e of entries) {
    const p = e.player
    // Dedup by API-Football ID — same player can appear once per team
    // they've featured for in the season. Keep the first seen.
    if (seen.has(p.id)) continue
    seen.add(p.id)

    // Resolve the player's WC nation. Prefer statistics[].team.id
    // matched against WC_2026_NATIONS.apiFootballTeamId. Fall back to
    // the player's nationality string when statistics are empty.
    let nation: { code: string; name: string } | undefined
    const stats0 = e.statistics?.[0]
    if (stats0?.team?.id) {
      nation = TEAM_ID_TO_NATION.get(stats0.team.id)
    }
    if (!nation && p.nationality) {
      nation = NATIONALITY_TO_NATION.get(p.nationality.toLowerCase())
    }
    if (!nation) {
      unknownTeam.push({
        name: `${p.firstname} ${p.lastname}`,
        teamId: stats0?.team?.id,
        teamName: stats0?.team?.name,
      })
      continue
    }
    if (!stats0) noStatistics.push(`${p.firstname} ${p.lastname} (${nation.code})`)

    const position = mapPosition(stats0?.games?.position ?? null)
    const firstname = decodeHtmlEntities(p.firstname || "").trim()
    const lastname = decodeHtmlEntities(p.lastname || "").trim()
    const apiFullName = `${firstname} ${lastname}`.replace(/\s+/g, " ").trim()
    const displayPlaceholder = apiFullName || decodeHtmlEntities(p.name || "").trim()

    seed.push({
      id: `af-${p.id}`,
      // PLACEHOLDERS — enrich overwrites name + shortName from Kaggle's canonical Name.
      name: displayPlaceholder,
      shortName: deriveShortName(displayPlaceholder),
      nationality: nation.name,
      nationalityCode: nation.code,
      position,
      // PLACEHOLDERS — enrich overwrites with Kaggle FC26 overall.
      rank: "squad-player",
      rating: 60,
      stats: placeholderStats(position),
      apiFootballId: p.id,
      apiFirstname: firstname,
      apiLastname: lastname,
      apiFullName,
      ...(stats0?.games?.number != null ? { jerseyNumber: stats0.games.number } : {}),
      ...(p.birth?.date ? { dateOfBirth: p.birth.date } : {}),
      ...(parseHeightCm(p.height) != null ? { heightCm: parseHeightCm(p.height)! } : {}),
      ...(p.photo ? { imageUrl: p.photo } : {}),
    })
  }

  // Per-nation summary so we can spot squads missing entirely.
  const byNat = new Map<string, number>()
  for (const s of seed) {
    byNat.set(s.nationalityCode, (byNat.get(s.nationalityCode) ?? 0) + 1)
  }
  console.log(`\n=== SUMMARY ===`)
  console.log(`Total players written: ${seed.length}`)
  console.log(`Nations represented:   ${byNat.size} / 48`)
  if (unknownTeam.length > 0) {
    console.log(`\nUnresolved-nation entries (not in WC_2026_NATIONS, skipped): ${unknownTeam.length}`)
    for (const u of unknownTeam.slice(0, 20)) {
      console.log(`  - ${u.name}  team=${u.teamName ?? "?"} (id ${u.teamId ?? "?"})`)
    }
    if (unknownTeam.length > 20) console.log(`  …+${unknownTeam.length - 20} more`)
  }
  if (noStatistics.length > 0) {
    console.log(`\n${noStatistics.length} player(s) had no /statistics — nation resolved via nationality string fallback:`)
    for (const n of noStatistics.slice(0, 10)) console.log(`  - ${n}`)
    if (noStatistics.length > 10) console.log(`  …+${noStatistics.length - 10} more`)
  }
  // Nations with zero players returned (squad not yet published or
  // api-football didn't tag them on this league).
  const presentCodes = new Set(byNat.keys())
  const missing = WC_2026_NATIONS.filter((n) => n.apiFootballTeamId && !presentCodes.has(n.code))
  if (missing.length > 0) {
    console.log(`\n${missing.length} nation(s) returned no players (run again closer to kickoff):`)
    for (const m of missing) console.log(`  - ${m.code}  ${m.name}`)
  }

  if (dryRun) {
    console.log(`\n--dry-run: not writing ${SEED_PATH}`)
    return
  }
  fs.writeFileSync(SEED_PATH, JSON.stringify(seed, null, 2) + "\n")
  console.log(`\nWrote ${SEED_PATH}`)
  console.log(`Next: npm run enrich:fc26  (matches against Kaggle, overwrites name + shortName + rating + stats)`)
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
