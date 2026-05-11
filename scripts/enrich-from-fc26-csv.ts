#!/usr/bin/env tsx
// scripts/enrich-from-fc26-csv.ts
//
// THE solution to the ratings problem. Pulls a public FC 26 player
// CSV (~18k rows, all EA FC 26 attributes incl. overall + the 6-stat
// breakdown), matches against our wc26-provisional.json seed by
// (nationality, normalized name), and overwrites rating + stats +
// rank with the real EA values.
//
// CSV source:
//   https://raw.githubusercontent.com/ismailoksuz/EAFC26-DataHub/main/data/players.csv
//   ~30 MB, no auth required. Sourced from Kaggle's
//   rovnez/fc-26-fifa-26-player-data (FC 26 release Sep 2025).
//
// Columns we read: short_name, long_name, nationality_name, overall,
// pace, shooting, passing, dribbling, defending, physic.
//
// Match strategy:
//   1. (nationality_normalized, long_name_normalized)
//   2. (nationality_normalized, short_name_normalized)
//   3. (nationality_normalized, last_token of long_name)
// Unmatched players keep their existing (heuristic or override) values.
//
// Run:
//   npm run enrich:fc26
//   npm run enrich:fc26 -- --dry-run

import { config as loadEnv } from "dotenv"
import * as fs from "node:fs"
import * as path from "node:path"
loadEnv({ path: path.resolve(process.cwd(), ".env.local") })

const CSV_URL = "https://raw.githubusercontent.com/ismailoksuz/EAFC26-DataHub/main/data/players.csv"
const SEED_PATH = path.resolve(process.cwd(), "src/data/wc26-provisional.json")
const REPORT_PATH = path.resolve(process.cwd(), "data-raw/fc26-enrich-report.json")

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
  fc26Enriched?: boolean
  [key: string]: unknown
}

function ratingToRank(r: number): PlayerRank {
  if (r >= 87) return "world-class"
  if (r >= 82) return "elite"
  if (r >= 75) return "first-team"
  return "squad-player"
}

function normalize(s: string): string {
  // Defensive HTML entity decode — api-football's seed occasionally
  // ships names with literal `&apos;` for the apostrophe in
  // O'Reilly / D'Ambrosio etc. Decode before normalising so the
  // tokens read clean.
  const decoded = s
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
  return decoded
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[.\-']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

function lastToken(s: string): string {
  const parts = normalize(s).split(/\s+/).filter(Boolean)
  return parts[parts.length - 1] ?? ""
}

// CSV nationality names → our seed nationality names. CSV uses some
// alternate forms; we map them so both sides land on the same key.
const NATIONALITY_ALIASES: Record<string, string> = {
  "korea republic": "south korea",
  "ivory coast": "ivory coast",     // identity, both sides agree
  "cote d ivoire": "ivory coast",   // some CSVs use this
  "czech republic": "czechia",
  "dr congo": "dr congo",
  "democratic republic of the congo": "dr congo",
  "congo dr": "dr congo",
  "turkey": "turkiye",
  "türkiye": "turkiye",
  "bosnia and herzegovina": "bosnia and herzegovina",
}

function normalizeNation(s: string): string {
  const n = normalize(s)
  return NATIONALITY_ALIASES[n] ?? n
}

/**
 * Minimal RFC-4180-ish CSV row parser. Handles quoted fields with
 * embedded commas + escaped double-quotes. Returns a string array
 * per row.
 */
function parseCSVRow(line: string): string[] {
  const out: string[] = []
  let cur = ""
  let inQuote = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (inQuote) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (c === '"') {
        inQuote = false
      } else {
        cur += c
      }
    } else {
      if (c === '"') inQuote = true
      else if (c === ",") { out.push(cur); cur = "" }
      else cur += c
    }
  }
  out.push(cur)
  return out
}

interface CsvPlayer {
  shortName: string
  longName: string
  nationality: string
  overall: number
  pace: number
  shooting: number
  passing: number
  dribbling: number
  defending: number
  physic: number
}

async function loadCSV(localPath: string | null): Promise<string> {
  if (localPath) {
    if (!fs.existsSync(localPath)) {
      throw new Error(`--csv path not found: ${localPath}`)
    }
    console.log(`Reading local CSV ${localPath}…`)
    return fs.readFileSync(localPath, "utf-8")
  }
  console.log(`Downloading FC 26 CSV from ${CSV_URL} (~30 MB)…`)
  const res = await fetch(CSV_URL)
  if (!res.ok) throw new Error(`CSV fetch failed: ${res.status} ${res.statusText}`)
  return await res.text()
}

async function downloadAndParseCSV(localPath: string | null): Promise<CsvPlayer[]> {
  const text = await loadCSV(localPath)
  console.log(`Loaded ${(text.length / 1_000_000).toFixed(1)} MB. Parsing…`)

  const lines = text.split("\n")
  const header = parseCSVRow(lines[0])
  // First-match-wins over a set of plausible column names. Lets us
  // read both rovnez/ismailoksuz format (short_name / long_name /
  // nationality_name / overall / pace / shooting / physic) AND
  // flynn28's format (Name / Nation / OVR / PAC / SHO / PHY). Some
  // datasets only ship one Name column — we fall back to using it
  // for both short and long.
  const idxOf = (...names: string[]): number => {
    for (const n of names) {
      const i = header.indexOf(n)
      if (i >= 0) return i
    }
    return -1
  }
  const iShort = idxOf("short_name", "Name")
  const iLong = idxOf("long_name", "Name")    // fall back to Name when no long form
  const iNat = idxOf("nationality_name", "Nation", "Country")
  const iOvr = idxOf("overall", "OVR", "Overall")
  const iPac = idxOf("pace", "PAC", "Pace")
  const iSho = idxOf("shooting", "SHO", "Shooting")
  const iPas = idxOf("passing", "PAS", "Passing")
  const iDri = idxOf("dribbling", "DRI", "Dribbling")
  const iDef = idxOf("defending", "DEF", "Defending")
  const iPhy = idxOf("physic", "PHY", "Physical")
  if ([iShort, iLong, iNat, iOvr, iPac, iSho, iPas, iDri, iDef, iPhy].some((i) => i < 0)) {
    throw new Error(`CSV missing expected columns. Got header: ${header.slice(0, 50).join(",")}`)
  }

  const players: CsvPlayer[] = []
  for (let li = 1; li < lines.length; li++) {
    const line = lines[li]
    if (!line.trim()) continue
    const row = parseCSVRow(line)
    if (row.length < header.length / 2) continue   // truncated row
    const overall = Number(row[iOvr])
    if (!Number.isFinite(overall) || overall < 40) continue
    players.push({
      shortName: row[iShort],
      longName: row[iLong],
      nationality: row[iNat],
      overall,
      pace: Number(row[iPac]) || 50,
      shooting: Number(row[iSho]) || 50,
      passing: Number(row[iPas]) || 50,
      dribbling: Number(row[iDri]) || 50,
      defending: Number(row[iDef]) || 50,
      physic: Number(row[iPhy]) || 50,
    })
  }
  console.log(`Parsed ${players.length} CSV players.`)
  return players
}

async function main() {
  const dryRun = process.argv.includes("--dry-run")
  // Optional --csv <path> to use a local CSV instead of the GitHub URL.
  // Lets operator swap to flynn28's April 2026 snapshot etc. without
  // committing the 6 MB file to the repo.
  const csvArgIdx = process.argv.indexOf("--csv")
  const localCsvPath = csvArgIdx > 0 ? process.argv[csvArgIdx + 1] : null

  if (!fs.existsSync(SEED_PATH)) {
    console.error(`seed missing: ${SEED_PATH} — run \`npm run seed:api-football\` first.`)
    process.exit(1)
  }
  const seed = JSON.parse(fs.readFileSync(SEED_PATH, "utf-8")) as Player[]
  if (!Array.isArray(seed) || seed.length === 0) {
    console.error("seed is empty — run `npm run seed:api-football` first.")
    process.exit(1)
  }

  const csvPlayers = await downloadAndParseCSV(localCsvPath)

  // Build lookups by (nation, key) + a per-nation pool for subset matching.
  // On key collision (Bellingham brothers Jude+Jobe share short_name
  // "J. Bellingham"; many Brazilians share "L. Henrique"; etc.) we keep
  // the highest-overall entry. Without this, last-iterated wins and a
  // top star can lose to their lower-rated namesake.
  const byLong = new Map<string, CsvPlayer>()
  const byShort = new Map<string, CsvPlayer>()
  const byLast = new Map<string, CsvPlayer[]>()
  const byNation = new Map<string, CsvPlayer[]>()
  const keepIfHigher = (m: Map<string, CsvPlayer>, key: string, p: CsvPlayer) => {
    const cur = m.get(key)
    if (!cur || p.overall > cur.overall) m.set(key, p)
  }
  for (const p of csvPlayers) {
    const nat = normalizeNation(p.nationality)
    keepIfHigher(byLong, `${nat}|${normalize(p.longName)}`, p)
    keepIfHigher(byShort, `${nat}|${normalize(p.shortName)}`, p)
    const lastKey = `${nat}|${lastToken(p.longName)}`
    const list = byLast.get(lastKey) ?? []
    list.push(p)
    byLast.set(lastKey, list)
    const pool = byNation.get(nat) ?? []
    pool.push(p)
    byNation.set(nat, pool)
  }

  /** Token-subset match: every seed token (post-suffix-strip) appears
   *  in the csv name's tokens. Handles single-letter initial expansion
   *  ("G." matches a csv token starting with "g") so "G. Ochoa" hits
   *  the row whose long_name starts with "Francisco Guillermo Ochoa".
   *
   *  Requires seed to have ≥2 tokens — single-token seed names ("Vitinho",
   *  "Casemiro") fall through to last-token lookup instead so we don't
   *  promiscuously grab any same-surnamed player. */
  function tokensMatch(seedTokens: string[], csvTokens: string[]): boolean {
    if (seedTokens.length < 2) return false
    for (const t of seedTokens) {
      if (t.length === 1) {
        // Initial — match any csv token that starts with this letter
        if (!csvTokens.some((c) => c[0] === t)) return false
      } else if (!csvTokens.includes(t)) return false
    }
    return true
  }

  // Tokenise keeping all tokens — DON'T strip jr/junior/sr/etc. Those
  // suffixes are part of the name in EA's database too ("Vinícius
  // Junior", "Neymar Jr"), and stripping them dropped 2-token seeds
  // to 1 token which the subset matcher then rejected as too generic.
  function tokensOf(s: string): string[] {
    return normalize(s).split(/\s+/).filter(Boolean)
  }

  let enriched = 0
  let unmatched = 0
  let matchedByExact = 0
  let matchedBySubset = 0
  let matchedByLastToken = 0
  const unmatchedSample: { name: string; nationality: string }[] = []

  for (const p of seed) {
    const nat = normalizeNation(p.nationality)
    const longKey = `${nat}|${normalize(p.name)}`
    const shortKey = `${nat}|${normalize(p.shortName)}`
    let match = byLong.get(longKey) ?? byShort.get(longKey) ?? byShort.get(shortKey)
    if (match) matchedByExact++

    if (!match) {
      // Token-subset against the nation pool (long + short forms).
      const seedTokensLong = tokensOf(p.name)
      const seedTokensShort = tokensOf(p.shortName)
      const pool = byNation.get(nat) ?? []
      const candidates: CsvPlayer[] = []
      for (const c of pool) {
        const longTok = tokensOf(c.longName)
        const shortTok = tokensOf(c.shortName)
        if (
          tokensMatch(seedTokensLong, longTok) || tokensMatch(seedTokensLong, shortTok) ||
          tokensMatch(seedTokensShort, longTok) || tokensMatch(seedTokensShort, shortTok)
        ) {
          candidates.push(c)
        }
      }
      if (candidates.length > 0) {
        // Multiple matches → pick highest overall (most likely the
        // iconic player; a 91-rated Mbappé wins over a 70-rated
        // namesake youth player).
        match = candidates.reduce((a, b) => (a.overall >= b.overall ? a : b))
        matchedBySubset++
      }
    }

    if (!match) {
      // Last-resort: bare last-token match. Pick highest overall on
      // multiple candidates rather than skipping.
      const lastKey = `${nat}|${lastToken(p.name)}`
      const candidates = byLast.get(lastKey) ?? []
      if (candidates.length > 0) {
        match = candidates.reduce((a, b) => (a.overall >= b.overall ? a : b))
        matchedByLastToken++
      }
    }

    if (!match) {
      unmatched++
      if (unmatchedSample.length < 40) unmatchedSample.push({ name: p.name, nationality: p.nationality })
      continue
    }
    p.rating = match.overall
    p.rank = ratingToRank(match.overall)
    p.stats = {
      pace: match.pace,
      shooting: match.shooting,
      passing: match.passing,
      dribbling: match.dribbling,
      defending: match.defending,
      physical: match.physic,
    }
    p.fullName = match.longName    // EA's canonical full name — disambiguates brothers / namesakes ("Jude Victor William Bellingham" vs "Jobe Felix Edward Bellingham")
    p.fc26Enriched = true
    enriched++
  }

  console.log(`\n=== ENRICHMENT SUMMARY ===`)
  console.log(`Seed players:        ${seed.length}`)
  console.log(`Enriched (total):    ${enriched}`)
  console.log(`  via exact match:   ${matchedByExact}`)
  console.log(`  via token-subset:  ${matchedBySubset}`)
  console.log(`  via last-token:    ${matchedByLastToken}`)
  console.log(`Unmatched:           ${unmatched}`)
  if (unmatchedSample.length > 0) {
    console.log(`\nFirst ${unmatchedSample.length} unmatched (likely missing from FC 26 dataset — newly-called-up players, transliteration mismatches, lower-tier nations):`)
    for (const u of unmatchedSample) console.log(`  ${u.nationality.padEnd(20)} ${u.name}`)
  }

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true })
  fs.writeFileSync(REPORT_PATH, JSON.stringify({ enriched, unmatched, unmatchedSample }, null, 2) + "\n")
  console.log(`Report: ${REPORT_PATH}`)

  if (dryRun) {
    console.log("\n--dry-run: not writing seed file")
    return
  }
  fs.writeFileSync(SEED_PATH, JSON.stringify(seed, null, 2) + "\n")
  console.log(`Wrote ${SEED_PATH}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
