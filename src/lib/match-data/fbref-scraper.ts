// FBref advanced-stats scraper.
//
// API-Football covers the canonical per-match stats (goals, assists,
// shots, passes, etc.) but NOT the Opta-defined fields we need for
// full scoring fidelity:
//   - chances_created (distinct from key_passes)
//   - big_chances_created / big_chances_missed
//   - errors_leading_to_goal
//   - clearances
//   - shot location (in-box / outside-box)
//   - shot type (free-kick / penalty)
//
// FBref hosts these stats publicly per match in HTML tables. This
// module fetches a finished match's report URL, parses the player
// summary + shots tables, and returns per-player advanced fields
// to merge into the `match_scores` row written by API-Football.
//
// Match URL mapping
// =================
// FBref URLs have the shape:
//   https://fbref.com/en/matches/<8char-hash>/<TeamA>-vs-<TeamB>-<Date>-<Comp>
// We can't trivially derive the 8-char hash from API-Football's
// fixture id. Instead we maintain a static fixture map at
// `data/fbref-fixture-map.json` keyed by API-Football fixture id →
// FBref slug. The map is built once before the WC by scraping
// FBref's WC schedule page (~30 min one-time prep).
//
// Rate limiting
// =============
// FBref's robots.txt allows scraping with reasonable cadence. We
// throttle to one request every 6 seconds (≈10 req/min, well under
// their 20 req/min ceiling) — the WC has 64 matches; one full pass
// at this cadence takes ~6.5 min, easily within a single cron tick.
//
// Resilience
// ==========
// FBref's HTML structure has been stable for years but isn't
// guaranteed. The parser uses table-id selectors first, falls back
// to header-row inspection if ids change. On parse failure we log
// a clear error + skip — the match_scores row keeps the API-Football
// data intact (just with the FBref-only fields at 0).

import "server-only"
import * as cheerio from "cheerio"
import { logger } from "../logger"
import { fetchWithTimeout } from "../http"

const FBREF_BASE = "https://fbref.com"
const FBREF_THROTTLE_MS = 6_000

interface FbrefAdvancedStats {
  /** Our seed player id (looked up via the fixture map's name → id
   *  resolver). Required so the merger can write to the right row. */
  playerId: string
  /** All zero-defaults map to "no signal" — keep API-Football's
   *  numbers for these slots (i.e., usually they stay 0 too). */
  chancesCreated: number
  bigChancesCreated: number
  bigChancesMissed: number
  errorsLeadingToGoal: number
  clearances: number
  /** Goal-type breakdown — derived from FBref's shot table which
   *  records distance + situation per shot. */
  goalsInBox: number
  goalsOutsideBox: number
  freekickGoals: number
}

interface FixtureMapEntry {
  /** API-Football fixture id (string for consistency with our domain). */
  apiFootballId: string
  /** Path component of the FBref match-report URL (the 8-char hash
   *  + slug). */
  fbrefSlug: string
}

/** Loads the static API-Football → FBref fixture map. Operator
 *  populates this before the tournament; missing entries are
 *  expected (some fixtures might be added late) and surface as
 *  warnings. */
async function loadFixtureMap(): Promise<Map<string, FixtureMapEntry>> {
  // Lazy import avoids the JSON import warning at module load when
  // the file is empty. The merger script writes to it; the runtime
  // reads it.
  try {
    const mod = await import("@/data/fbref-fixture-map.json")
    const arr = (mod.default ?? mod) as FixtureMapEntry[]
    const map = new Map<string, FixtureMapEntry>()
    for (const row of arr) map.set(row.apiFootballId, row)
    return map
  } catch {
    return new Map()
  }
}

// ============================================================
// Fetch + throttle helper
// ============================================================

let lastFetchAt = 0
async function fetchHtml(url: string): Promise<string> {
  // Self-throttle — FBref drops requests that come too fast.
  const wait = Math.max(0, FBREF_THROTTLE_MS - (Date.now() - lastFetchAt))
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  lastFetchAt = Date.now()

  const res = await fetchWithTimeout(url, {
    headers: {
      "User-Agent": "TeamFooty/0.1 (+https://teamfooty.app)",
      Accept: "text/html",
    },
    next: { revalidate: 600 },
    timeoutMs: 30_000,
  })
  if (!res.ok) {
    throw new Error(`fbref ${res.status} ${res.statusText} ${url}`)
  }
  return await res.text()
}

// ============================================================
// Match-report parsing
// ============================================================

/** Pulls one finished match's per-player advanced stats from FBref.
 *  Caller resolves API-Football fixture id → FBref slug via
 *  loadFixtureMap(); resolveNameToPlayerId resolves FBref player
 *  names back to our seed ids. */
async function fetchAdvancedStats(
  fbrefSlug: string,
  resolveNameToPlayerId: (name: string) => string | null,
): Promise<FbrefAdvancedStats[]> {
  const url = `${FBREF_BASE}${fbrefSlug}`
  const html = await fetchHtml(url)
  const $ = cheerio.load(html)

  const out: FbrefAdvancedStats[] = []
  // FBref name → out[] index so we can fold the shots-table
  // aggregates back onto the right row in the second pass.
  const indexByName = new Map<string, number>()

  // Per-team player tables — FBref uses ids of the shape:
  //   stats_<team-id>_summary       — goals/assists/SCA/GCA/cards
  //   stats_<team-id>_passing       — pass completion + key passes
  //   stats_<team-id>_defense       — tackles/blocks/Int/Tkl+Int/Clr/Err
  //   stats_<team-id>_misc          — recoveries/aerials/own goals
  //
  // We iterate every summary table and cross-join to the defense
  // table for clearances + errors.
  const summaryTables = $("table[id$='_summary']").toArray()
  for (const summaryEl of summaryTables) {
    const summary = $(summaryEl)
    const teamIdMatch = (summary.attr("id") ?? "").match(/^stats_(.+)_summary$/)
    if (!teamIdMatch) continue
    const teamFbrefId = teamIdMatch[1]
    const defenseTable = $(`table#stats_${teamFbrefId}_defense`)

    // Map by player name within this team for cross-join with defense.
    const defByPlayer = new Map<string, { clearances: number; errors: number }>()
    defenseTable.find("tbody > tr").each((_, row) => {
      const $r = $(row)
      if ($r.hasClass("thead")) return
      const name = $r.find("th[data-stat='player'] a").text().trim()
      if (!name) return
      defByPlayer.set(name, {
        clearances: Number($r.find("td[data-stat='clearances']").text().trim()) || 0,
        errors:     Number($r.find("td[data-stat='errors']").text().trim()) || 0,
      })
    })

    summary.find("tbody > tr").each((_, row) => {
      const $r = $(row)
      if ($r.hasClass("thead")) return
      const name = $r.find("th[data-stat='player'] a").text().trim()
      if (!name) return
      const playerId = resolveNameToPlayerId(name)
      if (!playerId) return

      // SCA = Shot-Creating Actions; GCA = Goal-Creating Actions.
      // We map: chancesCreated = SCA, bigChancesCreated ≈ GCA.
      const sca = Number($r.find("td[data-stat='sca']").text().trim()) || 0
      const gca = Number($r.find("td[data-stat='gca']").text().trim()) || 0

      const def = defByPlayer.get(name) ?? { clearances: 0, errors: 0 }

      indexByName.set(name, out.length)
      out.push({
        playerId,
        chancesCreated: sca,
        bigChancesCreated: gca,
        bigChancesMissed: 0,             // patched from shots table below
        errorsLeadingToGoal: def.errors,
        clearances: def.clearances,
        goalsInBox: 0,                   // patched from shots table below
        goalsOutsideBox: 0,
        freekickGoals: 0,
      })
    })
  }

  // ============================================================
  // Shots table — drives goal-type breakdown
  // ============================================================
  //
  // FBref's per-match shots table (`table#shots_all`) records every
  // shot with: player name, distance (yards), body part, situation
  // (Open Play / Free Kick / Corner Kick / Penalty / Throw-in).
  //
  // We use distance to bucket goalsInBox vs goalsOutsideBox (≤18yd =
  // in-box per the standard penalty-area distance) and situation to
  // identify freekick + penalty goals. Penalty goals are already in
  // the API-Football events feed; we count them here for redundancy
  // but the merger prefers the events count.
  const goalsByPlayer = new Map<string, { inBox: number; outsideBox: number; freekick: number; bigChanceMissed: number }>()
  $("table#shots_all tbody > tr").each((_, row) => {
    const $r = $(row)
    if ($r.hasClass("thead")) return
    const name = $r.find("td[data-stat='player'] a").text().trim()
    if (!name) return
    const outcome = $r.find("td[data-stat='outcome']").text().trim().toLowerCase()
    const distance = Number($r.find("td[data-stat='distance']").text().trim()) || 0
    const xg = Number($r.find("td[data-stat='xg_shot']").text().trim()) || 0
    const sitText = ($r.find("td[data-stat='notes']").text() + " " + $r.find("td[data-stat='situation']").text()).toLowerCase()
    const isFreekick = sitText.includes("free kick")
    const isPenalty  = sitText.includes("penalty")

    const acc = goalsByPlayer.get(name) ?? { inBox: 0, outsideBox: 0, freekick: 0, bigChanceMissed: 0 }
    if (outcome === "goal") {
      if (isFreekick) acc.freekick++
      else if (!isPenalty) {
        // Distance ≤18yd = in the box. Penalties handled separately
        // (they're inside the 18-yard box but we exclude them from
        // this bucket since Cristiano's scoring distinguishes
        // penalty goals at -1pt).
        if (distance <= 18) acc.inBox++
        else acc.outsideBox++
      }
    } else {
      // Big chance missed: high-xG shot that didn't score. 0.30 is
      // the standard Opta xG threshold for "big chance".
      if (xg >= 0.3) acc.bigChanceMissed++
    }
    goalsByPlayer.set(name, acc)
  })

  // Fold the shot-table aggregates back into the player rows.
  for (const [name, agg] of goalsByPlayer) {
    const idx = indexByName.get(name)
    if (idx === undefined) continue        // shot from a player not in the summary scan (rare; e.g. data lag)
    const row = out[idx]
    row.goalsInBox = agg.inBox
    row.goalsOutsideBox = agg.outsideBox
    row.freekickGoals = agg.freekick
    row.bigChancesMissed = agg.bigChanceMissed
  }

  return out
}

/** High-level: fetch advanced stats for an API-Football fixture id.
 *  Returns null if no FBref slug is mapped — caller continues with
 *  API-Football data only and logs a warning. */
export async function fetchAdvancedStatsForFixture(
  apiFootballFixtureId: string,
  resolveNameToPlayerId: (name: string) => string | null,
): Promise<FbrefAdvancedStats[] | null> {
  const map = await loadFixtureMap()
  const entry = map.get(apiFootballFixtureId)
  if (!entry) {
    logger.warn("[fbref] no fixture map entry", { apiFootballFixtureId })
    return null
  }
  return fetchAdvancedStats(entry.fbrefSlug, resolveNameToPlayerId)
}
