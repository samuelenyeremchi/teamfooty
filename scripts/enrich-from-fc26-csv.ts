#!/usr/bin/env tsx
// scripts/enrich-from-fc26-csv.ts
//
// Match `wc26-provisional.json` against the Kaggle FC26 datasets and
// OVERWRITE the display name, short name, rating, rank, and 6-stat
// block from EA's canonical values. The seed step writes placeholder
// names (API-Football firstname + lastname) — this step replaces them
// with Kaggle's `Name` / `short_name`.
//
// CSV sources (matched in order, first one wins):
//   1. rovnez (default URL)             — primary, has short_name + long_name
//        https://raw.githubusercontent.com/ismailoksuz/EAFC26-DataHub/main/data/players.csv
//   2. local EAFC26-Men.csv             — fallback for misses
//        ./data-raw/EAFC26-Men.csv (single Name column)
//
// MATCHING POLICY:
//   * Match key is `apiFullName` (firstname + " " + lastname from
//     API-Football's /players endpoint). Falls back to `p.name` for
//     legacy seed records that don't carry apiFullName.
//   * Cross-nation matches are REJECTED. API-Football nationality is
//     authoritative — a Kaggle row with a different nationality doesn't
//     match even if the name is identical.
//   * Unmatched players keep the seed placeholder name and surface in
//     data-raw/fc26-enrich-report.json for hand-curation.
//
// Run:
//   npm run enrich:fc26
//   npm run enrich:fc26 -- --dry-run
//   npm run enrich:fc26 -- --extra-csv data-raw/EAFC26-Men.csv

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
  // New from seed-from-api-football.ts (/players endpoint). Optional
  // for backwards-compat with legacy seed records that pre-date the
  // /players migration.
  apiFirstname?: string
  apiLastname?: string
  apiFullName?: string
  jerseyNumber?: number
  imageUrl?: string
  dateOfBirth?: string
  heightCm?: number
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
    // Strip non-ASCII characters. Critical for Arabic/Hebrew/Hangul
    // suffixes that EA's CSV concatenates to player names with NO
    // SPACE between the Latin and non-Latin form: rovnez ships
    // Hannibal Mejbri as `Hannibal Mejbriحنبعل المجبري` — without
    // this strip the token "mejbriحنبعل" wouldn't match seed's
    // "mejbri", losing every Arabic-suffixed player (Mejbri, Ziyech,
    // Çalhanoğlu's Turkish chars, etc.). NFD has already separated
    // diacritics from Latin letters before this strip.
    .replace(/[^\x20-\x7e\s]/g, "")
    .replace(/[.\-']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

function lastToken(s: string): string {
  const parts = normalize(s).split(/\s+/).filter(Boolean)
  return parts[parts.length - 1] ?? ""
}

// Suffixes that are always rank markers ("Jr", "Júnior") and
// surname particles that should stay attached ("van Dijk", "De
// Bruyne"). Used by the placeholder short-name derivation.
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
  "silva", "santos", "costa", "fernandes", "rodrigues", "martins",
  "garcia", "rodriguez", "martinez", "lopez", "gonzalez", "hernandez",
  "diaz", "perez", "sanchez", "ramirez", "torres", "alvarez", "ruiz",
  "ahmed", "hassan", "ibrahim", "ali",
  "kim", "lee", "park", "yamamoto", "tanaka",
  "smith", "jones", "williams", "muller",
])

/** Derive a placeholder short name from a full name. Used when the
 *  matched CSV row doesn't carry a distinct `short_name` (local
 *  EAFC26-Men.csv only has a single `Name` column). For rovnez
 *  matches we use the CSV's own `short_name` directly. */
function deriveShortName(fullName: string): string {
  const trimmed = fullName.trim()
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

/** Pick a display short name from a Kaggle match. rovnez ships a
 *  distinct `short_name` column ("M. Salah") which we prefer when
 *  it differs from longName. Local CSV falls back to deriving from
 *  the full name. */
function pickShortName(match: { shortName: string; longName: string }): string {
  const s = (match.shortName ?? "").trim()
  const lg = (match.longName ?? "").trim()
  if (s && s !== lg) return s
  return deriveShortName(lg)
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
  // flynn28's dataset labels Netherlands as "Holland". Without this
  // alias every Dutch player falls into the unmatched bucket.
  "holland": "netherlands",
  "nederland": "netherlands",
  "nederlands": "netherlands",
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
  // --csv <path>  : use local CSV INSTEAD of the default GitHub URL
  // --extra-csv <path>  : ADDITIVELY merge a local CSV alongside the
  //                       default URL (use both rovnez + flynn28 as
  //                       fallback sources). Repeatable.
  const csvArgIdx = process.argv.indexOf("--csv")
  const localCsvPath = csvArgIdx > 0 ? process.argv[csvArgIdx + 1] : null
  const extraCsvPaths: string[] = []
  for (let i = 0; i < process.argv.length; i++) {
    if (process.argv[i] === "--extra-csv" && process.argv[i + 1]) {
      extraCsvPaths.push(process.argv[i + 1])
    }
  }

  if (!fs.existsSync(SEED_PATH)) {
    console.error(`seed missing: ${SEED_PATH} — run \`npm run seed:api-football\` first.`)
    process.exit(1)
  }
  const seed = JSON.parse(fs.readFileSync(SEED_PATH, "utf-8")) as Player[]
  if (!Array.isArray(seed) || seed.length === 0) {
    console.error("seed is empty — run `npm run seed:api-football` first.")
    process.exit(1)
  }

  // Sequential matching: rovnez (default) first, then each --extra-csv
  // fills the remaining gaps. Each pass only sees players who didn't
  // match earlier passes, so rovnez's higher-quality long_name data
  // wins for any player it has and flynn28 only fills the leftovers.
  type PhaseCounts = { exact: number; subset: number; lastToken: number; globalFallback: number }
  const phaseResults: { label: string; counts: PhaseCounts; matched: number }[] = []
  let unmatchedSeed = seed.slice()

  /** Run one match phase against a single CSV source. Mutates matched
   *  players in-place (overwrites rating/stats/rank/fullName). Returns
   *  the players that didn't match. */
  function runPhase(label: string, csvPlayers: CsvPlayer[], pool: Player[]): Player[] {
    // Build lookups. keepIfHigher resolves collisions (Bellingham
    // brothers, etc.) to the higher-rated version of the same key.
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
      const npool = byNation.get(nat) ?? []
      npool.push(p)
      byNation.set(nat, npool)
    }

    const counts: PhaseCounts = { exact: 0, subset: 0, lastToken: 0, globalFallback: 0 }
    const remaining: Player[] = []

    for (const p of pool) {
      const nat = normalizeNation(p.nationality)
      // Matching name: apiFullName (firstname + lastname from
      // API-Football's /players endpoint) is the highest-quality
      // signal because EA's canonical "Name" column is also full
      // given + family. Falls back to p.name for legacy seed rows.
      const seedLong = p.apiFullName ?? p.name
      const seedShort = p.shortName
      const longKey = `${nat}|${normalize(seedLong)}`
      const shortKey = `${nat}|${normalize(seedShort)}`
      let match = byLong.get(longKey) ?? byShort.get(longKey) ?? byShort.get(shortKey)
      let matchStage: "exact" | "subset" | "lastToken" | "globalFallback" | null = match ? "exact" : null

      const seedTokensLong = tokensOf(seedLong)
      const seedTokensShort = tokensOf(seedShort)

      if (!match) {
        const npool = byNation.get(nat) ?? []
        const candidates: CsvPlayer[] = []
        for (const c of npool) {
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
          match = candidates.reduce((a, b) => (a.overall >= b.overall ? a : b))
          matchStage = "subset"
        }
      }

      // Fuzzy-subset within the seed's nation, before lastToken fallback.
      // Handles "Brahim Díaz" (2 tokens) → CSV "Brahim" (1 token) and
      // "Vinícius Júnior" (2 tokens) → CSV "Vini Jr." (different abbrev).
      if (!match) {
        const npool = byNation.get(nat) ?? []
        const candidates: CsvPlayer[] = []
        for (const c of npool) {
          const longTok = tokensOf(c.longName)
          const shortTok = tokensOf(c.shortName)
          if (
            fuzzySubsetMatch(seedTokensLong, longTok) || fuzzySubsetMatch(seedTokensLong, shortTok) ||
            fuzzySubsetMatch(seedTokensShort, longTok) || fuzzySubsetMatch(seedTokensShort, shortTok)
          ) {
            candidates.push(c)
          }
        }
        if (candidates.length > 0) {
          match = candidates.reduce((a, b) => (a.overall >= b.overall ? a : b))
          matchStage = "subset"   // bucket with subset for the count breakdown
        }
      }

      if (!match) {
        const lastKey = `${nat}|${lastToken(seedLong)}`
        const candidates = byLast.get(lastKey) ?? []
        if (candidates.length > 0) {
          match = candidates.reduce((a, b) => (a.overall >= b.overall ? a : b))
          matchStage = "lastToken"
        }
      }

      // Cross-nation fallback REMOVED — API-Football nationality is
      // authoritative per the locked data-pipeline decision. A Kaggle
      // row from a different nation doesn't match even with identical
      // names; the player goes to the unmatched-report for review.

      if (!match || !matchStage) {
        remaining.push(p)
        continue
      }

      counts[matchStage]++
      // OVERWRITE display name + short name from Kaggle's canonical
      // values. rovnez ships a distinct short_name; local CSV falls
      // back to derived F. Lastname.
      p.name = match.longName
      p.shortName = pickShortName(match)
      p.rating = match.overall
      p.rank = ratingToRank(match.overall)
      p.stats = {
        pace: match.pace, shooting: match.shooting, passing: match.passing,
        dribbling: match.dribbling, defending: match.defending, physical: match.physic,
      }
      p.fullName = match.longName
      p.fc26Enriched = true
      p.fc26Source = label
    }

    phaseResults.push({ label, counts, matched: pool.length - remaining.length })
    return remaining
  }

  /** Token-subset match: every seed token appears in csv tokens with
   *  single-letter initial expansion. Requires seed to have ≥2 tokens
   *  to avoid promiscuous single-name matches. */
  function tokensMatch(seedTokens: string[], csvTokens: string[]): boolean {
    if (seedTokens.length < 2) return false
    for (const t of seedTokens) {
      if (t.length === 1) {
        if (!csvTokens.some((c) => c[0] === t)) return false
      } else if (!csvTokens.includes(t)) return false
    }
    return true
  }

  /** True if two tokens plausibly represent the same name fragment.
   *  Exact match wins, then initial-expansion (single letter → token
   *  starting with that letter), then prefix-of-each-other for tokens
   *  ≥3 chars ("vinicius" / "vini", "junior" / "jr"). Substring (not
   *  prefix) is deliberately NOT allowed — would match "brahim" to
   *  "ibrahim" wrongly. */
  function tokenLike(a: string, b: string): boolean {
    if (a === b) return true
    if (a.length === 1 && b[0] === a) return true
    if (b.length === 1 && a[0] === b) return true
    if (a.length >= 3 && b.length >= 3) {
      if (a.startsWith(b) || b.startsWith(a)) return true
    }
    // Junior/Jr equivalence — common abbreviation cases that don't
    // satisfy prefix because "junior" doesn't start with "jr".
    if ((a === "jr" && b.startsWith("ju")) || (b === "jr" && a.startsWith("ju"))) return true
    return false
  }

  /** Fuzzy-subset match: every CSV token has SOME seed token it
   *  resembles via tokenLike. Used as the FINAL fallback. Catches:
   *    - Brahim Díaz seed vs "Brahim" CSV (CSV has fewer tokens than seed)
   *    - Vinícius Júnior seed vs "Vini Jr." CSV (different abbreviation styles)
   *  Requires at least one substantive (non-initial) match to avoid
   *  trivial initial-only collisions. */
  function fuzzySubsetMatch(seedTokens: string[], csvTokens: string[]): boolean {
    if (csvTokens.length === 0) return false
    let substantiveMatches = 0
    for (const cTok of csvTokens) {
      const seedMatch = seedTokens.find((s) => tokenLike(s, cTok))
      if (!seedMatch) return false
      if (cTok.length > 1 && seedMatch.length > 1) substantiveMatches++
    }
    return substantiveMatches >= 1
  }

  function tokensOf(s: string): string[] {
    return normalize(s).split(/\s+/).filter(Boolean)
  }

  // Phase 1: rovnez (default GitHub URL or --csv override)
  const rovnezPlayers = await downloadAndParseCSV(localCsvPath)
  unmatchedSeed = runPhase(localCsvPath ?? "rovnez (default)", rovnezPlayers, unmatchedSeed)

  // Phase 2..N: each --extra-csv, in order, against ONLY the players
  // that didn't match in earlier phases
  for (const extraPath of extraCsvPaths) {
    const extraPlayers = await downloadAndParseCSV(extraPath)
    unmatchedSeed = runPhase(extraPath, extraPlayers, unmatchedSeed)
  }

  const enriched = seed.length - unmatchedSeed.length
  const unmatched = unmatchedSeed.length
  // Rich per-player unmatched detail — enough for you to triage
  // each row by hand: was the player just missing from Kaggle, was
  // there a name-form mismatch, or was the cross-nation reject right?
  const unmatchedSample = unmatchedSeed.map((p) => ({
    apiFootballId: p.apiFootballId ?? null,
    apiFirstname: p.apiFirstname ?? null,
    apiLastname: p.apiLastname ?? null,
    apiFullName: p.apiFullName ?? null,
    // Seed-side placeholder display name (what would render if we shipped
    // unmatched). Useful when apiFullName is missing on legacy rows.
    seedName: p.name,
    seedShortName: p.shortName,
    nationality: p.nationality,
    nationalityCode: p.nationalityCode,
    position: p.position,
    jerseyNumber: p.jerseyNumber ?? null,
    dateOfBirth: p.dateOfBirth ?? null,
    photo: p.imageUrl ?? null,
  }))
  // Backwards-compat aggregate counts for the summary block
  const matchedByExact = phaseResults.reduce((a, r) => a + r.counts.exact, 0)
  const matchedBySubset = phaseResults.reduce((a, r) => a + r.counts.subset, 0)
  const matchedByLastToken = phaseResults.reduce((a, r) => a + r.counts.lastToken, 0)

  console.log(`\n=== ENRICHMENT SUMMARY ===`)
  console.log(`Seed players:        ${seed.length}`)
  console.log(`Enriched (total):    ${enriched}`)
  console.log(`  via exact match:   ${matchedByExact}`)
  console.log(`  via token-subset:  ${matchedBySubset}`)
  console.log(`  via last-token:    ${matchedByLastToken}`)
  console.log(`Unmatched:           ${unmatched}`)
  console.log(`\n=== PER-DATASET BREAKDOWN ===`)
  for (const r of phaseResults) {
    console.log(`  ${r.label}: ${r.matched} matched (exact ${r.counts.exact} / subset ${r.counts.subset} / last-token ${r.counts.lastToken} / cross-nation ${r.counts.globalFallback})`)
  }
  if (unmatchedSample.length > 0) {
    // Group by nationality so the output reads as a per-nation gap
    // report instead of a flat dump. Show apiFullName (the matching
    // signal) alongside the seed display name + position so you can
    // tell at a glance whether the gap is a real missing player or
    // a name-form mismatch worth fixing in the matcher.
    type UnmatchedRow = (typeof unmatchedSample)[number]
    const byNat = new Map<string, UnmatchedRow[]>()
    for (const u of unmatchedSample) {
      const list = byNat.get(u.nationality) ?? []
      list.push(u)
      byNat.set(u.nationality, list)
    }
    console.log(`\nAll ${unmatchedSample.length} unmatched, grouped by nation:`)
    const nations = Array.from(byNat.keys()).sort()
    for (const nat of nations) {
      const rows = byNat.get(nat)!
      console.log(`\n  ${nat} (${rows.length}):`)
      for (const r of rows) {
        const apiName = r.apiFullName || `${r.apiFirstname ?? ""} ${r.apiLastname ?? ""}`.trim() || "(no apiFullName)"
        const jersey = r.jerseyNumber != null ? ` #${r.jerseyNumber}` : ""
        console.log(`    [${r.position}${jersey}] ${apiName}  (seed: ${r.seedName})`)
      }
    }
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

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
