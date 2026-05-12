#!/usr/bin/env tsx
// scripts/seed-from-api-football.ts
//
// Build src/data/wc26-provisional.json by matching API-Football's
// WC 2026 squad lists against the Kaggle FC26 datasets for clean
// names + ratings + stats. API-Football's nationality is always
// authoritative — Kaggle data fills in everything else.
//
// SOURCES (in matching priority):
//   1. data-raw/EAFC26-Men.csv      — local, ~16k players, primary
//   2. rovnez (downloaded + cached) — ~18k players, fills gaps
//      https://raw.githubusercontent.com/ismailoksuz/EAFC26-DataHub/main/data/players.csv
//      Cached at data-raw/rovnez-cache.csv. Re-downloaded weekly.
//
// MATCHING ORDER (per squad member):
//   1. Same nation, local CSV    (exact → last-token → fuzzy)
//   2. Same nation, rovnez CSV   (same fan-out)
//   3. ALLOWLIST cross-nation lookup — only fires for hand-curated
//      dual-nationality / naturalized players whose Kaggle row sits
//      under a different nation. See CROSS_NATION_ALLOWLIST below.
//
// On any match: write the seed record with Kaggle's canonical Name,
// OVR, 6-stat block, sub-position. Attach apiFootballId + jersey from
// API-Football. NATIONALITY stays from API-Football (the player's
// current senior team).
//
// PLAYERS WHO DON'T MATCH ARE DROPPED FROM THE SEED. The unmatched
// report lists them so they can be curated later (either added to
// the allowlist, or accepted as gaps until final WC squads land
// June 1 and EA refreshes its dataset).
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
const KAGGLE_LOCAL_PATH = path.resolve(process.cwd(), "data-raw/EAFC26-Men.csv")
const ROVNEZ_URL = "https://raw.githubusercontent.com/ismailoksuz/EAFC26-DataHub/main/data/players.csv"
const ROVNEZ_CACHE_PATH = path.resolve(process.cwd(), "data-raw/rovnez-cache.csv")
const ROVNEZ_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000  // 7 days
const REPORT_PATH = path.resolve(process.cwd(), "data-raw/seed-unmatched-report.json")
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
  /** When the match was found in a Kaggle row whose nation differed
   *  from API-Football's. Logged in the report for transparency. */
  crossNationMatch?: boolean
}

// ---- API-Football types ---------------------------------------------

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
  errors?: unknown[]
}

// ---- Kaggle CSV types ------------------------------------------------

interface KagglePlayer {
  /** Display name. Prefer the "Name" column when present; for rovnez
   *  this is short_name (e.g. "M. Salah"). */
  shortName: string
  /** Full canonical name. rovnez's `long_name` ("Mohamed Salah");
   *  local CSV uses `Name` (which is already the canonical form). */
  longName: string
  nationality: string
  ovr: number
  position: string
  altPositions: string[]
  stats: PlayerStats
}

interface KaggleSource {
  label: string
  byNation: Map<string, KagglePlayer[]>
  all: KagglePlayer[]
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
  if (code.startsWith("G")) return "GK"
  if (code.startsWith("D")) return "DEF"
  if (code.startsWith("F") || code.startsWith("ST")) return "FWD"
  return "MID"
}

function parseSubPosition(fifaCode: string): SubPosition | null {
  const code = fifaCode.trim().toUpperCase()
  if (["GK","LB","CB","RB","DM","CM","AM","LM","RM","LW","ST","RW"].includes(code)) {
    return code as SubPosition
  }
  const map: Record<string, SubPosition> = {
    LWB: "LB", RWB: "RB", CDM: "DM", CAM: "AM",
    LF: "LW", RF: "RW", CF: "ST",
  }
  return map[code] ?? null
}

function parseAltPositions(raw: string): string[] {
  if (!raw) return []
  return raw
    .replace(/[\[\]'"]/g, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
}

// ---- Encoding repair -------------------------------------------------

/**
 * Detect + repair the classic UTF-8-decoded-as-Latin-1 mojibake
 * pattern. e.g. "OulaÃ¯" → "Oulaï", "Café" → "Café" → already-fixed.
 *
 * Only fires when we see the unmistakable pattern (Ã followed by
 * another high-byte char). Safe no-op for everything else.
 */
function fixMojibake(s: string): string {
  if (!/[À-Ã][-¿]/.test(s)) return s
  try {
    const repaired = Buffer.from(s, "latin1").toString("utf8")
    // Sanity check — a successful re-decode shouldn't introduce U+FFFD
    // replacement chars. If it does the source wasn't actually mojibake.
    if (repaired.includes("�")) return s
    return repaired
  } catch {
    return s
  }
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

// ---- Name + nation normalization ------------------------------------

function normalize(s: string): string {
  return decodeHtmlEntities(fixMojibake(s))
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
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

// ---- Token matching --------------------------------------------------

function tokenLike(a: string, b: string): boolean {
  if (a === b) return true
  if (a.length === 1 && b[0] === a) return true
  if (b.length === 1 && a[0] === b) return true
  // Prefix-of-each-other only when the lengths are close (≤2 chars apart).
  // Without this gate, "rodri" prefix-matches "rodriguez" — a sparse
  // API-Football name ("Rodri") then fuzzy-matches Álex Baena's full
  // Kaggle row ("Álex Baena Rodríguez"), and mergeSources collapses
  // unrelated humans. Keep "cristiano"↔"cristian" (diff 1), reject
  // "rodri"↔"rodriguez" (diff 4) and "vini"↔"vinicius" (diff 4, exact
  // shortName match handles those legitimately elsewhere).
  if (a.length >= 3 && b.length >= 3 && Math.abs(a.length - b.length) <= 2) {
    if (a.startsWith(b) || b.startsWith(a)) return true
  }
  if ((a === "jr" && b.startsWith("ju")) || (b === "jr" && a.startsWith("ju"))) return true
  return false
}

/** Every seed token has a kaggle token it resembles. Requires at least
 *  one substantive (length > 1) match to avoid trivial initial-only
 *  collisions. */
function fuzzyMatch(seedTokens: string[], kaggleTokens: string[]): boolean {
  if (seedTokens.length === 0 || kaggleTokens.length === 0) return false
  let substantive = 0
  for (const st of seedTokens) {
    const km = kaggleTokens.find((k) => tokenLike(st, k))
    if (!km) return false
    if (st.length > 1 && km.length > 1) substantive++
  }
  return substantive >= 1
}

// Hand-curated allowlist of dual-nationality / naturalized WC players
// whose Kaggle row lives under a different nation than their current
// senior team. Keyed by API-Football player id. The Kaggle hint
// disambiguates when multiple players share the surname.
//
// Add an entry here only when you've VERIFIED the Kaggle row is the
// correct human (look it up by name + DOB + club). Without an entry,
// cross-nation Kaggle matches are rejected and the player is dropped
// from the seed entirely.
//
// Once final WC squads land (~June 1, 2026) and EA refreshes the FC26
// dataset, most of these should resolve same-nation and this list
// can be trimmed.
const CROSS_NATION_ALLOWLIST: Record<number, { kaggleName: string; kaggleNation: string }> = {
  744:    { kaggleName: "Brahim Díaz",         kaggleNation: "Spain" },   // MA — Real Madrid, Spain youth
  138935: { kaggleName: "Carney Chukwuemeka",  kaggleNation: "England" }, // AT — England youth, Austrian born
  327895: { kaggleName: "Paul Wanner",         kaggleNation: "Germany" }, // AT — Germany youth, Bayern Munich
}

// Common surnames where a cross-nation last-token-only match is too
// promiscuous to trust (multiple players per nation worldwide).
const COMMON_SURNAMES = new Set([
  "silva", "santos", "costa", "alves", "souza", "lima", "pereira",
  "oliveira", "rocha", "carvalho", "ribeiro", "mendes", "barbosa",
  "fernandes", "dias", "ferreira", "almeida", "neves", "rodrigues",
  "martins", "monteiro", "gomes", "lopes",
  "garcia", "rodriguez", "martinez", "lopez", "gonzalez", "perez",
  "sanchez", "ramirez", "torres", "flores", "rivera", "morales",
  "ortiz", "vargas", "diaz", "hernandez", "ruiz", "navarro",
  "romero", "alvarez", "gutierrez", "molina", "delgado", "soto",
  "ahmed", "hassan", "ibrahim", "ali", "khan",
  "kim", "lee", "park", "choi",
  "smith", "jones", "williams", "brown", "johnson", "wilson",
  "muller", "schmidt", "schneider", "fischer", "weber",
])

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

function parseCSV(text: string, label: string): KagglePlayer[] {
  const lines = text.split("\n")
  const header = parseCSVRow(lines[0])
  const idxOf = (...names: string[]) => {
    for (const n of names) {
      const i = header.indexOf(n)
      if (i >= 0) return i
    }
    return -1
  }
  const iShort = idxOf("short_name", "Name")
  const iLong = idxOf("long_name", "Name")
  const iNat = idxOf("nationality_name", "Nation", "Country")
  const iOvr = idxOf("overall", "OVR", "Overall")
  const iPac = idxOf("pace", "PAC", "Pace")
  const iSho = idxOf("shooting", "SHO", "Shooting")
  const iPas = idxOf("passing", "PAS", "Passing")
  const iDri = idxOf("dribbling", "DRI", "Dribbling")
  const iDef = idxOf("defending", "DEF", "Defending")
  const iPhy = idxOf("physic", "PHY", "Physical")
  const iPos = idxOf("Position", "player_positions", "club_position")
  const iAlt = idxOf("Alternative positions", "player_positions_alt")
  if ([iShort, iLong, iNat, iOvr].some((i) => i < 0)) {
    throw new Error(`${label}: CSV missing required columns. Got: ${header.slice(0, 30).join(",")}`)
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
      shortName: row[iShort] ?? "",
      longName: row[iLong] ?? row[iShort] ?? "",
      nationality: row[iNat] ?? "",
      ovr,
      position: iPos >= 0 ? (row[iPos] ?? "") : "",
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

async function loadRovnezCSV(): Promise<string> {
  // Use cached copy when fresh (<7 days). Saves a 30 MB download.
  if (fs.existsSync(ROVNEZ_CACHE_PATH)) {
    const age = Date.now() - fs.statSync(ROVNEZ_CACHE_PATH).mtimeMs
    if (age < ROVNEZ_CACHE_MAX_AGE_MS) {
      console.log(`Using cached rovnez CSV (${Math.floor(age / (24 * 60 * 60 * 1000))}d old)`)
      return fs.readFileSync(ROVNEZ_CACHE_PATH, "utf-8")
    }
  }
  console.log(`Downloading rovnez CSV from ${ROVNEZ_URL} (~30 MB)…`)
  const res = await fetch(ROVNEZ_URL)
  if (!res.ok) throw new Error(`rovnez fetch failed: ${res.status} ${res.statusText}`)
  const text = await res.text()
  fs.mkdirSync(path.dirname(ROVNEZ_CACHE_PATH), { recursive: true })
  fs.writeFileSync(ROVNEZ_CACHE_PATH, text)
  console.log(`Cached to ${ROVNEZ_CACHE_PATH}`)
  return text
}

function buildSource(label: string, players: KagglePlayer[], wcNations: Set<string>): KaggleSource {
  const byNation = new Map<string, KagglePlayer[]>()
  const all: KagglePlayer[] = []
  for (const kp of players) {
    const nn = normalizeNation(kp.nationality)
    // Include in `all` regardless of nation — cross-nation matching
    // needs the full pool. Only the per-nation bucket is filtered.
    all.push(kp)
    if (wcNations.has(nn)) {
      const list = byNation.get(nn) ?? []
      list.push(kp)
      byNation.set(nn, list)
    }
  }
  console.log(`  ${label}: ${players.length} parsed, ${all.length} retained, ${[...byNation.values()].reduce((s, l) => s + l.length, 0)} in WC nations`)
  return { label, byNation, all }
}

/**
 * Merge local + rovnez into a single source per nation, collapsing
 * same-human entries that ship under different long names. Without
 * this, the canonical "Mohamed Salah" Kaggle row appears as two
 * separate entries:
 *   local:  longName = "Mohamed Salah"
 *   rovnez: longName = "Mohamed Mohsen Hassan Salah"
 * The claim-set in matchInPool keys on (longName, nation), so it
 * treats these as different humans and lets BOTH back separate
 * seed records — duplicate Salah cards.
 *
 * Strategy: for each rovnez entry, check if any local entry in the
 * same nation is fuzzy-equivalent (same human under a different
 * canonical form). If yes, MERGE the data into the local entry —
 * prefer local's longName (the football-friendly canonical, "Mohamed
 * Salah") and prefer rovnez's short_name when distinct ("M. Salah").
 * Local has the user's intended display naming convention;
 * rovnez fills the short-form gap and rounds out missing players.
 */
function mergeSources(local: KaggleSource, rovnez: KaggleSource): KaggleSource {
  const byNation = new Map<string, KagglePlayer[]>()
  // Seed with all local entries (local wins on display naming).
  for (const [nat, list] of local.byNation) {
    byNation.set(nat, list.slice())
  }
  let mergedCount = 0
  let appendedCount = 0
  for (const [nat, rovnezList] of rovnez.byNation) {
    const localList = byNation.get(nat) ?? []
    for (const rp of rovnezList) {
      const rpTokens = tokensOf(rp.longName).concat(tokensOf(rp.shortName))
      const rpDistinctSubst = new Set(rpTokens.filter((t) => t.length > 1)).size
      const localTwinIdx = localList.findIndex((lp) => {
        // Exact normalized match on longName or shortName.
        if (normalize(lp.longName) === normalize(rp.longName)) return true
        if (lp.shortName && rp.shortName && normalize(lp.shortName) === normalize(rp.shortName)) return true
        // Fuzzy bidirectional, but only when BOTH sides carry >=2 distinct
        // substantive tokens. Without this, a single-token local row like
        // "Carvajal" or "Rodri" merges with any rovnez entry that happens
        // to include that token as a middle/last name (e.g. Dani Olmo's
        // full name "Daniel Olmo Carvajal", Álex Baena's "Álex Baena
        // Rodríguez") — different humans, fused short-names, busted seed.
        const lpTokens = tokensOf(lp.longName).concat(tokensOf(lp.shortName))
        const lpDistinctSubst = new Set(lpTokens.filter((t) => t.length > 1)).size
        if (lpDistinctSubst < 2 || rpDistinctSubst < 2) return false
        if (fuzzyMatch(lpTokens, rpTokens)) return true
        if (fuzzyMatch(rpTokens, lpTokens)) return true
        return false
      })
      if (localTwinIdx >= 0) {
        // Same human — enrich the local entry with rovnez's short_name
        // when local doesn't have a distinct one. Keep local's longName.
        const lp = localList[localTwinIdx]
        const localShortIsDistinct = lp.shortName && normalize(lp.shortName) !== normalize(lp.longName)
        const rovnezShortIsDistinct = rp.shortName && normalize(rp.shortName) !== normalize(rp.longName)
        if (!localShortIsDistinct && rovnezShortIsDistinct) {
          localList[localTwinIdx] = { ...lp, shortName: rp.shortName }
        }
        mergedCount++
      } else {
        // New human not in local. Add rovnez entry to the pool.
        localList.push(rp)
        appendedCount++
      }
    }
    byNation.set(nat, localList)
  }
  const totalInWC = [...byNation.values()].reduce((s, l) => s + l.length, 0)
  console.log(`  merged: ${totalInWC} entries in WC nations (${mergedCount} dups collapsed, ${appendedCount} new from rovnez)`)
  return { label: "merged", byNation, all: [...local.all, ...rovnez.all] }
}

// ---- Rank derivation -------------------------------------------------

function ratingToRank(r: number): PlayerRank {
  if (r >= 87) return "world-class"
  if (r >= 82) return "elite"
  if (r >= 75) return "first-team"
  return "squad-player"
}

// ---- Short-name derivation -------------------------------------------

const NAME_SUFFIXES = new Set(["jr", "jr.", "junior", "júnior", "sr", "sr.", "senior", "ii", "iii", "iv"])
const SURNAME_PARTICLES = new Set([
  "van", "von", "de", "der", "den", "do", "da", "dos", "des",
  "le", "la", "el", "al", "bin", "ibn", "ten", "ter", "di",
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

/** Pick the display short name from a Kaggle match. rovnez ships a
 *  distinct short_name; local CSV reuses the canonical Name for both. */
function pickShortName(kp: KagglePlayer): string {
  const s = (kp.shortName ?? "").trim()
  const lg = (kp.longName ?? "").trim()
  if (s && s !== lg) return s
  return deriveShortName(lg)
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

interface MatchResult {
  player: KagglePlayer
  sourceLabel: string
  crossNation: boolean
}

/** Stable identity key for a Kaggle row. Used to deduplicate across
 *  the two CSV sources (local + rovnez ship most of the same humans
 *  under different object identities) and to mark a row as CLAIMED
 *  once a squad entry has matched it. Without this, the canonical
 *  "Mohamed Mohsen Hassan Salah" row would back BOTH the "Mohamed
 *  Salah" squad entry AND the separate "Mohsen" entry — two cards,
 *  same human. */
function kaggleKey(kp: KagglePlayer): string {
  return `${normalize(kp.longName)}|${normalizeNation(kp.nationality)}`
}

/** In a pool of Kaggle players, find the best fit for a squad entry
 *  (exact → last-token → fuzzy). Skips any row whose key is already in
 *  the claimed set. Returns the highest-OVR same-position candidate
 *  when multiple match. */
function matchInPool(
  squadName: string,
  squadPosition: Position,
  pool: KagglePlayer[],
  claimed: Set<string>,
): KagglePlayer | null {
  const available = pool.filter((kp) => !claimed.has(kaggleKey(kp)))
  if (available.length === 0) return null
  const seedTokens = tokensOf(squadName)
  const seedLast = lastToken(squadName)
  if (seedTokens.length === 0) return null

  // Exact normalized match (on either short_name or long_name).
  for (const kp of available) {
    if (normalize(kp.longName) === normalize(squadName)) return kp
    if (normalize(kp.shortName) === normalize(squadName)) return kp
  }

  // Last-token match — Kaggle's name contains the squad's last token.
  // For common surnames we require multi-token consistency to avoid
  // the "smith" / "garcia" cross-collision problem.
  const lastTokenCandidates: KagglePlayer[] = []
  const seedIsCommonOnly = seedTokens.length === 1 && COMMON_SURNAMES.has(seedLast)
  for (const kp of available) {
    const kTokens = tokensOf(kp.longName).concat(tokensOf(kp.shortName))
    if (!kTokens.includes(seedLast)) continue
    if (seedIsCommonOnly) continue
    if (COMMON_SURNAMES.has(seedLast) && seedTokens.length >= 2) {
      const firstSeed = seedTokens[0]
      const hasFirstMatch = kTokens.some((k) => tokenLike(firstSeed, k))
      if (!hasFirstMatch) continue
    }
    lastTokenCandidates.push(kp)
  }
  if (lastTokenCandidates.length > 0) {
    const samePos = lastTokenCandidates.filter((kp) => parsePrimaryPosition(kp.position) === squadPosition)
    const set = samePos.length > 0 ? samePos : lastTokenCandidates
    return set.reduce((a, b) => (a.ovr >= b.ovr ? a : b))
  }

  // Fuzzy: every seed token resembles a kaggle token.
  const fuzzyCandidates: KagglePlayer[] = []
  for (const kp of available) {
    const kTokens = tokensOf(kp.longName).concat(tokensOf(kp.shortName))
    if (fuzzyMatch(seedTokens, kTokens)) fuzzyCandidates.push(kp)
  }
  if (fuzzyCandidates.length > 0) {
    const samePos = fuzzyCandidates.filter((kp) => parsePrimaryPosition(kp.position) === squadPosition)
    const set = samePos.length > 0 ? samePos : fuzzyCandidates
    return set.reduce((a, b) => (a.ovr >= b.ovr ? a : b))
  }

  return null
}

/** Match a squad member against same-nation Kaggle pools. Cross-nation
 *  is intentionally NOT automatic — too many false positives from
 *  shared surnames. Only the hand-curated CROSS_NATION_ALLOWLIST fires
 *  cross-nation lookups, and even then only for the exact Kaggle name
 *  it points to. */
function matchSquadEntry(
  squadName: string,
  squadPosition: Position,
  seedNation: string,
  apiFootballId: number,
  sources: KaggleSource[],
  claimed: Set<string>,
): MatchResult | null {
  const cleanName = decodeHtmlEntities(fixMojibake(squadName))
  // Same-nation passes (local → rovnez).
  for (const src of sources) {
    const pool = src.byNation.get(seedNation) ?? []
    const hit = matchInPool(cleanName, squadPosition, pool, claimed)
    if (hit) return { player: hit, sourceLabel: src.label, crossNation: false }
  }
  // Cross-nation: only if hand-curated allowlist names this player.
  const allowed = CROSS_NATION_ALLOWLIST[apiFootballId]
  if (allowed) {
    const allowedNationKey = normalizeNation(allowed.kaggleNation)
    for (const src of sources) {
      const pool = src.byNation.get(allowedNationKey) ?? []
      const hit = matchInPool(allowed.kaggleName, squadPosition, pool, claimed)
      if (hit) return { player: hit, sourceLabel: src.label, crossNation: true }
    }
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

  // Build WC nations set for filtering Kaggle pools.
  const wcNationSet = new Set<string>()
  for (const n of WC_2026_NATIONS) {
    if (n.apiFootballTeamId) wcNationSet.add(normalizeNation(n.name))
  }

  // Load both CSV sources — local first (fast, offline), rovnez second
  // (network, ~30 MB, cached).
  console.log(`Loading CSV sources…`)
  let localPlayers: KagglePlayer[] = []
  if (fs.existsSync(KAGGLE_LOCAL_PATH)) {
    localPlayers = parseCSV(fs.readFileSync(KAGGLE_LOCAL_PATH, "utf-8"), "local")
  } else {
    console.warn(`Local CSV missing: ${KAGGLE_LOCAL_PATH} — proceeding with rovnez only`)
  }
  const rovnezText = await loadRovnezCSV()
  const rovnezPlayers = parseCSV(rovnezText, "rovnez")
  const localSrc = buildSource("local", localPlayers, wcNationSet)
  const rovnezSrc = buildSource("rovnez", rovnezPlayers, wcNationSet)
  // Merge into a single per-nation pool, deduping cross-source twins
  // so each human has at most one Kaggle row backing them.
  const sources: KaggleSource[] = [mergeSources(localSrc, rovnezSrc)]
  console.log("")

  const seed: SeedPlayer[] = []
  const unmatched: { code: string; nation: string; apiName: string; apiFootballId: number; position: Position; jersey?: number }[] = []
  const crossMatches: { code: string; apiName: string; kaggleName: string; kaggleNation: string; source: string }[] = []
  const seen = new Set<number>()
  // Tracks which Kaggle rows have been claimed by a seed record so
  // each row backs AT MOST ONE card. Without this, the canonical
  // Mohamed Salah Kaggle row was matching both the "Mohamed Salah"
  // and "Mohsen" squad entries from API-Football (two slots, same
  // human) → duplicate cards.
  const claimedKaggle = new Set<string>()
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

    const seedNation = normalizeNation(nation.name)
    let matched = 0
    let crossed = 0
    for (const sp of squadList) {
      if (seen.has(sp.id)) continue
      seen.add(sp.id)
      const apiPos = mapApiPosition(sp.position)
      const cleanApiName = decodeHtmlEntities(fixMojibake(sp.name || ""))
      const m = matchSquadEntry(cleanApiName, apiPos, seedNation, sp.id, sources, claimedKaggle)
      if (m) {
        const kp = m.player
        claimedKaggle.add(kaggleKey(kp))
        const sub = parseSubPosition(kp.position)
        const altSubs = kp.altPositions.map(parseSubPosition).filter((s): s is SubPosition => s !== null)
        const allSubs = sub ? [sub, ...altSubs.filter((s) => s !== sub)] : altSubs
        seed.push({
          id: `af-${sp.id}`,
          name: kp.longName,
          shortName: pickShortName(kp),
          // Nationality stays from API-Football — even on cross-nation
          // match, the player's CURRENT senior team is what counts.
          nationality: nation.name,
          nationalityCode: nation.code,
          position: parsePrimaryPosition(kp.position) || apiPos,
          ...(sub ? { subPosition: sub } : {}),
          ...(allSubs.length > 0 ? { subPositions: allSubs } : {}),
          rank: ratingToRank(kp.ovr),
          rating: kp.ovr,
          stats: kp.stats,
          apiFootballId: sp.id,
          ...(sp.number != null ? { jerseyNumber: sp.number } : {}),
          fc26Enriched: true,
          ...(m.crossNation ? { crossNationMatch: true } : {}),
        })
        matched++
        if (m.crossNation) {
          crossed++
          crossMatches.push({
            code: nation.code,
            apiName: cleanApiName,
            kaggleName: kp.longName,
            kaggleNation: kp.nationality,
            source: m.sourceLabel,
          })
        }
      } else {
        // DROP — no seed record. Reported below so the player can be
        // curated later (added to CROSS_NATION_ALLOWLIST if they have a
        // legit dual-nationality Kaggle row, or accepted as a gap).
        unmatched.push({
          code: nation.code,
          nation: nation.name,
          apiName: cleanApiName,
          apiFootballId: sp.id,
          position: apiPos,
          ...(sp.number != null ? { jersey: sp.number } : {}),
        })
      }
    }
    teamsProcessed++
    const crossTag = crossed > 0 ? ` (${crossed} cross-nation)` : ""
    console.log(`${matched}/${squadList.length} matched${crossTag}`)
    await new Promise((r) => setTimeout(r, RATE_LIMIT_MS))
  }

  console.log(`\n=== SUMMARY ===`)
  console.log(`Teams processed: ${teamsProcessed} / 48`)
  console.log(`Teams failed:    ${teamsFailed}`)
  console.log(`Squad entries seen:    ${seed.length + unmatched.length}`)
  console.log(`  Written to seed:     ${seed.length}`)
  console.log(`    same-nation match: ${seed.length - crossMatches.length}`)
  console.log(`    allowlist match:   ${crossMatches.length}`)
  console.log(`  DROPPED (no match):  ${unmatched.length}`)

  if (crossMatches.length > 0) {
    console.log(`\n=== ALLOWLIST MATCHES (Kaggle nation differs, hand-curated) ===`)
    for (const c of crossMatches) {
      console.log(`  [${c.code}] ${c.apiName} → Kaggle "${c.kaggleName}" (${c.kaggleNation}) via ${c.source}`)
    }
  }

  if (unmatched.length > 0) {
    const byNat = new Map<string, typeof unmatched>()
    for (const u of unmatched) {
      const list = byNat.get(u.code) ?? []
      list.push(u)
      byNat.set(u.code, list)
    }
    console.log(`\n=== DROPPED (no Kaggle match, NOT in seed) ===`)
    console.log(`Add to CROSS_NATION_ALLOWLIST in this script if the player has a verified`)
    console.log(`Kaggle row under a different nation; otherwise accept as a gap until`)
    console.log(`final WC squads + EA refresh land.`)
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
    crossNationMatches: crossMatches.length,
    unmatched: unmatched.length,
    crossNationDetail: crossMatches,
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
