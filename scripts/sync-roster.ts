#!/usr/bin/env tsx
// scripts/sync-roster.ts
//
// Ingest FIFA's final 26-player squads (announced ~mid-May 2026) and diff
// against our current seed data. Dry-run by default — operator reviews the
// diff, then applies changes in a subsequent step (either a code edit to
// src/data/players.ts, or a --write invocation of this script once the
// generator half is built).
//
// Expected input format: a JSON array of per-team squads:
//   [
//     {
//       "nationalityCode": "BRA",
//       "nationality": "Brazil",
//       "players": [
//         { "name": "Vinícius Jr", "shortName": "Vinícius Jr", "position": "FWD" },
//         { "name": "Alisson", "shortName": "Alisson", "position": "GK" },
//         ...
//       ]
//     },
//     ...
//   ]
//
// Usage:
//   npx tsx scripts/sync-roster.ts --input path/to/squads.json
//   npx tsx scripts/sync-roster.ts --input squads.json --json  (machine output)
//
// The --write flag is intentionally unimplemented today — we'll wire it up
// closer to announcement day once we've stress-tested the dry-run output.

import * as fs from "node:fs"
import * as path from "node:path"

// Import seed directly. This script is run from the repo root; tsx resolves
// the TS files at runtime so we don't need a pre-build step.
import { ALL_PLAYERS } from "../src/data/players"
import type { Position } from "../src/types"

type InputPlayer = {
  name: string
  shortName?: string
  position: Position
}

type InputSquad = {
  nationalityCode: string  // 'BRA', 'ARG', 'FRA', etc.
  nationality: string
  players: InputPlayer[]
}

type Args = {
  input: string | null
  json: boolean
}

function parseArgs(): Args {
  const args = process.argv.slice(2)
  const out: Args = { input: null, json: false }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === "--input") out.input = args[++i]
    else if (a === "--json") out.json = true
    else if (a === "--help" || a === "-h") {
      console.log("Usage: npx tsx scripts/sync-roster.ts --input <path> [--json]")
      process.exit(0)
    }
  }
  return out
}

function normalizeName(s: string): string {
  return s.trim().toLowerCase()
}

interface DiffResult {
  newPlayers: InputPlayer[]
  cutPlayers: { name: string; shortName: string; nationalityCode: string; position: Position }[]
  positionChanges: {
    name: string
    nationalityCode: string
    from: Position
    to: Position
  }[]
  unchanged: number
  totalExisting: number
  totalIncoming: number
}

function diffRosters(input: InputSquad[]): DiffResult {
  // Track which nationalities the operator actually included. Cut detection
  // only fires for these — running the script with a single team's squad
  // shouldn't flag every other-nation player as "cut".
  const nationsInInput = new Set<string>(input.map((s) => s.nationalityCode))

  // Build lookup by (nationalityCode, normalized name) for existing.
  const existingByKey = new Map<string, { name: string; shortName: string; nationalityCode: string; position: Position }>()
  const existingSeenInInput = new Set<string>()
  for (const p of ALL_PLAYERS) {
    const key = `${p.nationalityCode}:${normalizeName(p.name)}`
    existingByKey.set(key, {
      name: p.name,
      shortName: p.shortName,
      nationalityCode: p.nationalityCode,
      position: p.position,
    })
  }

  const newPlayers: InputPlayer[] = []
  const positionChanges: DiffResult["positionChanges"] = []
  let unchanged = 0
  let totalIncoming = 0

  for (const squad of input) {
    for (const p of squad.players) {
      totalIncoming++
      const key = `${squad.nationalityCode}:${normalizeName(p.name)}`
      const existing = existingByKey.get(key)
      if (!existing) {
        newPlayers.push(p)
        continue
      }
      existingSeenInInput.add(key)
      if (existing.position !== p.position) {
        positionChanges.push({
          name: p.name,
          nationalityCode: squad.nationalityCode,
          from: existing.position,
          to: p.position,
        })
      } else {
        unchanged++
      }
    }
  }

  const cutPlayers: DiffResult["cutPlayers"] = []
  for (const [key, val] of existingByKey.entries()) {
    if (existingSeenInInput.has(key)) continue
    // Only flag as cut if the operator included this nation in input.
    // A player from a nation not in input is unrelated to this run.
    if (!nationsInInput.has(val.nationalityCode)) continue
    cutPlayers.push(val)
  }

  return {
    newPlayers,
    cutPlayers,
    positionChanges,
    unchanged,
    totalExisting: ALL_PLAYERS.length,
    totalIncoming,
  }
}

function printHuman(diff: DiffResult) {
  console.log("=".repeat(60))
  console.log("ROSTER SYNC DIFF — dry run")
  console.log("=".repeat(60))
  console.log()
  console.log(`Existing seed players:  ${diff.totalExisting}`)
  console.log(`Incoming squad players: ${diff.totalIncoming}`)
  console.log(`Unchanged:              ${diff.unchanged}`)
  console.log(`Position changes:       ${diff.positionChanges.length}`)
  console.log(`New players (to add):   ${diff.newPlayers.length}`)
  console.log(`Cut players (review):   ${diff.cutPlayers.length}`)
  console.log()

  if (diff.newPlayers.length > 0) {
    console.log("— NEW PLAYERS —")
    for (const p of diff.newPlayers.slice(0, 30)) {
      console.log(`  + ${p.name.padEnd(30)} ${p.position}`)
    }
    if (diff.newPlayers.length > 30) console.log(`  ... and ${diff.newPlayers.length - 30} more`)
    console.log()
  }

  if (diff.positionChanges.length > 0) {
    console.log("— POSITION CHANGES —")
    for (const c of diff.positionChanges) {
      console.log(`  ~ ${c.name.padEnd(30)} ${c.nationalityCode} ${c.from} → ${c.to}`)
    }
    console.log()
  }

  if (diff.cutPlayers.length > 0) {
    console.log("— CUT / MISSING (keep in DB but flag 'Did Not Make Final Squad') —")
    for (const p of diff.cutPlayers.slice(0, 30)) {
      console.log(`  - ${p.name.padEnd(30)} ${p.nationalityCode} ${p.position}`)
    }
    if (diff.cutPlayers.length > 30) console.log(`  ... and ${diff.cutPlayers.length - 30} more`)
    console.log()
  }

  console.log("Next steps:")
  console.log("  1. Review the lists above.")
  console.log("  2. Add new players to src/data/players.ts (use createPlayer()).")
  console.log("  3. For cuts: leave existing cards tradeable; UI will flag on profile.")
  console.log("  4. After seed update, run /api/admin/register-players to onboard")
  console.log("     any on-chain token IDs for newcomers.")
}

function main() {
  const args = parseArgs()
  if (!args.input) {
    console.error("--input <path> is required")
    process.exit(1)
  }
  const abs = path.resolve(args.input)
  if (!fs.existsSync(abs)) {
    console.error(`Input not found: ${abs}`)
    process.exit(1)
  }
  const raw = fs.readFileSync(abs, "utf-8")
  let input: InputSquad[]
  try {
    input = JSON.parse(raw)
  } catch (e) {
    console.error(`Failed to parse JSON: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  }
  if (!Array.isArray(input)) {
    console.error("Input must be an array of squad objects")
    process.exit(1)
  }

  // Defensive shape validation. Without this, a missing `players` array
  // throws deep inside diffRosters with a confusing error.
  const VALID_POSITIONS: Position[] = ["GK", "DEF", "MID", "FWD"]
  for (let i = 0; i < input.length; i++) {
    const s = input[i] as Partial<InputSquad> | undefined
    if (!s || typeof s !== "object") {
      console.error(`Item ${i}: not an object`)
      process.exit(1)
    }
    if (typeof s.nationalityCode !== "string" || s.nationalityCode.length === 0) {
      console.error(`Item ${i}: missing or empty nationalityCode`)
      process.exit(1)
    }
    if (typeof s.nationality !== "string" || s.nationality.length === 0) {
      console.error(`Item ${i} (${s.nationalityCode}): missing or empty nationality`)
      process.exit(1)
    }
    if (!Array.isArray(s.players)) {
      console.error(`Item ${i} (${s.nationalityCode}): players must be an array`)
      process.exit(1)
    }
    for (let j = 0; j < s.players.length; j++) {
      const p = s.players[j] as Partial<InputPlayer> | undefined
      if (!p || typeof p !== "object") {
        console.error(`Item ${i} (${s.nationalityCode}) player ${j}: not an object`)
        process.exit(1)
      }
      if (typeof p.name !== "string" || p.name.length === 0) {
        console.error(`Item ${i} (${s.nationalityCode}) player ${j}: missing name`)
        process.exit(1)
      }
      if (typeof p.position !== "string" || !VALID_POSITIONS.includes(p.position as Position)) {
        console.error(`Item ${i} (${s.nationalityCode}) player ${j} (${p.name}): position must be one of GK/DEF/MID/FWD, got "${p.position}"`)
        process.exit(1)
      }
    }
  }

  const diff = diffRosters(input)

  if (args.json) {
    console.log(JSON.stringify(diff, null, 2))
  } else {
    printHuman(diff)
  }
}

main()
