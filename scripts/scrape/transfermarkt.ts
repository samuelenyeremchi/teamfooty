// Transfermarkt scraper — supplements Wikipedia + Sofifa with
// Transfermarkt's structured per-team squad pages. TM's data is
// often the freshest (squad announcements appear within minutes)
// and exposes detailed positions, club, market value, and DOB in
// a clean tabular format.
//
// Used as cross-reference / fill-in:
//   - validate Wikipedia squad lists (TM tends to update faster)
//   - confirm DOB + club for player matching across sources
//   - back-up sub-position labels when Sofifa lookup fails
//
// One fetch per nation (`/verein/<id>` page). Self-throttled to
// ≤20 req/min via sleep between calls.

import * as cheerio from "cheerio"
import * as fs from "node:fs"
import * as path from "node:path"
import { fetchWithRetry, sleep, WC_2026_NATIONS, normalizePrimaryPosition, normalizeSubPosition, type Position, type SubPosition } from "./common"

const TM_BASE = "https://www.transfermarkt.com"

interface ScrapedTMPlayer {
  name: string
  nationalityCode: string
  jerseyNumber?: number
  primaryPosition: Position
  subPosition: SubPosition | null
  /** YYYY-MM-DD; TM's player rows expose age — we derive DOB from
   *  the title attribute or the linked profile page. */
  dateOfBirth?: string
  club?: string
  /** TM's "market value" in EUR — possibly useful as a tie-breaker
   *  for "is this player a starter or a fringe call-up". */
  marketValueEur?: number
}

function parseAgeOrDOB(text: string): string | undefined {
  // Cell often reads "Apr 5, 1992 (33)" or "5 Dec 1992 (33)"
  const m = text.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/)
  if (!m) return undefined
  const monthIdx = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"]
    .indexOf(m[2].slice(0, 3).toLowerCase())
  if (monthIdx < 0) return undefined
  const day = String(m[1]).padStart(2, "0")
  const month = String(monthIdx + 1).padStart(2, "0")
  return `${m[3]}-${month}-${day}`
}

function parseMarketValue(text: string): number | undefined {
  // TM formats: "€100.00m", "€500k", "€2.50m"
  const t = text.trim().replace(/€|\s/g, "")
  const num = parseFloat(t)
  if (Number.isNaN(num)) return undefined
  if (/m$/i.test(t)) return Math.round(num * 1_000_000)
  if (/k$/i.test(t)) return Math.round(num * 1_000)
  return Math.round(num)
}

async function scrapeNationTeam(transfermarktId: number, nationCode: string, nationName: string): Promise<ScrapedTMPlayer[]> {
  // TM's national team URL: tm.com/verein/<id>/startseite/verein/<id>
  // Their canonical national-team URL form is more reliable as
  // /<slug>/startseite/verein/<id>.
  const url = `${TM_BASE}/verein/startseite/verein/${transfermarktId}`
  console.log(`[transfermarkt] ${nationName} → ${url}`)
  let html: string
  try {
    html = await fetchWithRetry(url)
  } catch (err) {
    console.warn(`[transfermarkt] ${nationName} fetch failed: ${String(err)}`)
    return []
  }

  const $ = cheerio.load(html)
  const players: ScrapedTMPlayer[] = []

  // TM squad table — class "items" table with one row per player.
  // Columns vary by view but standard squad layout has:
  //   #, Player (image+name+specific position), DOB, Nationality,
  //   Height, Foot, Joined, Contract, Market Value
  $("table.items tbody > tr").each((_, row) => {
    const cells = $(row).find("td")
    if (cells.length < 4) return

    const numText = $(cells[0]).text().trim()
    const jerseyNumber = numText.match(/^\d+$/) ? Number(numText) : undefined

    // Player cell — TM nests name + sub-position inside an inline-table.
    const playerCell = $(cells[1])
    const name = playerCell.find("a.spielprofil_tooltip, a.hauptlink, td.hauptlink a").first().text().trim()
      || playerCell.find("a").first().text().trim()
    if (!name) return
    // Sub-position sits below the name in the same cell.
    const positionText = playerCell.find("td.posrela tr:nth-child(2) td").text().trim()
      || playerCell.find(".pos").text().trim()

    const primary = normalizePrimaryPosition(positionText) ?? "MID"
    const sub = normalizeSubPosition(positionText)

    // DOB cell index varies; scan the row for a date pattern.
    let dateOfBirth: string | undefined
    cells.each((_, c) => {
      if (dateOfBirth) return
      const t = $(c).text().trim()
      const dob = parseAgeOrDOB(t)
      if (dob) dateOfBirth = dob
    })

    // Market value — last cell, look for "€"
    const lastCell = $(cells[cells.length - 1]).text().trim()
    const marketValueEur = lastCell.startsWith("€") ? parseMarketValue(lastCell) : undefined

    players.push({
      name,
      nationalityCode: nationCode,
      jerseyNumber,
      primaryPosition: primary,
      subPosition: sub,
      dateOfBirth,
      marketValueEur,
    })
  })
  console.log(`[transfermarkt] ${nationName}: ${players.length} players`)
  return players
}

async function main() {
  const out: ScrapedTMPlayer[] = []
  for (const nation of WC_2026_NATIONS) {
    if (!nation.transfermarktId) {
      console.warn(`[transfermarkt] ${nation.name}: no transfermarktId set`)
      continue
    }
    const players = await scrapeNationTeam(nation.transfermarktId, nation.code, nation.name)
    out.push(...players)
    // ≤20 req/min = sleep 3s between nations
    await sleep(3_000)
  }

  const outDir = path.resolve(process.cwd(), "data-raw")
  fs.mkdirSync(outDir, { recursive: true })
  const outPath = path.join(outDir, "transfermarkt-squads.json")
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n")
  console.log(`[transfermarkt] wrote ${outPath} (${out.length} players)`)
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}

export { scrapeNationTeam, type ScrapedTMPlayer }
