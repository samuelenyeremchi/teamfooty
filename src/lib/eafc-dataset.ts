// Loading EA Sports FC ratings.
//
// Two shapes come in, one shape goes out. The card economy needs one
// number per player — the overall rating — and everything else here is
// there to make the match against API-Football's squad lists reliable.
//
// ── The two sources ──
//
//   CSV   The ratings export, one row per player. This is the format
//         `data-raw/EAFC26-Men.csv` already uses and the one to trust:
//         its columns are known, it needs no network, and it can be
//         re-dropped by hand when EA ships a title update.
//
//   JSON  Whatever `scripts/fetch-eafc-ratings.ts` pulled from EA's
//         ratings API. Convenient, but the API is undocumented and its
//         field names have moved between titles, so the parser probes
//         several paths per field and reports what it couldn't read
//         rather than defaulting.
//
// ── Positions ──
//
// EA uses granular positions (RM, CDM, LWB). TeamFooty has four
// buckets. The mapping is here rather than in the ingest because it is
// the kind of table that gets quietly duplicated and then diverges.

import type { Position, SubPosition } from "@/types"

/** The six-stat block EA shows on a card face. */
export interface EaStats {
  pace: number
  shooting: number
  passing: number
  dribbling: number
  defending: number
  physical: number
}

export interface EaPlayer {
  /** EA's player id where the source carries one, otherwise a
   *  normalized-name key. Used only for deduplication. */
  eaId: string
  name: string
  /** Overall rating, 1-99. */
  ovr: number
  position: Position
  /** EA's raw position string, kept for reporting. */
  rawPosition: string
  /** The specific role, where EA's code maps to one. */
  subPosition: SubPosition | null
  nation: string
  club: string
  league: string
  /**
   * The six-stat block, or null when the source doesn't carry one.
   *
   * Goalkeepers are the reason this is worth a note. EA files their
   * six numbers under GK Diving / Handling / Kicking / Positioning /
   * Reflexes and leaves PAC…PHY blank, so a naive read gives every
   * keeper a row of zeros. `parseEaCsv` maps the keeper columns onto
   * the same six slots — diving→pace, handling→shooting and so on —
   * which is exactly what EA's own card does.
   */
  stats: EaStats | null
}

/** EA's position codes → TeamFooty's four buckets. */
const POSITION_MAP: Record<string, Position> = {
  GK: "GK",
  CB: "DEF", RB: "DEF", LB: "DEF", RWB: "DEF", LWB: "DEF",
  CDM: "MID", CM: "MID", CAM: "MID", RM: "MID", LM: "MID",
  RW: "FWD", LW: "FWD", CF: "FWD", ST: "FWD", RF: "FWD", LF: "FWD",
  // Identity entries, so a file this pipeline wrote itself round-trips.
  // fetch-eafc-ratings saves already-bucketed positions; without these
  // every one of them would fall through to the MID default.
  DEF: "DEF", MID: "MID", FWD: "FWD",
}

/**
 * EA's position codes → TeamFooty's specific roles.
 *
 * Separate from POSITION_MAP because the two answer different
 * questions: which of four slots a player fills, and which dot on the
 * pitch diagram lights up. Without this every midfielder defaults to
 * CM, so Salah — an RM in EA's data — renders as a central midfielder.
 *
 * CF has no TeamFooty equivalent and maps to ST, which is what it is
 * in a four-bucket world.
 */
const SUB_POSITION_MAP: Record<string, SubPosition> = {
  GK: "GK",
  CB: "CB", RB: "RB", LB: "LB", RWB: "RB", LWB: "LB",
  CDM: "DM", CM: "CM", CAM: "AM", RM: "RM", LM: "LM",
  RW: "RW", LW: "LW", CF: "ST", ST: "ST", RF: "RW", LF: "LW",
}

/** EA's granular code → the specific role, or null when unmapped. */
export function toSubPosition(raw: string): SubPosition | null {
  return SUB_POSITION_MAP[(raw ?? "").trim().toUpperCase()] ?? null
}

/**
 * An unmapped position is a MID.
 *
 * Not because midfield is likely, but because it is the least
 * damaging place to be wrong: a mis-bucketed goalkeeper breaks a
 * formation slot outright, and a mis-bucketed striker distorts the
 * position quotas the pack generator fills. Every fallback is counted
 * and reported — a run with more than a handful means EA has changed
 * its codes.
 */
export function toPosition(raw: string): Position {
  const key = (raw ?? "").trim().toUpperCase()
  return POSITION_MAP[key] ?? "MID"
}

export function isMappedPosition(raw: string): boolean {
  return (raw ?? "").trim().toUpperCase() in POSITION_MAP
}

// ── CSV ──

/**
 * Split one CSV line, honouring double-quoted fields.
 *
 * Written out rather than pulled in, because the ratings export has
 * quoted fields containing commas AND embedded escaped quotes — the
 * height column is literally `"175cm / 5'9"""`. A naive split on comma
 * shifts every column after it, which shows up as ratings mapped to
 * the wrong players rather than as an error.
 */
export function parseCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ""
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"'
          i++
        } else inQuotes = false
      } else cur += ch
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ",") {
      out.push(cur)
      cur = ""
    } else cur += ch
  }
  out.push(cur)
  return out
}

export interface ParseReport {
  parsed: number
  /** Rows dropped for having no usable name or rating. */
  skipped: number
  /** Positions that didn't map, with counts. */
  unmappedPositions: Record<string, number>
  /** Column headers the parser looked for and didn't find. */
  missingColumns: string[]
}

/** Header names each field may appear under, in preference order.
 *  EA's exports have renamed columns between titles; Kaggle mirrors
 *  rename them again. */
const STAT_ALIASES: Record<keyof EaStats, string[]> = {
  pace: ["pac", "pace"],
  shooting: ["sho", "shooting"],
  passing: ["pas", "passing"],
  dribbling: ["dri", "dribbling"],
  defending: ["def", "defending"],
  physical: ["phy", "physical", "physicality"],
}

/** EA's keeper columns, in the order they map onto the outfield six. */
const GK_STAT_COLUMNS = [
  "gk diving",
  "gk handling",
  "gk kicking",
  "gk positioning",
  "gk reflexes",
] as const

const CSV_ALIASES: Record<
  Exclude<keyof EaPlayer, "stats" | "subPosition"> | "shortName",
  string[]
> = {
  eaId: ["id", "player_id", "playerid"],
  name: ["name", "long_name", "full_name", "player_name"],
  shortName: ["short_name", "common_name", "known_as"],
  ovr: ["ovr", "overall", "overall_rating", "rating"],
  position: ["position", "best_position", "player_positions", "main_position"],
  rawPosition: [],
  nation: ["nation", "nationality", "nationality_name", "country"],
  club: ["team", "club", "club_name", "team_name"],
  league: ["league", "league_name", "competition"],
}

function headerIndex(headers: string[], aliases: string[]): number {
  const lowered = headers.map((h) => h.trim().toLowerCase())
  for (const alias of aliases) {
    const i = lowered.indexOf(alias)
    if (i > -1) return i
  }
  return -1
}

export function parseEaCsv(text: string): { players: EaPlayer[]; report: ParseReport } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0)
  const report: ParseReport = { parsed: 0, skipped: 0, unmappedPositions: {}, missingColumns: [] }
  if (lines.length < 2) return { players: [], report }

  const headers = parseCsvLine(lines[0])
  const idx = {
    eaId: headerIndex(headers, CSV_ALIASES.eaId),
    name: headerIndex(headers, CSV_ALIASES.name),
    shortName: headerIndex(headers, CSV_ALIASES.shortName),
    ovr: headerIndex(headers, CSV_ALIASES.ovr),
    position: headerIndex(headers, CSV_ALIASES.position),
    nation: headerIndex(headers, CSV_ALIASES.nation),
    club: headerIndex(headers, CSV_ALIASES.club),
    league: headerIndex(headers, CSV_ALIASES.league),
  }
  const statIdx = Object.fromEntries(
    (Object.keys(STAT_ALIASES) as Array<keyof EaStats>).map((k) => [
      k,
      headerIndex(headers, STAT_ALIASES[k]),
    ]),
  ) as Record<keyof EaStats, number>
  const gkIdx = GK_STAT_COLUMNS.map((c) => headerIndex(headers, [c]))

  // Name and rating are the two the whole thing is for. Club is what
  // makes a name match safe. Missing any of those is fatal, not a
  // degraded run.
  for (const required of ["name", "ovr", "club"] as const) {
    if (idx[required] === -1) report.missingColumns.push(CSV_ALIASES[required][0])
  }
  if (report.missingColumns.length > 0) return { players: [], report }

  const players: EaPlayer[] = []
  const seen = new Set<string>()

  for (const line of lines.slice(1)) {
    const cells = parseCsvLine(line)
    const name = (cells[idx.name] ?? "").trim()
    const ovr = Number(cells[idx.ovr])
    if (!name || !Number.isFinite(ovr) || ovr <= 0) {
      report.skipped += 1
      continue
    }

    const rawPosition = (idx.position > -1 ? cells[idx.position] : "").trim()
    // "player_positions" style columns hold a comma-free list like
    // "ST LW". First one is the primary.
    const primaryPosition = rawPosition.split(/[\s,/|]+/)[0] ?? ""
    if (primaryPosition && !isMappedPosition(primaryPosition)) {
      report.unmappedPositions[primaryPosition] =
        (report.unmappedPositions[primaryPosition] ?? 0) + 1
    }

    const eaId = (idx.eaId > -1 ? cells[idx.eaId] : "").trim() || `name:${name.toLowerCase()}`
    // EA's export lists women's and men's players in the same file for
    // some mirrors, and re-lists a transferred player under both clubs.
    // First row wins — the file is sorted by rating.
    if (seen.has(eaId)) continue
    seen.add(eaId)

    players.push({
      eaId,
      name,
      ovr,
      position: toPosition(primaryPosition),
      rawPosition: primaryPosition,
      subPosition: toSubPosition(primaryPosition),
      stats: readStats(cells, statIdx, gkIdx, toPosition(primaryPosition), ovr),
      nation: (idx.nation > -1 ? cells[idx.nation] : "").trim(),
      club: (cells[idx.club] ?? "").trim(),
      league: (idx.league > -1 ? cells[idx.league] : "").trim(),
    })
    report.parsed += 1
  }

  return { players, report }
}

/**
 * The six stats for one row.
 *
 * Keepers read from the GK columns, mapped onto the same six slots.
 * When neither block is present — some mirrors ship ratings only — the
 * overall stands in for all six rather than zero. A row of zeros
 * renders as a card with nothing on it; the overall at least reads as
 * the player it belongs to.
 */
function readStats(
  cells: string[],
  statIdx: Record<keyof EaStats, number>,
  gkIdx: number[],
  position: Position,
  ovr: number,
): EaStats | null {
  const num = (i: number): number => {
    if (i < 0) return NaN
    const n = Number(cells[i])
    return Number.isFinite(n) && n > 0 ? n : NaN
  }

  if (position === "GK") {
    const [diving, handling, kicking, positioning, reflexes] = gkIdx.map(num)
    if (Number.isFinite(diving)) {
      return {
        pace: diving,
        shooting: handling,
        passing: kicking,
        dribbling: reflexes,
        defending: positioning,
        physical: handling,
      }
    }
  }

  const out: Partial<EaStats> = {}
  let found = 0
  for (const key of Object.keys(statIdx) as Array<keyof EaStats>) {
    const v = num(statIdx[key])
    if (Number.isFinite(v)) {
      out[key] = v
      found += 1
    }
  }
  if (found === 6) return out as EaStats

  if (ovr > 0) {
    return { pace: ovr, shooting: ovr, passing: ovr, dribbling: ovr, defending: ovr, physical: ovr }
  }
  return null
}

// ── JSON (EA ratings API) ──

/**
 * Read a nested field that EA sometimes wraps in `{ label }` and
 * sometimes ships flat.
 *
 * The API is undocumented. Rather than pick one shape and produce
 * silently empty clubs when it changes, every accessor tries the
 * plausible paths and the caller reports what came back empty.
 */
function pick(obj: unknown, paths: string[][]): string {
  for (const path of paths) {
    let cur: unknown = obj
    for (const seg of path) {
      if (cur === null || typeof cur !== "object") {
        cur = undefined
        break
      }
      cur = (cur as Record<string, unknown>)[seg]
    }
    if (typeof cur === "string" && cur.trim()) return cur.trim()
    if (typeof cur === "number") return String(cur)
  }
  return ""
}

function pickNumber(obj: unknown, paths: string[][]): number {
  const raw = pick(obj, paths)
  const n = Number(raw)
  return Number.isFinite(n) ? n : NaN
}

/** One entry from EA's ratings API, reduced. */
export function parseEaJson(raw: unknown): { players: EaPlayer[]; report: ParseReport } {
  const report: ParseReport = { parsed: 0, skipped: 0, unmappedPositions: {}, missingColumns: [] }

  const items: unknown[] = Array.isArray(raw)
    ? raw
    : ((raw as { items?: unknown[] })?.items ?? [])

  const players: EaPlayer[] = []
  const seen = new Set<string>()

  for (const item of items) {
    const first = pick(item, [["firstName", "label"], ["firstName"]])
    const last = pick(item, [["lastName", "label"], ["lastName"]])
    const common = pick(item, [["commonName", "label"], ["commonName"], ["name"]])
    const name = common || [first, last].filter(Boolean).join(" ")

    const ovr = pickNumber(item, [["overallRating"], ["rating"], ["ovr"]])
    if (!name || !Number.isFinite(ovr) || ovr <= 0) {
      report.skipped += 1
      continue
    }

    const rawPosition = pick(item, [
      ["position", "shortLabel"],
      ["position", "label"],
      ["rawPosition"],
      ["position"],
    ])
    if (rawPosition && !isMappedPosition(rawPosition)) {
      report.unmappedPositions[rawPosition] = (report.unmappedPositions[rawPosition] ?? 0) + 1
    }

    const eaId = pick(item, [["id"], ["playerId"], ["eaId"]]) || `name:${name.toLowerCase()}`
    if (seen.has(eaId)) continue
    seen.add(eaId)

    players.push({
      eaId,
      name,
      ovr,
      position: toPosition(rawPosition),
      rawPosition,
      subPosition: toSubPosition(rawPosition),
      stats: readJsonStats(item, ovr),
      nation: pick(item, [
        ["nationality", "label"], ["nationality"], ["nation", "label"], ["nation"],
      ]),
      club: pick(item, [
        ["team", "label"], ["team"], ["club", "label"], ["club"], ["clubName"],
      ]),
      league: pick(item, [
        ["leagueName", "label"], ["leagueName"], ["league", "label"], ["league"],
      ]),
    })
    report.parsed += 1
  }

  // Empty clubs across the board means the shape moved. Say so — a
  // dataset with no clubs matches nothing, and a silent zero-match run
  // looks identical to a bad squad list.
  if (players.length > 0 && players.every((p) => !p.club)) report.missingColumns.push("club")
  if (players.length > 0 && players.every((p) => !p.rawPosition)) {
    report.missingColumns.push("position")
  }

  return { players, report }
}

/** Stats off a JSON entry, in whichever shape EA is using. */
function readJsonStats(item: unknown, ovr: number): EaStats | null {
  const n = (paths: string[][]): number => {
    const v = pickNumber(item, paths)
    return Number.isFinite(v) && v > 0 ? v : NaN
  }
  const out: EaStats = {
    pace: n([["stats", "pace", "value"], ["stats", "pace"], ["pace"], ["pac"]]),
    shooting: n([["stats", "shooting", "value"], ["stats", "shooting"], ["shooting"], ["sho"]]),
    passing: n([["stats", "passing", "value"], ["stats", "passing"], ["passing"], ["pas"]]),
    dribbling: n([["stats", "dribbling", "value"], ["stats", "dribbling"], ["dribbling"], ["dri"]]),
    defending: n([["stats", "defending", "value"], ["stats", "defending"], ["defending"], ["def"]]),
    physical: n([["stats", "physical", "value"], ["stats", "physical"], ["physical"], ["phy"]]),
  }
  if (Object.values(out).every((v) => Number.isFinite(v))) return out
  if (ovr > 0) {
    return { pace: ovr, shooting: ovr, passing: ovr, dribbling: ovr, defending: ovr, physical: ovr }
  }
  return null
}

/** Dispatch on file extension. */
export function parseEaDataset(
  text: string,
  filename: string,
): { players: EaPlayer[]; report: ParseReport } {
  return filename.toLowerCase().endsWith(".json")
    ? parseEaJson(JSON.parse(text))
    : parseEaCsv(text)
}
