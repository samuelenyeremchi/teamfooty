// Squad merger — combines the three intermediate JSONs from
// scrape/wikipedia.ts + scrape/transfermarkt.ts + scrape/sofifa.ts
// into a single seed file shaped like the Player[] schema used by
// src/data/players.ts.
//
// Match strategy:
//   1. Wikipedia is the canonical roster (FIFA-locked names + DOB).
//   2. Transfermarkt fills club + sub-position when Sofifa doesn't have it.
//   3. Sofifa provides the 6 ratings + sub-position + multi-position
//      eligibility — most important enrichment.
//
// Match key per player: nationalityCode + normalised name (with DOB
// fallback when names collide). All sources publish on the same
// nation so cross-team conflicts are rare.
//
// Output:
//   src/data/wc26-provisional.json — merged seed.
//   data-raw/merge-report.json     — diagnostic with unmatched rows.
//
// Run after all three scrapers have produced their intermediates.

import * as fs from "node:fs"
import * as path from "node:path"
import { normalizeName, type Position, type SubPosition } from "./common"
import type { NationSquad, ScrapedPlayer as WikiPlayer } from "./wikipedia"
import type { ScrapedTMPlayer } from "./transfermarkt"
import type { ScrapedSofifaPlayer } from "./sofifa"

interface MergedPlayer {
  id: string
  name: string
  shortName: string
  nationality: string
  nationalityCode: string
  position: Position
  subPosition?: SubPosition | null
  positions?: Position[]
  rank: "world-class" | "elite" | "first-team" | "squad-player"
  rating: number
  stats: {
    pace: number
    shooting: number
    passing: number
    dribbling: number
    defending: number
    physical: number
  }
  /** Source club at squad-announcement time. Used for post-WC carryover
   *  (top-5-league check). */
  club?: string
  /** Wikipedia DOB — preserved for future cross-source matching. */
  dateOfBirth?: string
  jerseyNumber?: number
}

interface UnmatchedPlayer {
  source: "wikipedia" | "transfermarkt" | "sofifa"
  name: string
  nationalityCode: string
  reason: string
}

const RATING_TO_RANK: Array<{ min: number; rank: MergedPlayer["rank"] }> = [
  { min: 87, rank: "world-class" },
  { min: 82, rank: "elite" },
  { min: 75, rank: "first-team" },
  { min: 0,  rank: "squad-player" },
]

function ratingToRank(r: number): MergedPlayer["rank"] {
  for (const { min, rank } of RATING_TO_RANK) {
    if (r >= min) return rank
  }
  return "squad-player"
}

function loadJson<T>(p: string): T | null {
  if (!fs.existsSync(p)) return null
  return JSON.parse(fs.readFileSync(p, "utf-8")) as T
}

function readSources() {
  const dir = path.resolve(process.cwd(), "data-raw")
  const wiki = loadJson<NationSquad[]>(path.join(dir, "wikipedia-squads.json")) ?? []
  const tm = loadJson<ScrapedTMPlayer[]>(path.join(dir, "transfermarkt-squads.json")) ?? []
  const sofifa = loadJson<ScrapedSofifaPlayer[]>(path.join(dir, "sofifa-players.json")) ?? []
  return { wiki, tm, sofifa }
}

/** Build a lookup by `${nationalityCode}|${normalized name}`. */
function indexByKey<T extends { name: string; nationalityCode: string }>(
  rows: T[],
): Map<string, T> {
  const out = new Map<string, T>()
  for (const r of rows) {
    const key = `${r.nationalityCode}|${normalizeName(r.name)}`
    if (!out.has(key)) out.set(key, r)
  }
  return out
}

/** Stable id derivation — preserves backward compatibility with the
 *  hand-typed seed in players.ts where ids look like `e-fwd-1`. We
 *  emit `<rank-prefix>-<position>-<seq>` based on the merged data. */
function makeId(rank: MergedPlayer["rank"], position: Position, seq: number): string {
  const rankPrefix = rank === "world-class" ? "wc"
    : rank === "elite" ? "el"
    : rank === "first-team" ? "ft"
    : "sq"
  return `${rankPrefix}-${position.toLowerCase()}-${seq}`
}

function main() {
  const { wiki, tm, sofifa } = readSources()
  if (wiki.length === 0) {
    console.error("[merge] no wikipedia-squads.json found — run scrape/wikipedia.ts first")
    process.exit(1)
  }

  const tmByKey = indexByKey(tm)
  const sofifaByKey = indexByKey(sofifa.map((s) => ({ ...s, name: s.name })))

  const merged: MergedPlayer[] = []
  const unmatched: UnmatchedPlayer[] = []
  const seqByPos: Record<Position, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 }

  for (const squad of wiki) {
    if (!squad.scraped) continue
    for (const wp of squad.players as WikiPlayer[]) {
      const key = `${squad.code}|${normalizeName(wp.name)}`
      const tmRow = tmByKey.get(key)
      const sofifaRow = sofifaByKey.get(key)

      if (!sofifaRow) {
        unmatched.push({
          source: "sofifa",
          name: wp.name,
          nationalityCode: squad.code,
          reason: "no sofifa match — will use placeholder ratings (75 across the board)",
        })
      }

      // Position resolution priority: Sofifa primary > Wikipedia → TM
      const position = sofifaRow?.primaryPosition ?? wp.position
      const subPosition = sofifaRow?.subPosition ?? tmRow?.subPosition ?? null
      const positions = sofifaRow?.positions ?? [position]

      // Stats — Sofifa primary, fallback to a neutral 75/75/75/75/75/75
      // so the player still renders in-app while data backfills.
      const rating = sofifaRow?.rating ?? 75
      const stats = sofifaRow
        ? {
            pace: sofifaRow.pace,
            shooting: sofifaRow.shooting,
            passing: sofifaRow.passing,
            dribbling: sofifaRow.dribbling,
            defending: sofifaRow.defending,
            physical: sofifaRow.physical,
          }
        : { pace: 75, shooting: 75, passing: 75, dribbling: 75, defending: 75, physical: 75 }

      const rank = ratingToRank(rating)
      seqByPos[position]++
      const id = makeId(rank, position, seqByPos[position])

      merged.push({
        id,
        name: wp.name,
        shortName: wp.shortName,
        nationality: squad.nationality,
        nationalityCode: squad.code,
        position,
        subPosition,
        positions: positions.length > 1 ? positions : undefined,
        rank,
        rating,
        stats,
        club: wp.club ?? tmRow?.club,
        dateOfBirth: wp.dateOfBirth ?? sofifaRow?.dateOfBirth ?? tmRow?.dateOfBirth,
        jerseyNumber: wp.jerseyNumber ?? tmRow?.jerseyNumber,
      })
    }
  }

  // Detect TM/Sofifa rows that didn't match any Wikipedia player —
  // these are stale (squad cut) or naming mismatches.
  const wikiKeys = new Set(merged.map((m) => `${m.nationalityCode}|${normalizeName(m.name)}`))
  for (const t of tm) {
    const k = `${t.nationalityCode}|${normalizeName(t.name)}`
    if (!wikiKeys.has(k)) {
      unmatched.push({
        source: "transfermarkt",
        name: t.name,
        nationalityCode: t.nationalityCode,
        reason: "TM row without matching Wikipedia player — possibly stale or naming mismatch",
      })
    }
  }
  for (const s of sofifa) {
    const k = `${s.nationalityCode}|${normalizeName(s.name)}`
    if (!wikiKeys.has(k)) {
      unmatched.push({
        source: "sofifa",
        name: s.name,
        nationalityCode: s.nationalityCode,
        reason: "Sofifa player without matching Wikipedia squad entry",
      })
    }
  }

  const outDir = path.resolve(process.cwd(), "src/data")
  fs.mkdirSync(outDir, { recursive: true })
  const outPath = path.join(outDir, "wc26-provisional.json")
  fs.writeFileSync(outPath, JSON.stringify(merged, null, 2) + "\n")
  console.log(`[merge] wrote ${outPath} (${merged.length} players)`)

  const reportDir = path.resolve(process.cwd(), "data-raw")
  fs.mkdirSync(reportDir, { recursive: true })
  const reportPath = path.join(reportDir, "merge-report.json")
  fs.writeFileSync(reportPath, JSON.stringify({
    mergedCount: merged.length,
    unmatchedCount: unmatched.length,
    perRankBreakdown: merged.reduce<Record<string, number>>((acc, p) => {
      acc[p.rank] = (acc[p.rank] ?? 0) + 1
      return acc
    }, {}),
    unmatched,
  }, null, 2) + "\n")
  console.log(`[merge] diagnostic report → ${reportPath}`)

  if (unmatched.length > 0) {
    console.warn(`[merge] ${unmatched.length} unmatched rows — review the report before shipping`)
  }
}

if (require.main === module) {
  main()
}
