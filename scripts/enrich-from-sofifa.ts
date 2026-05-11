#!/usr/bin/env tsx
// scripts/enrich-from-sofifa.ts
//
// Reads src/data/wc26-provisional.json (api-football-seeded players),
// scrapes Sofifa per-nation, matches by (nationalityCode, normalised
// name) with last-name fallback, and writes real rating + 6-stat
// values + sub-position metadata back into the seed.
//
// Run after `npm run seed:api-football` to upgrade the heuristic
// placeholders into FIFA-grade ratings.
//
// Run:
//   npm run enrich:sofifa
//   npm run enrich:sofifa -- --dry-run
//
// Scope: only nations with `sofifaId` set in WC_2026_NATIONS (38/48
// for WC '26 — 10 nations have no official Sofifa /team/ page and
// keep their heuristic ratings until backfilled elsewhere).

import * as fs from "node:fs"
import * as path from "node:path"
import * as cheerio from "cheerio"
import {
  fetchWithRetry,
  sleep,
  WC_2026_NATIONS,
  normalizeName,
} from "./scrape/common"
import { scrapePlayerDetail, type ScrapedSofifaPlayer } from "./scrape/sofifa"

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
  subPosition?: string | null
  subPositions?: string[]
  positions?: Position[]
  rank: PlayerRank
  rating: number
  stats: PlayerStats
  apiFootballId?: number
  jerseyNumber?: number
  /** Provenance marker — flips to true once enrichment finds + applies
   *  a sofifa rating. Useful for the merge report + future re-runs. */
  sofifaEnriched?: boolean
}

const SEED_PATH = path.resolve(process.cwd(), "src/data/wc26-provisional.json")
const REPORT_PATH = path.resolve(process.cwd(), "data-raw/sofifa-enrich-report.json")
const SOFIFA_BASE = "https://sofifa.com"

const RATING_TO_RANK: Array<{ min: number; rank: PlayerRank }> = [
  { min: 87, rank: "world-class" },
  { min: 82, rank: "elite" },
  { min: 75, rank: "first-team" },
  { min: 0,  rank: "squad-player" },
]
function ratingToRank(r: number): PlayerRank {
  for (const { min, rank } of RATING_TO_RANK) if (r >= min) return rank
  return "squad-player"
}

function lastToken(s: string): string {
  const parts = normalizeName(s).split(/\s+/).filter(Boolean)
  return parts[parts.length - 1] ?? ""
}

async function scrapePlayerSlugs(sofifaTeamId: number, _nationName: string): Promise<string[]> {
  const url = `${SOFIFA_BASE}/team/${sofifaTeamId}`
  process.stdout.write(`  fetching team page… `)
  let html: string
  try {
    html = await fetchWithRetry(url)
  } catch (err) {
    console.log(`FAILED (${String(err).slice(0, 80)})`)
    return []
  }
  const $ = cheerio.load(html)
  const slugs: string[] = []
  $("a[href^='/player/']").each((_, el) => {
    const href = $(el).attr("href")
    if (href && !slugs.includes(href)) slugs.push(href)
  })
  console.log(`${slugs.length} slugs`)
  return slugs
}

async function main() {
  const dryRun = process.argv.includes("--dry-run")

  if (!fs.existsSync(SEED_PATH)) {
    console.error(`seed missing: ${SEED_PATH}\nRun \`npm run seed:api-football\` first.`)
    process.exit(1)
  }
  const seed = JSON.parse(fs.readFileSync(SEED_PATH, "utf-8")) as Player[]
  if (!Array.isArray(seed) || seed.length === 0) {
    console.error("seed is empty — run `npm run seed:api-football` first.")
    process.exit(1)
  }

  // Build lookups by (nationCode, full normalised name) AND
  // (nationCode, last-token) — fall back to the second when sofifa
  // ships "L. Messi" against our "Lionel Messi" etc.
  const byFullName = new Map<string, Player>()
  const byLastToken = new Map<string, Player[]>()
  for (const p of seed) {
    byFullName.set(`${p.nationalityCode}|${normalizeName(p.name)}`, p)
    const key = `${p.nationalityCode}|${lastToken(p.name)}`
    const list = byLastToken.get(key) ?? []
    list.push(p)
    byLastToken.set(key, list)
  }

  let enriched = 0
  let unmatched = 0
  const unmatchedRows: { nation: string; sofifaName: string; reason: string }[] = []
  const sofifaSkipped: string[] = []

  for (const nation of WC_2026_NATIONS) {
    if (!nation.sofifaId) {
      sofifaSkipped.push(nation.name)
      continue
    }
    console.log(`\n[${nation.code}] ${nation.name}`)
    const slugs = await scrapePlayerSlugs(nation.sofifaId, nation.name)
    if (slugs.length === 0) continue

    for (const slug of slugs) {
      // ≤20 req/min courtesy throttle
      await sleep(3_000)
      let detail: ScrapedSofifaPlayer | null = null
      try {
        detail = await scrapePlayerDetail(slug, nation.code)
      } catch (err) {
        console.log(`    detail fail ${slug}: ${String(err).slice(0, 80)}`)
        continue
      }
      if (!detail) continue

      const fullKey = `${nation.code}|${normalizeName(detail.name)}`
      let target = byFullName.get(fullKey)
      if (!target) {
        const lastKey = `${nation.code}|${lastToken(detail.name)}`
        const candidates = byLastToken.get(lastKey) ?? []
        if (candidates.length === 1) {
          target = candidates[0]
        } else if (candidates.length > 1) {
          unmatchedRows.push({
            nation: nation.code, sofifaName: detail.name,
            reason: `${candidates.length} last-name candidates`,
          })
          unmatched++
          continue
        }
      }
      if (!target) {
        unmatchedRows.push({
          nation: nation.code, sofifaName: detail.name,
          reason: "no match in seed",
        })
        unmatched++
        continue
      }

      // Apply enrichment in-place — preserve api-football fields,
      // overwrite the heuristic placeholders with sofifa truth.
      target.rating = detail.rating || target.rating
      target.rank = ratingToRank(target.rating)
      target.stats = {
        pace: detail.pace,
        shooting: detail.shooting,
        passing: detail.passing,
        dribbling: detail.dribbling,
        defending: detail.defending,
        physical: detail.physical,
      }
      if (detail.subPosition) target.subPosition = detail.subPosition
      if (detail.positions && detail.positions.length > 0) {
        target.positions = detail.positions
      }
      target.sofifaEnriched = true
      enriched++
    }
  }

  console.log(`\n=== ENRICHMENT SUMMARY ===`)
  console.log(`Players enriched:  ${enriched}`)
  console.log(`Players unmatched: ${unmatched}`)
  console.log(`Sofifa-skipped:    ${sofifaSkipped.length} nations (no sofifaId — heuristic ratings kept)`)
  if (sofifaSkipped.length > 0) {
    console.log(`  ${sofifaSkipped.join(", ")}`)
  }

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true })
  fs.writeFileSync(REPORT_PATH, JSON.stringify({ enriched, unmatched, sofifaSkipped, unmatchedRows }, null, 2) + "\n")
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
