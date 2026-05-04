#!/usr/bin/env tsx
// Top-level scrape entry — orchestrates Wikipedia → Transfermarkt →
// Sofifa → merge into a single seed JSON. Each phase can also be
// run in isolation by invoking its module directly.
//
// Usage:
//   npm run scrape:wc-squads               # all phases
//   npm run scrape:wc-squads -- --skip-sofifa     # wiki + tm only
//   npm run scrape:wc-squads -- --merge-only      # use existing intermediates
//
// Each phase writes intermediate JSON to data-raw/, the final merge
// writes src/data/wc26-provisional.json. Re-run as new federations
// announce their 35-provisional rosters (May 7–14, 2026 window) and
// once more on June 4 when 26-final lists are due.

import { spawnSync } from "node:child_process"
import * as path from "node:path"

interface Phase {
  name: string
  module: string
  flag: string
}

const PHASES: Phase[] = [
  { name: "Wikipedia",     module: "scripts/scrape/wikipedia.ts",     flag: "--skip-wikipedia" },
  { name: "Transfermarkt", module: "scripts/scrape/transfermarkt.ts", flag: "--skip-transfermarkt" },
  { name: "Sofifa",        module: "scripts/scrape/sofifa.ts",        flag: "--skip-sofifa" },
]

const MERGE_MODULE = "scripts/scrape/merge.ts"

function runPhase(modulePath: string): boolean {
  const abs = path.resolve(process.cwd(), modulePath)
  console.log(`\n=== running ${modulePath} ===`)
  const result = spawnSync("npx", ["tsx", abs], { stdio: "inherit" })
  if (result.status !== 0) {
    console.error(`[scrape] phase failed: ${modulePath} (exit ${result.status})`)
    return false
  }
  return true
}

function main() {
  const args = process.argv.slice(2)
  const mergeOnly = args.includes("--merge-only")

  if (!mergeOnly) {
    for (const phase of PHASES) {
      if (args.includes(phase.flag)) {
        console.log(`[scrape] skipping ${phase.name}`)
        continue
      }
      const ok = runPhase(phase.module)
      if (!ok && !args.includes("--continue-on-error")) {
        console.error(`[scrape] aborting — pass --continue-on-error to keep going`)
        process.exit(1)
      }
    }
  }

  console.log(`\n=== merging into seed ===`)
  runPhase(MERGE_MODULE)
}

main()
