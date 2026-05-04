// Wikipedia scraper — pulls the 35-player provisional squads (and
// later the 26-player final squads) from the canonical aggregator
// page "2026 FIFA World Cup squads". This page collects all 48
// nations' squads in one structured tree, updated within hours of
// each federation's announcement.
//
// We don't hand-craft per-nation fetches; instead we scrape the
// whole page once and parse the per-section tables. That way the
// scraper survives staggered announcements (just re-run as more
// nations land).
//
// Output shape:
//   data-raw/wikipedia-squads.json  — array of NationSquad rows.
//
// Run:
//   npx tsx scripts/scrape/wikipedia.ts
//   npx tsx scripts/scrape/wikipedia.ts --url <override>
//
// HTML expectations (Wikipedia is stable, but flag breakage loud):
//   - Each nation has an h3 header containing the country name.
//   - Below the h3, a `table.wikitable` (or `table.sortable.wikitable`)
//     with columns: No. · Pos. · Player · Date of birth (age) · Caps · Goals · Club
//   - Position is single letters: GK / DF / MF / FW
//   - Player cell can hold a link <a> with the canonical name.

import * as cheerio from "cheerio"
import type { Element as DomElement } from "domhandler"
import * as fs from "node:fs"
import * as path from "node:path"
import { fetchWithRetry, sleep, WC_2026_NATIONS, normalizePrimaryPosition, type Position } from "./common"

const DEFAULT_URL = "https://en.wikipedia.org/wiki/2026_FIFA_World_Cup_squads"

interface ScrapedPlayer {
  name: string
  shortName: string
  position: Position
  /** Wikipedia exposes DOB; we keep it for cross-source matching
   *  (Sofifa/Transfermarkt use DOB to disambiguate same-name players). */
  dateOfBirth?: string  // YYYY-MM-DD
  /** Domestic club listed at the time of squad announcement. Useful
   *  for cross-referencing post-WC carryover (top-5 league check). */
  club?: string
  /** Squad number (No.) — preserved for jersey display if we ever
   *  surface it on the player card. */
  jerseyNumber?: number
}

interface NationSquad {
  code: string                     // ISO alpha-2 from WC_2026_NATIONS
  fifaTLA: string                  // FIFA 3-letter
  nationality: string              // display name
  players: ScrapedPlayer[]
  /** Whether the parser found a recognisable squad table. False = the
   *  nation hasn't announced yet; the operator re-runs once they do. */
  scraped: boolean
}

/** Try to derive a "short name" — Wikipedia often gives "Vinícius
 *  Júnior" but we want "Vinicius Jr" for card display. Heuristic:
 *  if 3+ words and last word looks like a "Jr/Sr/I/II/III" suffix,
 *  collapse. Otherwise prefer the surname; collapse to that with
 *  a leading initial when the surname collides across the squad. */
function deriveShortName(fullName: string): string {
  const trimmed = fullName.trim()
  // Suffix collapses: "Vinícius Júnior" → "Vinícius Jr"
  const suffixMatch = trimmed.match(/^(.+?)\s+(j[uú]nior|junior|j(?:\.|nr)|s[eé]nior|senior|i+|iv|v)$/i)
  if (suffixMatch) {
    const base = suffixMatch[1]
    // collapse "Júnior" → "Jr"
    return `${base.split(/\s+/).slice(-1)[0]} Jr`
  }
  const parts = trimmed.split(/\s+/)
  if (parts.length === 1) return trimmed
  // Default: surname only.
  return parts[parts.length - 1]
}

function parseDOB(cellText: string): string | undefined {
  // Wikipedia DOB cells look like:
  //   "(1992-12-05)5 December 1992 (aged 33)"
  //   "5 December 1992 (aged 33)"
  // Prefer the ISO bracket form when present.
  const iso = cellText.match(/(\d{4}-\d{2}-\d{2})/)
  if (iso) return iso[1]
  const human = cellText.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/)
  if (!human) return undefined
  const day = String(human[1]).padStart(2, "0")
  const monthIdx = ["january","february","march","april","may","june","july","august","september","october","november","december"]
    .indexOf(human[2].toLowerCase())
  if (monthIdx < 0) return undefined
  const month = String(monthIdx + 1).padStart(2, "0")
  return `${human[3]}-${month}-${day}`
}

/** Scrape one nation's squad from the page's parsed cheerio. The
 *  WC squads article uses the nation name as an h3 anchor, with the
 *  squad table immediately following. */
function scrapeNation($: cheerio.CheerioAPI, nationDisplayName: string): ScrapedPlayer[] | null {
  // Find h3 whose text matches the nation name (case-insensitive).
  // Wikipedia headers contain the nation name + sometimes a span with
  // edit links, so we match against the .mw-headline span if present.
  const target = nationDisplayName.toLowerCase()
  let headerEl: cheerio.Cheerio<DomElement> | null = null
  $("h3, h2").each((_, el) => {
    const heading = ($(el).find(".mw-headline").text() || $(el).text()).trim().toLowerCase()
    if (heading === target) {
      headerEl = $(el)
      return false                 // break each
    }
  })
  if (!headerEl) return null

  // Walk forward to find the next wikitable. Skip past intervening
  // paragraphs / div wrappers — Wikipedia varies the exact spacing.
  let cursor: cheerio.Cheerio<DomElement> = (headerEl as cheerio.Cheerio<DomElement>).next()
  let table: cheerio.Cheerio<DomElement> | null = null
  for (let i = 0; i < 10 && cursor.length > 0; i++) {
    if (cursor.is("table")) {
      table = cursor
      break
    }
    const nestedTable = cursor.find("table.wikitable").first()
    if (nestedTable.length > 0) {
      table = nestedTable
      break
    }
    cursor = cursor.next()
  }
  if (!table) return null

  const players: ScrapedPlayer[] = []
  ;(table as cheerio.Cheerio<DomElement>).find("tr").each((_, row) => {
    const cells = $(row).find("td")
    if (cells.length < 4) return
    const noText = $(cells[0]).text().trim()
    const posText = $(cells[1]).text().trim()
    const playerCell = $(cells[2])
    const dobText = $(cells[3]).text().trim()
    const clubText = cells.length >= 7 ? $(cells[6]).text().trim() : undefined

    const position = normalizePrimaryPosition(posText)
    if (!position) return

    // Player cell — prefer the <a> text (canonical wiki article name)
    // over the cell's full text (which may contain captain marks etc).
    const aText = playerCell.find("a").first().text().trim()
    const fallbackText = playerCell.text().trim().replace(/\(c\)|†|\*/g, "").trim()
    const fullName = aText || fallbackText
    if (!fullName) return

    const jerseyNum = noText.match(/^\d+$/) ? Number(noText) : undefined

    players.push({
      name: fullName,
      shortName: deriveShortName(fullName),
      position,
      dateOfBirth: parseDOB(dobText),
      club: clubText || undefined,
      jerseyNumber: jerseyNum,
    })
  })
  return players.length > 0 ? players : null
}

async function main() {
  const args = process.argv.slice(2)
  const urlIdx = args.indexOf("--url")
  const url = urlIdx >= 0 ? args[urlIdx + 1] : DEFAULT_URL

  console.log(`[wikipedia] fetching ${url}`)
  const html = await fetchWithRetry(url)
  console.log(`[wikipedia] fetched ${html.length.toLocaleString()} chars; parsing`)
  const $ = cheerio.load(html)

  const out: NationSquad[] = []
  for (const nation of WC_2026_NATIONS) {
    const players = scrapeNation($, nation.name)
    if (!players) {
      console.warn(`[wikipedia] ${nation.name}: no squad found (likely not announced yet)`)
      out.push({
        code: nation.code,
        fifaTLA: nation.fifaTLA,
        nationality: nation.name,
        players: [],
        scraped: false,
      })
      continue
    }
    console.log(`[wikipedia] ${nation.name}: ${players.length} players`)
    out.push({
      code: nation.code,
      fifaTLA: nation.fifaTLA,
      nationality: nation.name,
      players,
      scraped: true,
    })
    // No-op rate-limit: page is one fetch, but if --url ever
    // points at multiple per-team pages this stays courteous.
    await sleep(0)
  }

  const outDir = path.resolve(process.cwd(), "data-raw")
  fs.mkdirSync(outDir, { recursive: true })
  const outPath = path.join(outDir, "wikipedia-squads.json")
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n")
  console.log(`[wikipedia] wrote ${outPath}`)

  const announced = out.filter((s) => s.scraped).length
  console.log(`[wikipedia] ${announced}/${out.length} squads announced`)
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}

export { scrapeNation, type NationSquad, type ScrapedPlayer }
