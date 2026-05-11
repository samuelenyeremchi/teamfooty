#!/usr/bin/env tsx
// scripts/seed-from-api-football.ts
//
// Build src/data/wc26-provisional.json directly from api-football's
// /players/squads endpoint. Bypasses Wikipedia/Transfermarkt/Sofifa
// entirely — useful when those sources don't yet have WC squads
// (pre-May 25) or when we just want practice-mode data quickly.
//
// The api-football /players/squads response covers ~25 called-up
// players per nation as the federations register call-ups. The
// roster updates over the run-up and locks in once May-25 squads
// land. Re-run this script any time to refresh.
//
// Run:
//   npm run seed:api-football
//   npm run seed:api-football -- --dry-run
//
// Output: src/data/wc26-provisional.json — array of Player records.
// Stats + ratings are HEURISTIC placeholders (no real attribute
// data from /players/squads). Re-author once sofifa data is ready.

import { config as loadEnv } from "dotenv"
import * as fs from "node:fs"
import * as path from "node:path"
loadEnv({ path: path.resolve(process.cwd(), ".env.local") })
loadEnv({ path: path.resolve(process.cwd(), ".env") })

import { WC_2026_NATIONS } from "./scrape/common"

const API_BASE = "https://v3.football.api-sports.io"
const SEED_PATH = path.resolve(process.cwd(), "src/data/wc26-provisional.json")

// Mirror of the Player shape from src/types/index.ts — kept inline so
// this script doesn't import the app's TypeScript path aliases.
type Position = "GK" | "DEF" | "MID" | "FWD"
type PlayerRank = "world-class" | "elite" | "first-team" | "squad-player"
interface PlayerStats {
  pace: number; shooting: number; passing: number
  dribbling: number; defending: number; physical: number
}
interface Player {
  id: string
  name: string
  shortName: string
  nationality: string
  nationalityCode: string
  position: Position
  rank: PlayerRank
  rating: number
  stats: PlayerStats
  apiFootballId?: number
  jerseyNumber?: number
}

interface SquadsResponse {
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

function mapPosition(raw: string | null): Position {
  const p = raw?.toLowerCase()
  if (p === "goalkeeper") return "GK"
  if (p === "defender") return "DEF"
  if (p === "midfielder") return "MID"
  if (p === "attacker") return "FWD"
  return "MID" // fallback for unknowns — practice-mode tolerant
}

// Suffixes that are virtually always rank markers (English / Spanish /
// Portuguese), not part of the actual surname. "Vinicius Junior" → strip
// "junior" → "Vinicius" reads correctly.
//
// Deliberately NOT in this set: "filho", "neto". Those are technically
// rank suffixes in Brazilian Portuguese (son / grandson) but are way more
// often the actual surname — Pedro Neto plays for Portugal, plenty of
// "Filho" players have it as their family name. Auto-stripping them
// produced wrong results like "Pedro" with no last name. Use a
// STAR_OVERRIDES entry for the rare cases where Filho/Neto really is a
// rank marker on a particular player.
const NAME_SUFFIXES = new Set([
  "jr", "jr.", "junior", "júnior",
  "sr", "sr.", "senior",
  "ii", "iii", "iv",
])

// Surname particles that should stay attached to the last token —
// "van Dijk" reads correctly as "Van Dijk", not "Dijk". When a
// particle precedes the last token, the compound is kept intact.
const SURNAME_PARTICLES = new Set([
  "van", "von", "de", "der", "den", "do", "da", "dos", "des",
  "le", "la", "el", "al", "bin", "ibn", "ten", "ter", "di",
])

// Surnames that are common across many WC qualifiers — get prefixed
// with the first initial to disambiguate ("Bruno Fernandes" vs
// "Manuel Fernandes" → "B. Fernandes" / "M. Fernandes"). Unique
// surnames (Mbappe, Haaland, Bellingham) keep just the last name,
// which matches FIFA card convention for iconic players.
const COMMON_SURNAMES = new Set([
  // Portuguese / Brazilian
  "silva", "santos", "costa", "alves", "souza", "sousa", "lima",
  "pereira", "oliveira", "rocha", "carvalho", "ribeiro", "mendes",
  "barbosa", "fernandes", "dias", "ferreira", "almeida", "neves",
  "rodrigues", "martins", "monteiro", "gomes", "lopes",
  // Spanish
  "garcia", "rodriguez", "martinez", "lopez", "gonzalez", "perez",
  "sanchez", "ramirez", "torres", "flores", "rivera", "morales",
  "ortiz", "vargas", "diaz", "hernandez", "ruiz", "navarro",
  "romero", "alvarez", "gutierrez", "molina", "delgado", "soto",
  // North African / Middle Eastern
  "ahmed", "hassan", "ibrahim", "khan", "ali",
  // East Asian
  "kim", "lee", "park", "choi", "yamamoto", "tanaka", "suzuki",
  "watanabe", "ito", "sato", "saito", "kato",
  // Anglo
  "smith", "jones", "williams", "brown", "johnson", "wilson",
  // Germanic
  "muller", "schmidt", "schneider", "fischer", "weber",
])

function deriveShortName(name: string): string {
  const trimmed = decodeHtmlEntities(name).trim()
  const parts = trimmed.split(/\s+/).filter((p) => !NAME_SUFFIXES.has(p.toLowerCase()))
  if (parts.length === 0) return trimmed
  if (parts.length === 1) return parts[0]

  // Walk back from the last token absorbing any particles, so
  // "Virgil van Dijk" → surname = "van Dijk" (kept as a unit).
  let surnameStart = parts.length - 1
  while (surnameStart > 0 && SURNAME_PARTICLES.has(parts[surnameStart - 1].toLowerCase())) {
    surnameStart--
  }
  // Capitalise the particle in the rendered surname so it reads
  // naturally as "Van Dijk", "De Bruyne", "Di Maria".
  const surname = parts.slice(surnameStart)
    .map((p, i) => i === 0 && SURNAME_PARTICLES.has(p.toLowerCase()) ? p[0].toUpperCase() + p.slice(1).toLowerCase() : p)
    .join(" ")

  // No first name left after particle absorption (e.g., "Van Dijk")
  // → return the surname unit as-is.
  if (surnameStart === 0) return surname

  // Disambiguate if the bare last token is a common surname.
  // Otherwise iconic single surname reads cleanly on the card.
  // Normalize diacritics before checking — "Martínez" must match
  // "martinez" in COMMON_SURNAMES; otherwise we'd miss every Spanish
  // / Portuguese / French surname that comes back accented from api-
  // football.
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

function hashSeed(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) - h) + s.charCodeAt(i)
    h |= 0
  }
  return Math.abs(h)
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n))
}

/** Decode the handful of HTML entities api-football's player feed
 *  occasionally ships with. Most names come through clean Unicode,
 *  but apostrophe-bearing names (O'Reilly, D'Ambrosio, M'Bappé) sometimes
 *  arrive as `&apos;` / `&#39;` instead of a real "'". Without decoding,
 *  the name renders as "N. O&apos;Reilly" on cards and breaks every
 *  downstream name-match. */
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

function defaultStats(position: Position, seed: number): PlayerStats {
  // ±3 deterministic variation per player so the cards don't all
  // look identical. Real attribute data backfills in a later pass.
  const w = (n: number) => n + ((seed % 7) - 3)
  switch (position) {
    case "GK":  return { pace: clamp(w(50), 40, 60), shooting: 22, passing: 55, dribbling: 30, defending: 40, physical: clamp(w(80), 72, 88) }
    case "DEF": return { pace: clamp(w(70), 60, 80), shooting: 45, passing: 65, dribbling: 60, defending: clamp(w(80), 70, 88), physical: clamp(w(80), 72, 88) }
    case "MID": return { pace: clamp(w(72), 62, 82), shooting: 70, passing: clamp(w(78), 70, 86), dribbling: clamp(w(76), 68, 84), defending: 65, physical: 72 }
    case "FWD": return { pace: clamp(w(80), 70, 90), shooting: clamp(w(80), 70, 88), passing: 70, dribbling: clamp(w(78), 68, 88), defending: 35, physical: 72 }
  }
}

function deriveRating(jerseyNumber: number | null, seed: number): number {
  // Heuristic range deliberately CAPPED AT 75 — keeps non-curated
  // players in first-team or below, so the Elite + World Class tiers
  // are populated exclusively by the curated STAR_OVERRIDES list.
  // Otherwise random bench / squad players (Anton, Woltemade,
  // Hajisafi…) bleed into Elite via the ±4 spread on a 72 base.
  // base 66 + variation ±3 + starter boost +3 → 63-72 / 66-75 range.
  const base = 66
  const variation = (seed % 7) - 3
  const starterBoost = jerseyNumber !== null && jerseyNumber <= 11 ? 3 : 0
  return clamp(base + variation + starterBoost, 60, 75)
}

function deriveRank(rating: number): PlayerRank {
  if (rating >= 82) return "world-class"
  if (rating >= 78) return "elite"
  if (rating >= 72) return "first-team"
  return "squad-player"
}

async function fetchSquad(apiKey: string, teamId: number): Promise<SquadsResponse> {
  const res = await fetch(`${API_BASE}/players/squads?team=${teamId}`, {
    headers: { "x-apisports-key": apiKey },
  })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return (await res.json()) as SquadsResponse
}

async function main() {
  const apiKey = process.env.API_FOOTBALL_KEY
  if (!apiKey) {
    console.error("API_FOOTBALL_KEY missing — set it in .env.local")
    process.exit(1)
  }
  const dryRun = process.argv.includes("--dry-run")

  const allPlayers: Player[] = []
  const summary: { code: string; name: string; count: number }[] = []
  let skipped = 0

  for (const nation of WC_2026_NATIONS) {
    if (!nation.apiFootballTeamId) {
      console.warn(`[${nation.code}] no apiFootballTeamId — skipping`)
      skipped++
      continue
    }
    process.stdout.write(`[${nation.code}] ${nation.name}… `)
    try {
      const data = await fetchSquad(apiKey, nation.apiFootballTeamId)
      const players = data.response[0]?.players ?? []
      for (const p of players) {
        const position = mapPosition(p.position)
        const seed = hashSeed(`${nation.code}-${p.id}`)
        const rating = deriveRating(p.number, seed)
        allPlayers.push({
          id: `af-${p.id}`,
          name: decodeHtmlEntities(p.name),
          shortName: deriveShortName(p.name),
          nationality: nation.name,
          nationalityCode: nation.code,
          position,
          rank: deriveRank(rating),
          rating,
          stats: defaultStats(position, seed),
          apiFootballId: p.id,
          ...(p.number != null ? { jerseyNumber: p.number } : {}),
        })
      }
      summary.push({ code: nation.code, name: nation.name, count: players.length })
      console.log(`${players.length} players`)
    } catch (err) {
      console.log(`FAILED: ${err instanceof Error ? err.message : String(err)}`)
    }
    // Courtesy throttle — paid tier is 7500/day, this loop is ≤48 calls
    // but the rate limit per minute is what bites. 3s = ≤20/min.
    await new Promise((r) => setTimeout(r, 3_000))
  }

  console.log(`\n=== SUMMARY ===`)
  console.log(`Nations processed: ${summary.length}`)
  console.log(`Nations skipped:   ${skipped}`)
  console.log(`Total players:     ${allPlayers.length}`)
  if (summary.length < 48) {
    console.log(`\nNations with no players returned (likely api-football has no squad yet — try again later):`)
    for (const n of WC_2026_NATIONS) {
      if (!n.apiFootballTeamId) continue
      if (!summary.find((s) => s.code === n.code)) console.log(`  ${n.code}  ${n.name}`)
    }
  }

  if (dryRun) {
    console.log("\n--dry-run: not writing seed file")
    return
  }
  fs.writeFileSync(SEED_PATH, JSON.stringify(allPlayers, null, 2) + "\n")
  console.log(`\nWrote ${SEED_PATH}`)
  console.log(`Next: POST /api/admin/register-players to register the new tokenIds on Base Sepolia.`)
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
