#!/usr/bin/env tsx
// scripts/enrich-from-sofifa-browser.ts
//
// Sofifa via Playwright — bypasses the Cloudflare 403 that hits raw
// node-fetch. Why: Cloudflare's bot management fingerprints the TLS
// handshake (JA3) + HTTP/2 frames + missing browser headers + JS
// challenge. Node's fetch fails on all four. Playwright drives real
// Chromium which passes the challenge because it IS a real browser.
//
// Trade-off: slower (~5 s per page incl. page-load wait) but for a
// one-time pre-WC operator scrape it's fine. ~48 nations × ~25
// players × 5 s ≈ 100 minutes. Run overnight or in a background tab.
//
// Setup (one-time):
//   npm install --save-dev playwright
//   npx playwright install chromium
//
// Run:
//   npm run enrich:sofifa-browser
//   npm run enrich:sofifa-browser -- --dry-run
//   npm run enrich:sofifa-browser -- --nations BR,AR,FR  # subset
//
// Output: src/data/wc26-provisional.json updated in-place.
//         data-raw/sofifa-browser-report.json with diagnostics.

import * as fs from "node:fs"
import * as path from "node:path"
import * as cheerio from "cheerio"
import { chromium, type Browser, type Page } from "playwright"
import { WC_2026_NATIONS, normalizeName } from "./scrape/common"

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
  positions?: Position[]
  rank: PlayerRank
  rating: number
  stats: PlayerStats
  apiFootballId?: number
  jerseyNumber?: number
  sofifaEnriched?: boolean
}

const SEED_PATH = path.resolve(process.cwd(), "src/data/wc26-provisional.json")
const REPORT_PATH = path.resolve(process.cwd(), "data-raw/sofifa-browser-report.json")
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

interface ScrapedPlayer {
  name: string
  rating: number
  stats: PlayerStats
}

/** Pull the 6 stat values from a sofifa player detail page. Sofifa's
 *  DOM has shifted across versions; we try a sequence of selectors. */
function parseStatBlock($: cheerio.CheerioAPI): PlayerStats | null {
  const candidates = [
    // Modern (2024+ redesign): each stat in a labeled card with the
    // numeric value in <em> or <span> inside a known wrapper.
    ".grid em",
    ".grid .col em",
    ".col-6 em, .col-12 em",
    "section em",
    "[data-stat] em",
    // 2025+ layout — stats inside .bp3-progress-bar siblings
    "[role='progressbar'] em",
    ".progress em",
    // Generic fallback — any em with a 1-99 number, take first 6
    "em",
  ]
  for (const sel of candidates) {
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

/** Try multiple selector paths for the overall rating. Modern sofifa
 *  often renders it as a big numeric badge near the player name. */
function parseRating($: cheerio.CheerioAPI): number {
  const candidates = [
    ".profile-stats em",
    ".grid em",
    "header em",
    "[data-rating]",
    "[data-overall]",
    // 2025 redesign — "OVA" label appears next to a big number
    "em.bp3-tag",
    "span.bp3-tag",
    // First number 60-99 in body text — last-resort regex on body
  ]
  for (const sel of candidates) {
    const t = Number($(sel).first().text().trim())
    if (Number.isFinite(t) && t >= 30 && t <= 99) return t
  }
  // Regex fallback — find first standalone 60-99 near "OVA"
  const text = $("body").text()
  const m = text.match(/(\d{2})\s*OVA/) || text.match(/OVA\s*(\d{2})/)
  if (m) {
    const n = Number(m[1])
    if (n >= 30 && n <= 99) return n
  }
  return 0
}

async function dumpDebugHtml(page: Page, html: string, slug: string): Promise<void> {
  const debugDir = path.resolve(process.cwd(), "data-raw")
  fs.mkdirSync(debugDir, { recursive: true })
  const filename = `sofifa-debug-${slug.replace(/\//g, "_")}.html`
  fs.writeFileSync(path.join(debugDir, filename), html)
  console.log(`    [debug] saved page HTML → data-raw/${filename}`)
  const $ = cheerio.load(html)
  console.log(`    [debug] title: "${$("title").text().trim()}"`)
  console.log(`    [debug] h1: "${$("h1").first().text().trim()}"`)
  console.log(`    [debug] em count: ${$("em").length}`)
  console.log(`    [debug] em texts: ${$("em").map((_, el) => $(el).text().trim()).get().slice(0, 12).join(" | ")}`)
  console.log(`    [debug] page URL: ${page.url()}`)
}

async function fetchHtml(page: Page, url: string, attempts = 3, verbose = false): Promise<string | null> {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 })
      // Sofifa puts a Cloudflare challenge on first hit per session;
      // networkidle catches it settling. Bounded so we don't hang
      // forever on edge timeouts.
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {})
      const html = await page.content()
      const status = response?.status() ?? 0
      const finalUrl = page.url()
      const title = await page.title()
      const isChallenge = html.includes("Just a moment") || title.toLowerCase().includes("just a moment") || title.toLowerCase().includes("attention required")

      if (verbose || i === attempts - 1) {
        console.log(`    [fetch] try ${i + 1} status=${status} len=${html.length} title="${title.slice(0, 50)}" url=${finalUrl}`)
        if (isChallenge) console.log(`    [fetch]   → Cloudflare challenge detected`)
      }

      if (html.length > 5_000 && !isChallenge && status !== 404) return html
      await page.waitForTimeout(5_000) // Cloudflare JS challenge takes 2-5s
    } catch (err) {
      console.log(`    [fetch] try ${i + 1} threw: ${String(err).slice(0, 80)}`)
      await page.waitForTimeout(2_000)
    }
  }
  return null
}

async function scrapePlayerDetail(page: Page, slug: string, debug = false): Promise<ScrapedPlayer | null> {
  const url = `${SOFIFA_BASE}${slug}`
  const html = await fetchHtml(page, url)
  if (!html) return null
  const $ = cheerio.load(html)

  const name = $("h1").first().text().trim()
  if (!name) return null

  const rating = parseRating($)
  const stats = parseStatBlock($)

  // Debug-dump on the first failure per run so we can update selectors
  // without playing a guessing game with sofifa's redesigns.
  if (debug && (rating === 0 || !stats)) {
    await dumpDebugHtml(page, html, slug)
  }

  if (!stats) return null
  return { name, rating, stats }
}

async function scrapeTeamSlugs(page: Page, sofifaTeamId: number, debug = false): Promise<string[]> {
  // Try canonical URL with trailing slash first — sofifa serves a
  // 404 or thin page on the bare /team/<id> form on some routes.
  const url = `${SOFIFA_BASE}/team/${sofifaTeamId}/`
  const html = await fetchHtml(page, url, 3, debug)
  if (!html) {
    console.log(`    [team] fetchHtml returned null after retries`)
    return []
  }
  const $ = cheerio.load(html)
  const slugs: string[] = []
  $("a[href^='/player/']").each((_, el) => {
    const href = $(el).attr("href")
    if (href && !slugs.includes(href)) slugs.push(href)
  })
  if (slugs.length === 0 && debug) {
    await dumpDebugHtml(page, html, `team-${sofifaTeamId}`)
  }
  return slugs
}

/** Visit sofifa's homepage so Cloudflare's challenge cookies get
 *  set on the browser context. Subsequent navigations re-use the
 *  cleared session, so the team + player pages don't each have to
 *  pass the challenge from scratch. */
async function warmupSession(page: Page): Promise<void> {
  console.log("Warming up sofifa session…")
  try {
    await page.goto(SOFIFA_BASE, { waitUntil: "domcontentloaded", timeout: 30_000 })
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {})
    // Sofifa's challenge JS can take 2-5 seconds to complete after
    // network goes idle — bonus wait so the cf_clearance cookie is set.
    await page.waitForTimeout(5_000)
    const title = await page.title()
    console.log(`  homepage title: "${title}"`)
    if (title.toLowerCase().includes("just a moment") || title.toLowerCase().includes("attention required")) {
      console.log("  ⚠ Cloudflare challenge still active — script may struggle")
    }
  } catch (err) {
    console.log(`  warmup failed: ${String(err).slice(0, 80)}`)
  }
}

async function main() {
  const dryRun = process.argv.includes("--dry-run")
  const nationsArgIdx = process.argv.indexOf("--nations")
  const nationsFilter = nationsArgIdx > 0
    ? new Set(process.argv[nationsArgIdx + 1].split(",").map((s) => s.toUpperCase()))
    : null

  if (!fs.existsSync(SEED_PATH)) {
    console.error(`seed missing: ${SEED_PATH}\nRun \`npm run seed:api-football\` first.`)
    process.exit(1)
  }
  const seed = JSON.parse(fs.readFileSync(SEED_PATH, "utf-8")) as Player[]
  if (!Array.isArray(seed) || seed.length === 0) {
    console.error("seed empty — run `npm run seed:api-football` first.")
    process.exit(1)
  }

  const byFullName = new Map<string, Player>()
  const byLastToken = new Map<string, Player[]>()
  for (const p of seed) {
    byFullName.set(`${p.nationalityCode}|${normalizeName(p.name)}`, p)
    const key = `${p.nationalityCode}|${lastToken(p.name)}`
    const list = byLastToken.get(key) ?? []
    list.push(p)
    byLastToken.set(key, list)
  }

  console.log("Launching Chromium…")
  let browser: Browser | null = null
  try {
    browser = await chromium.launch({ headless: true })
  } catch (err) {
    console.error(`Failed to launch Chromium: ${err}`)
    console.error(`If first run: \`npx playwright install chromium\` to download the browser binary.`)
    process.exit(1)
  }
  const context = await browser.newContext({
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    viewport: { width: 1280, height: 800 },
    locale: "en-US",
  })
  const page = await context.newPage()
  await warmupSession(page)

  let enriched = 0
  let unmatched = 0
  let debugDumped = false  // dump only the FIRST failure so we don't spam disk
  const unmatchedRows: { nation: string; sofifaName: string; reason: string }[] = []
  const sofifaSkipped: string[] = []

  for (const nation of WC_2026_NATIONS) {
    if (nationsFilter && !nationsFilter.has(nation.code)) continue
    if (!nation.sofifaId) {
      sofifaSkipped.push(nation.name)
      continue
    }
    console.log(`\n[${nation.code}] ${nation.name}`)
    const slugs = await scrapeTeamSlugs(page, nation.sofifaId, !debugDumped)
    console.log(`  team page → ${slugs.length} slugs`)
    if (slugs.length === 0) {
      if (!debugDumped) debugDumped = true   // don't dump every nation's empty page
      continue
    }

    for (const slug of slugs) {
      const detail = await scrapePlayerDetail(page, slug, !debugDumped)
      if (!debugDumped && detail && detail.rating === 0) debugDumped = true
      if (!detail) {
        console.log(`    detail miss ${slug}`)
        if (!debugDumped) debugDumped = true   // mark so we don't keep dumping
        continue
      }

      const fullKey = `${nation.code}|${normalizeName(detail.name)}`
      let target = byFullName.get(fullKey)
      if (!target) {
        const lastKey = `${nation.code}|${lastToken(detail.name)}`
        const candidates = byLastToken.get(lastKey) ?? []
        if (candidates.length === 1) target = candidates[0]
        else if (candidates.length > 1) {
          unmatchedRows.push({ nation: nation.code, sofifaName: detail.name, reason: `${candidates.length} last-name candidates` })
          unmatched++
          continue
        }
      }
      if (!target) {
        unmatchedRows.push({ nation: nation.code, sofifaName: detail.name, reason: "no seed match" })
        unmatched++
        continue
      }

      target.rating = detail.rating || target.rating
      target.rank = ratingToRank(target.rating)
      target.stats = detail.stats
      target.sofifaEnriched = true
      enriched++
      console.log(`    ✓ ${detail.name.padEnd(28)} → ${detail.rating}`)

      // Save progress every 25 players so a mid-run failure doesn't
      // lose everything. Writes are atomic at the JSON level.
      if (!dryRun && enriched % 25 === 0) {
        fs.writeFileSync(SEED_PATH, JSON.stringify(seed, null, 2) + "\n")
      }
    }
  }

  await browser.close()

  console.log(`\n=== SUMMARY ===`)
  console.log(`Enriched:        ${enriched}`)
  console.log(`Unmatched:       ${unmatched}`)
  console.log(`Sofifa-skipped:  ${sofifaSkipped.length} nations`)

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true })
  fs.writeFileSync(REPORT_PATH, JSON.stringify({ enriched, unmatched, sofifaSkipped, unmatchedRows }, null, 2) + "\n")
  console.log(`Report: ${REPORT_PATH}`)

  if (dryRun) {
    console.log("\n--dry-run: not writing final seed file")
    return
  }
  fs.writeFileSync(SEED_PATH, JSON.stringify(seed, null, 2) + "\n")
  console.log(`Wrote ${SEED_PATH}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
