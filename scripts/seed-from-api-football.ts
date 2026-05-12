#!/usr/bin/env tsx
// scripts/seed-from-api-football.ts
//
// Build src/data/wc26-provisional.json by combining:
//   * Kaggle FC26 CSV (data-raw/EAFC26-Men.csv) as the PRIMARY source
//     of names, OVR ratings, 6-stat block, sub-positions. Local file,
//     zero API calls. Names are EA's canonical "Mohamed Salah" form,
//     not API-Football's sparse "Mohsen".
//   * API-Football /players/squads?team={NAT_ID} for each WC 2026
//     nation as the SOURCE OF SQUAD MEMBERSHIP (who's actually called
//     up) and the source of apiFootballId (needed for live-stats
//     matching later). 48 calls. Partial-name field unused — Kaggle
//     wins on display.
//
// For each squad member returned by /players/squads:
//   1. Match against Kaggle CSV rows of the same nation by name (the
//      enrich script's tokens/fuzzy logic, simplified).
//   2. On match: write a seed record with Kaggle's Name + OVR + stats
//      + sub-position, attach apiFootballId + jersey from API-Football.
//   3. On miss: write a fallback record with API-Football's partial
//      name + placeholder rating; flag in the unmatched-report for
//      hand-curation.
//
// Kaggle players whose nation is in the WC pool but who AREN'T in
// /players/squads (retired, dropped, EA hasn't refreshed) are NOT
// written — squad list is the source of "is at the WC".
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
const KAGGLE_CSV_PATH = path.resolve(process.cwd(), "data-raw/EAFC26-Men.csv")
const REPORT_PATH = path.resolve(process.cwd(), "data-raw/seed-unmatched-report.json")
// Default tier is 75 req/min = 800 ms/req; pad for headroom. 48 calls
// finishes in ~40s. Paid tiers (450/min+) effectively ignore this.
const RATE_LIMIT_MS = 800

type Position = "GK" | "DEF" | "MID" | "FWD"
type SubPosition =
  | "GK"
  | "LB" | "CB" | "RB"
  | "DM" | "CM" | "AM" | "LM" | "RM"
  | "LW" | "ST" | "RW"
type PlayerRank = "world-class" | "elite" | "first-team" | "squad-player"
interface PlayerStats {
  pace: number; shooting: number; passing: number
  dribbling: number; defending: number; physical: number
}

interface SeedPlayer {
  id: string
  name: string
  shortName: string
  nationality: string
  nationalityCode: string
  position: Position
  subPosition?: SubPosition
  subPositions?: SubPosition[]
  rank: PlayerRank
  rating: number
  stats: PlayerStats
  apiFootballId: number
  jerseyNumber?: number
  fc26Enriched: boolean
}

// ---- API-Football types (only the fields we read) -------------------

interface SquadsResponse {
  response: Array<{
    team: { id: number; name: string }
    players: Array<{
      id: number
      name: string            // partial, e.g. "Mohsen" — we ignore for display
      age: number | null
      number: number | null
      position: string | null // "Goalkeeper" / "Defender" / "Midfielder" / "Attacker"
    }>
  }>
  errors?: unknown[]
}

// ---- Kaggle CSV types ------------------------------------------------

interface KagglePlayer {
  /** EA's canonical display name. Always full given + family. */
  name: string
  /** ISO-style nation string from the CSV (raw, before normalize). */
  nationality: string
  /** EA overall rating 1-99. */
  ovr: number
  /** Sub-position string from CSV's `Position` column (e.g. "RM"). */
  position: string
  /** Alternative positions, parsed from "['RW', 'LM']" → ["RW", "LM"]. */
  altPositions: string[]
  stats: PlayerStats
}

// ---- Position parsing ------------------------------------------------

const SUB_TO_PRIMARY: Record<string, Position> = {
  GK: "GK",
  LB: "DEF", CB: "DEF", RB: "DEF", LWB: "DEF", RWB: "DEF",
  CDM: "MID", DM: "MID", CM: "MID", CAM: "MID", AM: "MID",
  LM: "MID", RM: "MID",
  LW: "FWD", LF: "FWD", ST: "FWD", CF: "FWD", RF: "FWD", RW: "FWD",
}

function parsePrimaryPosition(fifaCode: string): Position {
  const code = fifaCode.trim().toUpperCase()
  if (code in SUB_TO_PRIMARY) return SUB_TO_PRIMARY[code]
  // Fall back to a single-letter prefix if unknown
  if (code.startsWith("G")) return "GK"
  if (code.startsWith("D") || code.startsWith("L") && code.endsWith("B") || code.startsWith("R") && code.endsWith("B")) return "DEF"
  if (code.startsWith("F") || code.startsWith("ST")) return "FWD"
  return "MID"
}

/** Map FIFA codes to our SubPosition union. Returns null for unknown. */
function parseSubPosition(fifaCode: string): SubPosition | null {
  const code = fifaCode.trim().toUpperCase()
  // Already-canonical
  if (["GK","LB","CB","RB","DM","CM","AM","LM","RM","LW","ST","RW"].includes(code)) {
    return code as SubPosition
  }
  // Close-enough mappings
  const map: Record<string, SubPosition> = {
    LWB: "LB", RWB: "RB", CDM: "DM", CAM: "AM",
    LF: "LW", RF: "RW", CF: "ST",
  }
  return map[code] ?? null
}

/** Parse the CSV's "['RW', 'LM']" string into an array of FIFA codes. */
function parseAltPositions(raw: string): string[] {
  if (!raw) return []
  // Strip quotes + brackets, split on commas, trim each token.
  return raw
    .replace(/[\[\]'"]/g, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
}

// ---- Name + nation normalization (lifted from enrich script) ---------

function normalize(s: string): string {
  return s
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    // Strip non-ASCII (Arabic / Hebrew / Hangul suffixes).
    .replace(/[^\x20-\x7e\s]/g, "")
    .replace(/[.\-']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

function tokensOf(s: string): string[] {
  return normalize(s).split(/\s+/).filter(Boolean)
}

function lastToken(s: string): string {
  const t = tokensOf(s)
  return t[t.length - 1] ?? ""
}

const NATIONALITY_ALIASES: Record<string, string> = {
  "korea republic": "south korea",
  "cote d ivoire": "ivory coast",
  "czech republic": "czechia",
  "democratic republic of the congo": "dr congo",
  "congo dr": "dr congo",
  "turkey": "turkiye",
  "türkiye": "turkiye",
  "holland": "netherlands",
  "nederland": "netherlands",
  "nederlands": "netherlands",
}

function normalizeNation(s: string): string {
  const n = normalize(s)
  return NATIONALITY_ALIASES[n] ?? n
}

// ---- Name matching (lifted from enrich-from-fc26-csv.ts) ------------

function tokenLike(a: string, b: string): boolean {
  if (a === b) return true
  if (a.length === 1 && b[0] === a) return true
  if (b.length === 1 && a[0] === b) return true
  if (a.length >= 3 && b.length >= 3) {
    if (a.startsWith(b) || b.startsWith(a)) return true
  }
  if ((a === "jr" && b.startsWith("ju")) || (b === "jr" && a.startsWith("ju"))) return true
  return false
}

function fuzzyMatch(seedTokens: string[], kaggleTokens: string[]): boolean {
  if (seedTokens.length === 0 || kaggleTokens.length === 0) return false
  // Every seed token has SOME kaggle token that resembles it (allow
  // initial expansion + prefix). Requires at least one substantive
  // (non-initial) match.
  let substantive = 0
  for (const st of seedTokens) {
    const km = kaggleTokens.find((k) => tokenLike(st, k))
    if (!km) return false
    if (st.length > 1 && km.length > 1) substantive++
  }
  return substantive >= 1
}

// ---- CSV parsing -----------------------------------------------------

function parseCSVRow(line: string): string[] {
  const out: string[] = []
  let cur = ""
  let inQuote = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (inQuote) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ }
      else if (c === '"') { inQuote = false }
      else { cur += c }
    } else {
      if (c === '"') inQuote = true
      else if (c === ",") { out.push(cur); cur = "" }
      else cur += c
    }
  }
  out.push(cur)
  return out
}

function loadKaggleCSV(): KagglePlayer[] {
  if (!fs.existsSync(KAGGLE_CSV_PATH)) {
    console.error(`Kaggle CSV missing: ${KAGGLE_CSV_PATH}`)
    process.exit(1)
  }
  const text = fs.readFileSync(KAGGLE_CSV_PATH, "utf-8")
  const lines = text.split("\n")
  const header = parseCSVRow(lines[0])
  const idxOf = (...names: string[]) => {
    for (const n of names) {
      const i = header.indexOf(n)
      if (i >= 0) return i
    }
    return -1
  }
  const iName = idxOf("Name", "short_name", "long_name")
  const iNat = idxOf("Nation", "nationality_name", "Country")
  const iOvr = idxOf("OVR", "overall", "Overall")
  const iPac = idxOf("PAC", "pace", "Pace")
  const iSho = idxOf("SHO", "shooting", "Shooting")
  const iPas = idxOf("PAS", "passing", "Passing")
  const iDri = idxOf("DRI", "dribbling", "Dribbling")
  const iDef = idxOf("DEF", "defending", "Defending")
  const iPhy = idxOf("PHY", "physic", "Physical")
  const iPos = idxOf("Position", "player_positions")
  const iAlt = idxOf("Alternative positions")
  if ([iName, iNat, iOvr, iPos].some((i) => i < 0)) {
    throw new Error(`CSV missing required columns. Header: ${header.slice(0, 30).join(",")}`)
  }

  const players: KagglePlayer[] = []
  for (let li = 1; li < lines.length; li++) {
    const line = lines[li]
    if (!line.trim()) continue
    const row = parseCSVRow(line)
    if (row.length < header.length / 2) continue
    const ovr = Number(row[iOvr])
    if (!Number.isFinite(ovr) || ovr < 40) continue
    players.push({
      name: row[iName],
      nationality: row[iNat],
      ovr,
      position: row[iPos],
      altPositions: iAlt >= 0 ? parseAltPositions(row[iAlt]) : [],
      stats: {
        pace: Number(row[iPac]) || 50,
        shooting: Number(row[iSho]) || 50,
        passing: Number(row[iPas]) || 50,
        dribbling: Number(row[iDri]) || 50,
        defending: Number(row[iDef]) || 50,
        physical: Number(row[iPhy]) || 50,
      },
    })
  }
  return players
}

// ---- Rank derivation -------------------------------------------------

function ratingToRank(r: number): PlayerRank {
  if (r >= 87) return "world-class"
  if (r >= 82) return "elite"
  if (r >= 75) return "first-team"
  return "squad-player"
}

// ---- Short-name derivation (placeholder for unmatched players) ------

const NAME_SUFFIXES = new Set(["jr", "jr.", "junior", "júnior", "sr", "sr.", "senior", "ii", "iii", "iv"])
const SURNAME_PARTICLES = new Set([
  "van", "von", "de", "der", "den", "do", "da", "dos", "des",
  "le", "la", "el", "al", "bin", "ibn", "ten", "ter", "di",
])
const COMMON_SURNAMES = new Set([
  "silva", "santos", "costa", "fernandes", "rodrigues", "martins",
  "garcia", "rodriguez", "martinez", "lopez", "gonzalez", "hernandez",
  "diaz", "perez", "sanchez", "ramirez", "torres", "alvarez", "ruiz",
  "ahmed", "hassan", "ibrahim", "ali",
  "kim", "lee", "park", "yamamoto", "tanaka",
  "smith", "jones", "williams", "muller",
])

function deriveShortName(name: string): string {
  const trimmed = name.trim()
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

  const lastNorm = parts[parts.length - 1]
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
  if (COMMON_SURNAMES.has(lastNorm)) {
    return `${parts[0][0].toUpperCase()}. ${surname}`
  }
  return surname
}

function placeholderStats(position: Position): PlayerStats {
  switch (position) {
    case "GK":  return { pace: 50, shooting: 22, passing: 55, dribbling: 30, defending: 40, physical: 70 }
    case "DEF": return { pace: 65, shooting: 45, passing: 60, dribbling: 55, defending: 70, physical: 72 }
    case "MID": return { pace: 65, shooting: 60, passing: 70, dribbling: 65, defending: 60, physical: 65 }
    case "FWD": return { pace: 70, shooting: 70, passing: 60, dribbling: 70, defending: 35, physical: 65 }
  }
}

function mapApiPosition(raw: string | null): Position {
  const p = raw?.toLowerCase() ?? ""
  if (p.startsWith("goal")) return "GK"
  if (p.startsWith("def")) return "DEF"
  if (p.startsWith("mid")) return "MID"
  if (p.startsWith("att") || p.startsWith("for")) return "FWD"
  return "MID"
}

// ---- API call --------------------------------------------------------

async function fetchSquad(apiKey: string, teamId: number): Promise<SquadsResponse> {
  const res = await fetch(`${API_BASE}/players/squads?team=${teamId}`, {
    headers: { "x-apisports-key": apiKey },
  })
  if (!res.ok) throw new Error(`squads team=${teamId}: ${res.status} ${res.statusText}`)
  return (await res.json()) as SquadsResponse
}

// ---- Matching --------------------------------------------------------

/** Match an API-Football squad entry to a Kaggle player from the same
 *  nation. The API-Football name is often partial ("Mohsen") so we
 *  fan out — exact match first, then last-token, then fuzzy. */
function matchSquadToKaggle(
  squadName: string,
  squadPosition: Position,
  kaggleNation: KagglePlayer[],
): KagglePlayer | null {
  const seedTokens = tokensOf(squadName)
  const seedLast = lastToken(squadName)
  if (seedTokens.length === 0) return null

  // Exact normalized match (rare for partial names but cheap).
  for (const kp of kaggleNation) {
    if (normalize(kp.name) === normalize(squadName)) return kp
  }

  // Match by last token (works for "Mohsen" → "Mohamed Mohsen Salah")
  // — when multiple, prefer same primary position + highest OVR.
  const lastTokenCandidates: KagglePlayer[] = []
  for (const kp of kaggleNation) {
    const kTokens = tokensOf(kp.name)
    if (kTokens.includes(seedLast)) lastTokenCandidates.push(kp)
  }
  if (lastTokenCandidates.length > 0) {
    const samePosition = lastTokenCandidates.filter((kp) => parsePrimaryPosition(kp.position) === squadPosition)
    const pool = samePosition.length > 0 ? samePosition : lastTokenCandidates
    return pool.reduce((a, b) => (a.ovr >= b.ovr ? a : b))
  }

  // Fuzzy: every seed token has a kaggle token it resembles.
  const fuzzy: KagglePlayer[] = []
  for (const kp of kaggleNation) {
    const kTokens = tokensOf(kp.name)
    if (fuzzyMatch(seedTokens, kTokens)) fuzzy.push(kp)
  }
  if (fuzzy.length > 0) {
    const samePosition = fuzzy.filter((kp) => parsePrimaryPosition(kp.position) === squadPosition)
    const pool = samePosition.length > 0 ? samePosition : fuzzy
    return pool.reduce((a, b) => (a.ovr >= b.ovr ? a : b))
  }

  return null
}

// ---- Main ------------------------------------------------------------

async function main() {
  const apiKey = process.env.API_FOOTBALL_KEY
  if (!apiKey) {
    console.error("API_FOOTBALL_KEY missing — set it in .env.local")
    process.exit(1)
  }
  const dryRun = process.argv.includes("--dry-run")

  console.log(`Loading Kaggle CSV ${KAGGLE_CSV_PATH}…`)
  const kaggleAll = loadKaggleCSV()
  console.log(`Parsed ${kaggleAll.length} Kaggle players.\n`)

  // Bucket Kaggle players by normalized nation, filtered to WC nations.
  const wcNations = new Map<string, { code: string; name: string }>()
  for (const n of WC_2026_NATIONS) {
    if (n.apiFootballTeamId) wcNations.set(normalizeNation(n.name), { code: n.code, name: n.name })
  }
  const kaggleByNation = new Map<string, KagglePlayer[]>()
  for (const kp of kaggleAll) {
    const nn = normalizeNation(kp.nationality)
    if (!wcNations.has(nn)) continue
    const list = kaggleByNation.get(nn) ?? []
    list.push(kp)
    kaggleByNation.set(nn, list)
  }
  console.log(`Kaggle WC pool: ${[...kaggleByNation.values()].reduce((s, l) => s + l.length, 0)} players across ${kaggleByNation.size} nations.\n`)

  const seed: SeedPlayer[] = []
  const unmatched: { code: string; nation: string; apiName: string; apiFootballId: number; position: Position; jersey?: number }[] = []
  const seen = new Set<number>()
  let teamsProcessed = 0
  let teamsFailed = 0

  for (const nation of WC_2026_NATIONS) {
    if (!nation.apiFootballTeamId) continue
    process.stdout.write(`[${nation.code}] ${nation.name}… `)
    let squadList: SquadsResponse["response"][0]["players"] = []
    try {
      const data = await fetchSquad(apiKey, nation.apiFootballTeamId)
      squadList = data.response[0]?.players ?? []
    } catch (err) {
      console.log(`FAILED: ${err instanceof Error ? err.message : String(err)}`)
      teamsFailed++
      continue
    }

    const nn = normalizeNation(nation.name)
    const kagglePool = kaggleByNation.get(nn) ?? []
    let matched = 0
    for (const sp of squadList) {
      if (seen.has(sp.id)) continue
      seen.add(sp.id)
      const apiPos = mapApiPosition(sp.position)
      const kp = matchSquadToKaggle(sp.name, apiPos, kagglePool)
      if (kp) {
        const sub = parseSubPosition(kp.position)
        const altSubs = kp.altPositions.map(parseSubPosition).filter((s): s is SubPosition => s !== null)
        const allSubs = sub ? [sub, ...altSubs.filter((s) => s !== sub)] : altSubs
        seed.push({
          id: `af-${sp.id}`,
          name: kp.name,
          shortName: deriveShortName(kp.name),
          nationality: nation.name,
          nationalityCode: nation.code,
          position: parsePrimaryPosition(kp.position),
          ...(sub ? { subPosition: sub } : {}),
          ...(allSubs.length > 0 ? { subPositions: allSubs } : {}),
          rank: ratingToRank(kp.ovr),
          rating: kp.ovr,
          stats: kp.stats,
          apiFootballId: sp.id,
          ...(sp.number != null ? { jerseyNumber: sp.number } : {}),
          fc26Enriched: true,
        })
        matched++
      } else {
        // No Kaggle hit — keep a placeholder seed record so the player
        // still exists in the marketplace + log to the unmatched
        // report for hand-curation.
        seed.push({
          id: `af-${sp.id}`,
          name: sp.name,
          shortName: deriveShortName(sp.name),
          nationality: nation.name,
          nationalityCode: nation.code,
          position: apiPos,
          rank: "squad-player",
          rating: 60,
          stats: placeholderStats(apiPos),
          apiFootballId: sp.id,
          ...(sp.number != null ? { jerseyNumber: sp.number } : {}),
          fc26Enriched: false,
        })
        unmatched.push({
          code: nation.code,
          nation: nation.name,
          apiName: sp.name,
          apiFootballId: sp.id,
          position: apiPos,
          ...(sp.number != null ? { jersey: sp.number } : {}),
        })
      }
    }
    teamsProcessed++
    console.log(`${matched}/${squadList.length} matched`)
    await new Promise((r) => setTimeout(r, RATE_LIMIT_MS))
  }

  console.log(`\n=== SUMMARY ===`)
  console.log(`Teams processed: ${teamsProcessed} / 48`)
  console.log(`Teams failed:    ${teamsFailed}`)
  console.log(`Total players:   ${seed.length}`)
  console.log(`  Matched (Kaggle): ${seed.length - unmatched.length}`)
  console.log(`  Unmatched:        ${unmatched.length}`)

  if (unmatched.length > 0) {
    const byNat = new Map<string, typeof unmatched>()
    for (const u of unmatched) {
      const list = byNat.get(u.code) ?? []
      list.push(u)
      byNat.set(u.code, list)
    }
    console.log(`\nUnmatched players by nation (kept partial API-Football name as placeholder):`)
    for (const code of [...byNat.keys()].sort()) {
      const rows = byNat.get(code)!
      console.log(`\n  ${code} (${rows.length}):`)
      for (const r of rows) {
        const jersey = r.jersey != null ? `#${r.jersey} ` : ""
        console.log(`    [${r.position}] ${jersey}${r.apiName}  (id ${r.apiFootballId})`)
      }
    }
  }

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true })
  fs.writeFileSync(REPORT_PATH, JSON.stringify({
    matched: seed.length - unmatched.length,
    unmatched: unmatched.length,
    unmatchedDetail: unmatched,
  }, null, 2) + "\n")
  console.log(`\nReport: ${REPORT_PATH}`)

  if (dryRun) {
    console.log(`--dry-run: not writing ${SEED_PATH}`)
    return
  }
  fs.writeFileSync(SEED_PATH, JSON.stringify(seed, null, 2) + "\n")
  console.log(`Wrote ${SEED_PATH}`)
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
