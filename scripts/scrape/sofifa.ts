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

/** Pull the 6-stat block from a Sofifa player detail page. The
 *  outfield card uses PAC/SHO/PAS/DRI/DEF/PHY; the GK card uses
 *  DIV/HAN/KIC/REF/SPE/POS in the same six slots. We treat them
 *  positionally to match our existing PlayerStats schema (which
 *  already has GK alt-labels via OUTFIELD_LABELS / GK_LABELS). */
function parseStatBlock($: cheerio.CheerioAPI): {
  pace: number; shooting: number; passing: number
  dribbling: number; defending: number; physical: number
} | null {
  // Sofifa stat block: <em>{value}</em> followed by label spans.
  // Order is consistent across player types: 1=PAC/DIV, 2=SHO/HAN,
  // 3=PAS/KIC, 4=DRI/REF, 5=DEF/SPE, 6=PHY/POS.
  const ems = $(".grid em").toArray()
  if (ems.length < 6) return null
  const v = (i: number) => Number($(ems[i]).text().trim()) || 0
  return {
    pace: v(0),
    shooting: v(1),
    passing: v(2),
    dribbling: v(3),
    defending: v(4),
    physical: v(5),
  }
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
  // Sofifa lists them as comma-separated text inside the position
  // info row. The DOM evolves; we try a few selectors.
  const positionTags: string[] = []
  $(".pos, .pos2, .pos3, .position-card").each((_, el) => {
    const t = $(el).text().trim().toUpperCase()
    if (t) positionTags.push(t)
  })
  if (positionTags.length === 0) {
    // Fallback: scan the player profile text for FIFA-style codes.
    $(".profile p, .info p").each((_, el) => {
      const text = $(el).text().toUpperCase()
      const matches = text.match(/\b(GK|LB|CB|RB|CDM|CM|CAM|LW|CF|RW|ST|LM|RM|DM|AM|LWB|RWB)\b/g)
      if (matches) positionTags.push(...matches)
    })
  }
  const { primary, sub, all } = parsePositionsFromTags(positionTags)

  // Overall rating — sofifa renders it in a coloured pill near the top.
  const ratingText = $(".grid em").first().closest(".grid").parent().find("em").first().text().trim()
  const rating = Number(ratingText) || 0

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
