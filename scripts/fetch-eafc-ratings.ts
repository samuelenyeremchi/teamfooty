#!/usr/bin/env tsx
/**
 * Pull the EA Sports FC ratings database to `data-raw/`.
 *
 * The class a card belongs to is decided by EA's overall rating, so
 * this is the input the whole card economy rests on. See
 * `src/lib/player-ratings.ts` for what happens to the number.
 *
 * Run:
 *   npm run fetch:eafc                       # EA's ratings API
 *   npm run fetch:eafc -- --out data-raw/eafc27-players.json
 *   npm run fetch:eafc -- --verify data-raw/EAFC27-Men.csv
 *
 * ── Two ways in, and why the manual one is not the fallback ──
 *
 * `--verify` reads a file you already have — the ratings export
 * dropped into `data-raw/` — parses it with the same parser the ingest
 * uses, and prints what it found. That path is the reliable one: the
 * columns are known, it needs no network, and EA's title updates can
 * be picked up by replacing the file.
 *
 * The API path is a convenience. `drop-api.ea.com` is undocumented,
 * rate-limits aggressively, and is blocked outright by some network
 * policies (including the one this repo's agent sandbox runs under, so
 * the response shape below is written defensively rather than from a
 * verified sample — see src/lib/eafc-dataset.ts). If it 403s or comes
 * back with an unfamiliar shape, drop the CSV in and use --verify.
 *
 * Either way the ingest consumes the same thing: a file in `data-raw/`
 * that `parseEaDataset` understands.
 */

import * as fs from "node:fs"
import * as path from "node:path"
import { parseEaDataset, parseEaJson, type EaPlayer } from "../src/lib/eafc-dataset"
import { LEAGUES, getLeague, leagueIdFromEaName } from "../src/data/leagues"

const API_BASE = "https://drop-api.ea.com/rating/ea-sports-fc"
const PAGE_SIZE = 100
/** EA throttles hard. This is slow on purpose — a truncated dataset
 *  silently drops players out of the game. */
const PAGE_SPACING_MS = 1_200
const DEFAULT_OUT = "data-raw/eafc27-players.json"

const args = process.argv.slice(2)
const argValue = (flag: string): string | null => {
  const i = args.indexOf(flag)
  return i > -1 && args[i + 1] ? args[i + 1] : null
}
const VERIFY_PATH = argValue("--verify")
const OUT_PATH = path.resolve(process.cwd(), argValue("--out") ?? DEFAULT_OUT)
const MAX_PAGES = Number(argValue("--max-pages") ?? 250)

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

function report(players: EaPlayer[], source: string): void {
  console.log(`\n${players.length} players from ${source}`)

  const byLeague = new Map<string, number>()
  for (const p of players) byLeague.set(p.league, (byLeague.get(p.league) ?? 0) + 1)

  console.log("\n── top-5 league coverage ──")
  const matchedIds = new Set<number>()
  for (const [eaName, n] of [...byLeague.entries()].sort((a, b) => b[1] - a[1])) {
    const id = leagueIdFromEaName(eaName)
    if (id === null || n === 0) continue
    matchedIds.add(id)
    console.log(`  ${(getLeague(id)?.shortName ?? String(id)).padEnd(9)} ${String(n).padStart(4)}   (EA: "${eaName}")`)
  }

  // A league at zero is the thing to catch. EA renames these with
  // sponsors every year, and a rename means every player in that
  // league silently loses their rating.
  const missing = LEAGUES.filter((l) => !matchedIds.has(l.id))
  if (missing.length > 0) {
    console.log(`\n  ⚠ no players found for: ${missing.map((l) => l.shortName).join(", ")}`)
    const candidates = [...byLeague.entries()]
      .filter(([name, n]) => leagueIdFromEaName(name) === null && n > 300)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
    if (candidates.length > 0) {
      console.log("    large leagues in the file that aren't mapped — check for a rename,")
      console.log("    then add it to EA_LEAGUE_ALIASES in src/data/leagues.ts:")
      for (const [name, n] of candidates) console.log(`      ${String(n).padStart(4)}  ${name}`)
    }
  }

  const rated = players.filter((p) => p.ovr > 0).map((p) => p.ovr)
  if (rated.length > 0) {
    console.log(
      `\n  rating range ${Math.min(...rated)}–${Math.max(...rated)}` +
        `, ${rated.filter((r) => r >= 85).length} at 85+`,
    )
  }
}

async function fetchAll(): Promise<EaPlayer[]> {
  const players: EaPlayer[] = []
  let offset = 0

  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${API_BASE}?locale=en&limit=${PAGE_SIZE}&offset=${offset}`
    const res = await fetch(url, {
      headers: {
        accept: "application/json",
        // EA's edge rejects requests without a browser-shaped UA.
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      },
    })

    if (!res.ok) {
      if (page === 0) {
        throw new Error(
          `EA ratings API returned ${res.status}. This endpoint is undocumented and is\n` +
            `blocked by some network policies. Download the ratings export instead and run:\n` +
            `  npm run fetch:eafc -- --verify data-raw/EAFC27-Men.csv`,
        )
      }
      console.log(`\n  ⚠ page ${page} returned ${res.status}; stopping with ${players.length} players`)
      break
    }

    const body = await res.json()
    const { players: batch, report: parseReport } = parseEaJson(body)

    if (page === 0 && parseReport.missingColumns.length > 0) {
      throw new Error(
        `EA's response parsed but ${parseReport.missingColumns.join(" and ")} came back empty ` +
          `for every player — the API shape has changed. Update parseEaJson in ` +
          `src/lib/eafc-dataset.ts, or use --verify with a CSV export.`,
      )
    }
    if (batch.length === 0) break

    players.push(...batch)
    offset += PAGE_SIZE
    process.stdout.write(`\r  fetched ${players.length}`)
    await sleep(PAGE_SPACING_MS)
  }

  console.log()
  return players
}

async function main() {
  if (VERIFY_PATH) {
    const abs = path.resolve(process.cwd(), VERIFY_PATH)
    const text = fs.readFileSync(abs, "utf8")
    const { players, report: parseReport } = parseEaDataset(text, abs)

    if (parseReport.missingColumns.length > 0) {
      throw new Error(
        `${VERIFY_PATH} is missing required column(s): ${parseReport.missingColumns.join(", ")}.\n` +
          `Expected headers like: Name, OVR, Position, Nation, League, Team.`,
      )
    }

    report(players, path.relative(process.cwd(), abs))
    console.log(`\nparsed ${parseReport.parsed}, skipped ${parseReport.skipped}`)
    const unmapped = Object.entries(parseReport.unmappedPositions)
    if (unmapped.length > 0) {
      console.log(
        `⚠ unmapped positions (bucketed as MID): ` +
          unmapped.map(([p, n]) => `${p}×${n}`).join(", "),
      )
    }
    console.log(`\nUsable. Point the ingest at it:\n  npm run ingest:rosters -- --ratings ${VERIFY_PATH}`)
    return
  }

  console.log(`Fetching EA Sports FC ratings\n`)
  const players = await fetchAll()
  if (players.length === 0) throw new Error("No players fetched.")

  report(players, "EA ratings API")

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true })
  fs.writeFileSync(OUT_PATH, JSON.stringify({ items: players }, null, 2))
  console.log(`\nWrote ${path.relative(process.cwd(), OUT_PATH)}`)
  console.log(`\nPoint the ingest at it:\n  npm run ingest:rosters -- --ratings ${path.relative(process.cwd(), OUT_PATH)}`)
}

main().catch((err) => {
  console.error("\n" + (err instanceof Error ? err.message : String(err)))
  process.exit(1)
})
