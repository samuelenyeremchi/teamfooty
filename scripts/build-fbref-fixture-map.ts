#!/usr/bin/env tsx
// scripts/build-fbref-fixture-map.ts
//
// Builds the static API-Football → FBref fixture map used by the
// FBref scraper to resolve a finished match into its FBref slug.
//
// Reads:
//   - API_FOOTBALL_KEY env (operator must have signed up for the
//     paid tier before running this; free tier is OK for the few
//     calls this needs)
//   - FBref's WC schedule page at fbref.com/en/comps/1/schedule
//
// Match keys: (date YYYY-MM-DD, home team code, away team code).
// Both sources publish these; we cross-join by date + home/away.
//
// Output: src/data/fbref-fixture-map.json — array of:
//   { apiFootballId: "12345", fbrefSlug: "/en/matches/<hash>/Argentina-vs-France-2026-06-12-FIFA-World-Cup" }
//
// Run once before the WC kicks off; re-run if any fixture is
// rescheduled (rare). Operator-side script — not part of the
// runtime cron.

import * as cheerio from "cheerio"
import type { Element as DomElement } from "domhandler"
import * as fs from "node:fs"
import * as path from "node:path"

const API_BASE = "https://v3.football.api-sports.io"
const FBREF_SCHEDULE = "https://fbref.com/en/comps/1/schedule/FIFA-World-Cup-Scores-and-Fixtures"
const OUT_PATH = path.resolve(process.cwd(), "src/data/fbref-fixture-map.json")
const WC_LEAGUE_ID = 1
const WC_SEASON = 2026

interface ApiFixturesResponse {
  response: Array<{
    fixture: { id: number; date: string }
    teams: {
      home: { name: string; code?: string | null }
      away: { name: string; code?: string | null }
    }
  }>
}

interface FixtureMapEntry {
  apiFootballId: string
  fbrefSlug: string
}

function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase()
}

async function fetchApiFixtures(apiKey: string) {
  const res = await fetch(
    `${API_BASE}/fixtures?league=${WC_LEAGUE_ID}&season=${WC_SEASON}`,
    { headers: { "x-apisports-key": apiKey } },
  )
  if (!res.ok) throw new Error(`api-football fixtures ${res.status}`)
  return (await res.json()) as ApiFixturesResponse
}

async function fetchFbrefSchedule(): Promise<Map<string, string>> {
  // Returns map keyed by `${dateYYYYMMDD}|${homeNorm}|${awayNorm}` →
  // FBref slug (path component including the 8-char hash + slug).
  const res = await fetch(FBREF_SCHEDULE, {
    headers: {
      "User-Agent": "TeamFooty/0.1 (+https://teamfooty.vercel.app — fixture-map build)",
      Accept: "text/html",
    },
  })
  if (!res.ok) throw new Error(`fbref schedule ${res.status}`)
  const html = await res.text()
  const $ = cheerio.load(html)

  const map = new Map<string, string>()
  // FBref schedule table rows have data-stat columns: date, home_team,
  // score (with link to match report), away_team.
  $("table.stats_table tbody > tr").each((_, row: DomElement) => {
    const $r = $(row)
    if ($r.hasClass("thead")) return
    const date = $r.find("td[data-stat='date'] a").attr("href")?.split("/").pop()
      || $r.find("td[data-stat='date']").text().trim()
    const dateMatch = date?.match(/(\d{4})-(\d{2})-(\d{2})/)
    const dateKey = dateMatch ? `${dateMatch[1]}${dateMatch[2]}${dateMatch[3]}` : null
    if (!dateKey) return

    const home = $r.find("td[data-stat='home_team'] a").text().trim()
    const away = $r.find("td[data-stat='away_team'] a").text().trim()
    if (!home || !away) return

    const reportHref = $r.find("td[data-stat='score'] a, td[data-stat='match_report'] a").first().attr("href")
    if (!reportHref) return

    const key = `${dateKey}|${normalize(home)}|${normalize(away)}`
    map.set(key, reportHref)
  })
  return map
}

async function main() {
  const apiKey = process.env.API_FOOTBALL_KEY
  if (!apiKey) {
    console.error("API_FOOTBALL_KEY missing")
    process.exit(1)
  }

  console.log("fetching API-Football fixtures…")
  const api = await fetchApiFixtures(apiKey)
  console.log(`  ${api.response.length} API-Football fixtures`)

  console.log("fetching FBref schedule…")
  const fbref = await fetchFbrefSchedule()
  console.log(`  ${fbref.size} FBref schedule entries`)

  const out: FixtureMapEntry[] = []
  const unmatched: { apiId: number; date: string; home: string; away: string }[] = []
  for (const f of api.response) {
    const date = f.fixture.date.slice(0, 10).replace(/-/g, "")
    const home = normalize(f.teams.home.name)
    const away = normalize(f.teams.away.name)
    const key = `${date}|${home}|${away}`
    const slug = fbref.get(key)
    if (!slug) {
      unmatched.push({
        apiId: f.fixture.id,
        date: f.fixture.date.slice(0, 10),
        home: f.teams.home.name,
        away: f.teams.away.name,
      })
      continue
    }
    out.push({ apiFootballId: String(f.fixture.id), fbrefSlug: slug })
  }

  fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2) + "\n")
  console.log(`\n${out.length} matched → ${OUT_PATH}`)
  if (unmatched.length > 0) {
    console.warn(`${unmatched.length} unmatched fixtures:`)
    for (const u of unmatched.slice(0, 20)) {
      console.warn(`  ${u.date} ${u.home} vs ${u.away} (api ${u.apiId})`)
    }
    console.warn(`  …investigate name/date drift between sources`)
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
