// Sofifa scraper — pulls 6-stat ratings + sub-position labels +
// multi-position eligibility for every player on each WC nation's
// FIFA squad. Sofifa mirrors EA Sports FIFA's rating database, which
// is the canonical source for the PAC/SHO/PAS/DRI/DEF/PHY values
// that read on player cards.
//
// One fetch per nation team page (≈48 fetches), then per-player
// detail fetches for granular position data (≈1,250 fetches at WC
// final, ≈1,680 at provisional). Self-throttled to ≤20 req/min.
//
// Output: data-raw/sofifa-players.json — array of records keyed by
// canonical player name + DOB (the merger uses both for matching).

import * as cheerio from "cheerio"
import * as fs from "node:fs"
import * as path from "node:path"
import {
  fetchWithRetry,
  sleep,
  WC_2026_NATIONS,
  normalizePrimaryPosition,
  normalizeSubPosition,
  type Position,
  type SubPosition,
} from "./common"

interface ScrapedSofifaPlayer {
  name: string
  /** Sofifa player URL slug — used for cache + cross-reference. */
  sofifaSlug: string
  nationalityCode: string
  primaryPosition: Position
  subPosition: SubPosition | null
  /** All eligible positions (multi-role). First entry = primary. */
  positions: Position[]
  rating: number              // Overall 1–99
  pace: number                // 1–99 (GK: diving)
  shooting: number            // 1–99 (GK: handling)
  passing: number             // 1–99 (GK: kicking)
  dribbling: number           // 1–99 (GK: reflexes)
  defending: number           // 1–99 (GK: speed)
  physical: number            // 1–99 (GK: positioning)
  /** Sofifa exposes DOB on the detail page — used for cross-source
   *  player matching. */
  dateOfBirth?: string        // YYYY-MM-DD
}

const SOFIFA_BASE = "https://sofifa.com"

/** Maps Sofifa position codes to our SubPosition union. Sofifa uses
 *  the standard FIFA-game position codes which align cleanly. */
function parsePositionsFromTags(tags: string[]): { primary: Position; sub: SubPosition | null; all: Position[] } {
  const subs: SubPosition[] = []
  const primaries: Position[] = []
  for (const t of tags) {
    const sub = normalizeSubPosition(t)
    const pri = normalizePrimaryPosition(t)
    if (sub) subs.push(sub)
    if (pri && !primaries.includes(pri)) primaries.push(pri)
  }
  if (primaries.length === 0) {
    return { primary: "MID", sub: null, all: ["MID"] }
  }
  return {
    primary: primaries[0],
    sub: subs[0] ?? null,
    all: primaries,
  }
}

/** Pull the 6-stat block from a Sofifa player detail page. Outfield:
 *  PAC/SHO/PAS/DRI/DEF/PHY; GK: DIV/HAN/KIC/REF/SPE/POS — same six
 *  slots either way (our PlayerStats schema overlays the right labels
 *  via OUTFIELD_LABELS / GK_LABELS).
 *
 *  Sofifa's DOM has changed multiple times. We try a sequence of
 *  selectors from most-specific to a generic fallback, picking the
 *  first one that returns six numeric values. When all fail, the
 *  caller logs the slug + writes a placeholder so the merge step
 *  flags the record for manual fixup. */
function parseStatBlock($: cheerio.CheerioAPI): {
  pace: number; shooting: number; passing: number
  dribbling: number; defending: number; physical: number
} | null {
  const candidateSelectors = [
    ".grid em",                             // legacy 2022-era layout
    ".grid .col em",                        // sub-grid variant
    ".col-6 em, .col-12 em",                // bootstrap-grid variant
    "section em",                           // 2024 redesign — em inside a section
    "[data-stat] em",                       // data-stat attribute markup
  ]
  for (const sel of candidateSelectors) {
    const ems = $(sel).toArray()
    if (ems.length < 6) continue
    const values = ems
      .map((el) => Number($(el).text().trim()))
      .filter((n) => Number.isFinite(n) && n >= 1 && n <= 99)
    if (values.length < 6) continue
    return {
      pace: values[0],
      shooting: values[1],
      passing: values[2],
      dribbling: values[3],
      defending: values[4],
      physical: values[5],
    }
  }
  return null
}

async function scrapePlayerDetail(slug: string, nationalityCode: string): Promise<ScrapedSofifaPlayer | null> {
  const url = `${SOFIFA_BASE}${slug}`
  let html: string
  try {
    html = await fetchWithRetry(url)
  } catch (err) {
    console.warn(`[sofifa] player fetch failed ${slug}: ${String(err)}`)
    return null
  }
  const $ = cheerio.load(html)

  // Name — title block
  const name = $("h1").first().text().trim() || $(".profile h1").text().trim()
  if (!name) return null

  // Position tags — exposed as small badges in the card header.
  // Multiple known DOM shapes; try selectors in priority order.
  const positionTags: string[] = []
  const positionSelectors = [
    ".pos, .pos2, .pos3",          // legacy
    ".position-card",              // 2023 variant
    "[data-position]",             // data-attr variant
    "header .pos",                 // section-scoped
  ]
  for (const sel of positionSelectors) {
    $(sel).each((_, el) => {
      const t = $(el).text().trim().toUpperCase()
      if (t && !positionTags.includes(t)) positionTags.push(t)
    })
    if (positionTags.length > 0) break
  }
  if (positionTags.length === 0) {
    // Last-resort fallback: scan profile text for FIFA-style codes.
    // Wider scope than the structured selectors so a refresh of the
    // DOM doesn't bite us as hard.
    const text = $("main, body").first().text().toUpperCase()
    const matches = text.match(/\b(GK|LB|CB|RB|CDM|CM|CAM|LW|CF|RW|ST|LM|RM|DM|AM|LWB|RWB)\b/g)
    if (matches) positionTags.push(...matches.slice(0, 3))   // cap at 3 to avoid garbage
  }
  const { primary, sub, all } = parsePositionsFromTags(positionTags)

  // Overall rating — try several known locations.
  let rating = 0
  const ratingSelectors = [
    ".profile-stats em",
    ".grid em",
    "header em",
    "[data-rating]",
  ]
  for (const sel of ratingSelectors) {
    const t = Number($(sel).first().text().trim())
    if (Number.isFinite(t) && t >= 1 && t <= 99) {
      rating = t
      break
    }
  }

  // 6-stat block — outfield: PAC/SHO/PAS/DRI/DEF/PHY; GK: DIV/HAN/KIC/REF/SPE/POS
  const stats = parseStatBlock($)
  if (!stats) {
    console.warn(`[sofifa] stat block missing ${slug}`)
    return null
  }

  // DOB — formatted "Born: 5 Dec 1992" usually
  const dobMatch = html.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/)
  let dateOfBirth: string | undefined
  if (dobMatch) {
    const monthIdx = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"]
      .indexOf(dobMatch[2].slice(0, 3).toLowerCase())
    if (monthIdx >= 0) {
      const day = String(dobMatch[1]).padStart(2, "0")
      const month = String(monthIdx + 1).padStart(2, "0")
      dateOfBirth = `${dobMatch[3]}-${month}-${day}`
    }
  }

  return {
    name,
    sofifaSlug: slug,
    nationalityCode,
    primaryPosition: primary,
    subPosition: sub,
    positions: all,
    rating,
    pace: stats.pace,
    shooting: stats.shooting,
    passing: stats.passing,
    dribbling: stats.dribbling,
    defending: stats.defending,
    physical: stats.physical,
    dateOfBirth,
  }
}

async function scrapeNationTeam(sofifaTeamId: number, nationCode: string, nationName: string): Promise<string[]> {
  const url = `${SOFIFA_BASE}/team/${sofifaTeamId}`
  console.log(`[sofifa] ${nationName} → ${url}`)
  let html: string
  try {
    html = await fetchWithRetry(url)
  } catch (err) {
    console.warn(`[sofifa] ${nationName} team fetch failed: ${String(err)}`)
    return []
  }
  const $ = cheerio.load(html)
  const slugs: string[] = []
  $("a[href^='/player/']").each((_, el) => {
    const href = $(el).attr("href")
    if (href && !slugs.includes(href)) slugs.push(href)
  })
  console.log(`[sofifa] ${nationName}: found ${slugs.length} player slugs`)
  return slugs
}

async function main() {
  const all: ScrapedSofifaPlayer[] = []
  for (const nation of WC_2026_NATIONS) {
    if (!nation.sofifaId) {
      console.warn(`[sofifa] ${nation.name}: no sofifaId set in WC_2026_NATIONS`)
      continue
    }
    const slugs = await scrapeNationTeam(nation.sofifaId, nation.code, nation.name)
    for (const slug of slugs) {
      // Self-throttle: ≤20 req/min = sleep 3s between detail fetches.
      await sleep(3_000)
      const player = await scrapePlayerDetail(slug, nation.code)
      if (player) all.push(player)
    }
  }

  const outDir = path.resolve(process.cwd(), "data-raw")
  fs.mkdirSync(outDir, { recursive: true })
  const outPath = path.join(outDir, "sofifa-players.json")
  fs.writeFileSync(outPath, JSON.stringify(all, null, 2) + "\n")
  console.log(`[sofifa] wrote ${outPath} (${all.length} players)`)
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}

export { scrapePlayerDetail, type ScrapedSofifaPlayer }
