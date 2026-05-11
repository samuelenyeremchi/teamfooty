#!/usr/bin/env tsx
// scripts/apply-star-overrides.ts
//
// Applies the hand-curated STAR_OVERRIDES map onto the api-football
// seed. Each matched player gets a real rating + 6-stat block; the
// rank is recomputed from the new rating. Runs after seed:api-football
// when sofifa enrichment is blocked (Cloudflare 403) or skipped.
//
// Run:
//   npm run override:stars
//   npm run override:stars -- --dry-run
//
// Match strategy:
//   1. Exact normalised-name match against STAR_OVERRIDES keys
//   2. shortName match (some api-football names are "K. Mbappé"
//      already abbreviated; the override map has both forms for the
//      most-likely-to-be-abbreviated stars)
//
// Idempotent — re-running just re-applies the same overrides.

import * as fs from "node:fs"
import * as path from "node:path"
import { STAR_OVERRIDES, normalizeForOverride, rankForRating } from "../src/data/curated-star-overrides"

const SEED_PATH = path.resolve(process.cwd(), "src/data/wc26-provisional.json")

type Position = "GK" | "DEF" | "MID" | "FWD"
type PlayerRank = "world-class" | "elite" | "first-team" | "squad-player"
interface Player {
  id: string
  name: string
  shortName: string
  nationality: string
  nationalityCode: string
  position: Position
  rank: PlayerRank
  rating: number
  stats: { pace: number; shooting: number; passing: number; dribbling: number; defending: number; physical: number }
  apiFootballId?: number
  jerseyNumber?: number
  starOverrideApplied?: boolean
}

function main() {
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

  const applied: { name: string; nation: string; before: number; after: number }[] = []
  const notFound: string[] = Object.keys(STAR_OVERRIDES).slice()

  for (const p of seed) {
    const keyName = normalizeForOverride(p.name)
    const keyShort = normalizeForOverride(p.shortName)
    const override = STAR_OVERRIDES[keyName] ?? STAR_OVERRIDES[keyShort]
    if (!override) continue

    applied.push({ name: p.name, nation: p.nationalityCode, before: p.rating, after: override.rating })
    p.rating = override.rating
    p.rank = rankForRating(override.rating)
    if (override.stats) p.stats = { ...override.stats }
    if (override.shortName) p.shortName = override.shortName
    p.starOverrideApplied = true

    // Mark this override key consumed so the leftover list is accurate.
    const idx1 = notFound.indexOf(keyName)
    if (idx1 >= 0) notFound.splice(idx1, 1)
    const idx2 = notFound.indexOf(keyShort)
    if (idx2 >= 0) notFound.splice(idx2, 1)
  }

  console.log(`=== STAR OVERRIDES ===`)
  console.log(`Applied: ${applied.length}\n`)
  for (const a of applied) {
    console.log(`  ${a.nation}  ${a.name.padEnd(30)}  ${a.before} → ${a.after}`)
  }
  if (notFound.length > 0) {
    console.log(`\nNot matched in seed (${notFound.length}):`)
    for (const k of notFound) console.log(`  ${k}`)
    console.log(`(likely the player isn't on the qualified roster, or their api-football name differs — add a second alias key to STAR_OVERRIDES.)`)
  }

  if (dryRun) {
    console.log("\n--dry-run: not writing seed file")
    return
  }
  fs.writeFileSync(SEED_PATH, JSON.stringify(seed, null, 2) + "\n")
  console.log(`\nWrote ${SEED_PATH}`)
}

main()
