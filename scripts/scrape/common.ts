// Shared scraper utilities — HTTP fetch with retry/backoff, name
// normalisation, and the canonical 48-nation WC 2026 list with their
// ISO codes, FIFA TLAs, and Wikipedia/Sofifa/Transfermarkt slugs.
//
// All scrapers run from the repo root via `npx tsx scripts/...`. They
// don't run in production — they're operator-side data prep that
// produces JSON seeds checked into `src/data/`.

export interface FetchOptions {
  /** User-Agent string. Wikipedia + Transfermarkt + Sofifa all
   *  require a non-default UA; default node fetch returns 403/429. */
  userAgent?: string
  /** Per-request timeout, ms. Defaults to 30s. */
  timeoutMs?: number
  /** Number of retry attempts on transient failures (5xx, network). */
  retries?: number
  /** Backoff multiplier between retries, ms. Default 1000 (so:
   *  1s, 2s, 4s, 8s — exponential). */
  backoffMs?: number
}

const DEFAULT_UA =
  "TeamFooty/0.1 (+https://teamfooty.vercel.app — fantasy football data prep)"

/**
 * Fetches a URL with retry/backoff. Throws on non-2xx after retries
 * exhausted. Honour rate limits — call sites should rate-limit
 * themselves to ≤20 req/min (sleep 3s between calls).
 */
export async function fetchWithRetry(url: string, opts: FetchOptions = {}): Promise<string> {
  const {
    userAgent = DEFAULT_UA,
    timeoutMs = 30_000,
    retries = 3,
    backoffMs = 1_000,
  } = opts

  let lastErr: unknown = null
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      const wait = backoffMs * Math.pow(2, attempt - 1)
      await sleep(wait)
    }
    try {
      const ctrl = new AbortController()
      const timeout = setTimeout(() => ctrl.abort(), timeoutMs)
      const res = await fetch(url, {
        headers: { "User-Agent": userAgent, Accept: "text/html,application/xhtml+xml" },
        signal: ctrl.signal,
      })
      clearTimeout(timeout)
      if (!res.ok) {
        // Retry on 5xx + 429; bail on 4xx (client error).
        if (res.status >= 500 || res.status === 429) {
          lastErr = new Error(`${res.status} ${res.statusText}`)
          continue
        }
        throw new Error(`HTTP ${res.status} ${res.statusText} ${url}`)
      }
      return await res.text()
    } catch (e) {
      lastErr = e
    }
  }
  throw new Error(`fetchWithRetry exhausted: ${String(lastErr)} ${url}`)
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * Strip diacritics + lowercase + collapse whitespace. Used for
 * cross-source player matching where Wikipedia spells "Vinícius",
 * Sofifa shows "Vinicius", and Transfermarkt has "Vinícius Júnior".
 */
export function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")  // strip combining marks
    .replace(/[.\-']/g, " ")          // dots/hyphens/apostrophes → spaces
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

/** ISO 3166-1 alpha-2 code → display name + FIFA TLA + Wikipedia/Sofifa/
 *  Transfermarkt slugs for each of the 48 confirmed WC 2026 nations.
 *  Slugs are best-known forms; verify against live site URLs before a
 *  scrape run since hosts occasionally rename pages. */
export interface NationMeta {
  code: string                  // ISO alpha-2 (uppercase) — what player.nationalityCode uses
  fifaTLA: string               // FIFA 3-letter code (BRA, ARG, FRA…)
  name: string                  // display name
  /** Wikipedia article slug for the national team's WC 2026 squad
   *  section (under "2026 FIFA World Cup squads"). Each squad lives
   *  on the same page; the slug here is a section anchor. */
  wikipediaSection: string
  /** Transfermarkt team-id integer (numeric). National teams use the
   *  same /verein/ URL shape: tm.com/verein/<id>/. */
  transfermarktId: number
  /** Sofifa team-id integer for the national team. */
  sofifaId: number
  /** API-Football team-id integer for the national team. Used by
   *  scripts/build-api-football-id-map.ts to enumerate that team's
   *  squad + write apiFootballId back onto each seed player. Optional
   *  per nation — missing rows are skipped (script warns + continues),
   *  so partial population is fine while the WC roster is still
   *  being scraped. Look up by hitting GET /teams?league=1&season=2026
   *  on api-sports.io with your key. */
  apiFootballTeamId?: number
}

// Subset stub — populate the full 48 by running the scraper or hand-
// completing this list against the WC 2026 confirmed-nations roster.
// Brazil/Argentina/France/Spain/England/Germany included as anchors so
// the pipeline runs end-to-end on at least 6 nations during dev.
//
// TODO operator: complete the remaining 42 nations before launch.
// Wikipedia + Sofifa + Transfermarkt IDs can be looked up by name.
// apiFootballTeamId values below are best-known forms — verify against
// GET /teams?search=<nation> on api-sports.io before a run. The script
// warns + skips any nation missing the id, so partial population works.
export const WC_2026_NATIONS: NationMeta[] = [
  { code: "BR", fifaTLA: "BRA", name: "Brazil",      wikipediaSection: "Brazil",      transfermarktId: 415,   sofifaId: 110137, apiFootballTeamId: 6    },
  { code: "AR", fifaTLA: "ARG", name: "Argentina",   wikipediaSection: "Argentina",   transfermarktId: 3437,  sofifaId: 1369,   apiFootballTeamId: 26   },
  { code: "FR", fifaTLA: "FRA", name: "France",      wikipediaSection: "France",      transfermarktId: 3377,  sofifaId: 1370,   apiFootballTeamId: 2    },
  { code: "ES", fifaTLA: "ESP", name: "Spain",       wikipediaSection: "Spain",       transfermarktId: 3375,  sofifaId: 1372,   apiFootballTeamId: 9    },
  { code: "GB", fifaTLA: "ENG", name: "England",     wikipediaSection: "England",     transfermarktId: 3299,  sofifaId: 1373,   apiFootballTeamId: 10   },
  { code: "DE", fifaTLA: "GER", name: "Germany",     wikipediaSection: "Germany",     transfermarktId: 3262,  sofifaId: 1336,   apiFootballTeamId: 25   },
  { code: "PT", fifaTLA: "POR", name: "Portugal",    wikipediaSection: "Portugal",    transfermarktId: 3300,  sofifaId: 1351,   apiFootballTeamId: 27   },
  { code: "NL", fifaTLA: "NED", name: "Netherlands", wikipediaSection: "Netherlands", transfermarktId: 3382,  sofifaId: 1352,   apiFootballTeamId: 1118 },
  // — Remaining 40 nations TBD —
]

export type Position = "GK" | "DEF" | "MID" | "FWD"

/** Maps source-specific position labels to our 4 primary buckets. */
export function normalizePrimaryPosition(raw: string): Position | null {
  const s = raw.trim().toUpperCase()
  if (/^GK$|GOAL/.test(s)) return "GK"
  if (/^(DF|DEF|CB|LB|RB|LWB|RWB)$/.test(s) || /DEFENDER|DEFENCE/i.test(raw)) return "DEF"
  if (/^(MF|MID|CM|CDM|CAM|LM|RM|DM|AM)$/.test(s) || /MIDFIELD/i.test(raw)) return "MID"
  if (/^(FW|FWD|ST|CF|LW|RW|LF|RF)$/.test(s) || /FORWARD|ATTACK|OFFEN/i.test(raw)) return "FWD"
  return null
}

/** Sub-position label normaliser — preserves granularity when source
 *  provides it. Returns null on bare GK/DEF/MID/FWD. */
export type SubPosition =
  | "GK"
  | "LB" | "CB" | "RB"
  | "DM" | "CM" | "AM" | "LM" | "RM"
  | "LW" | "ST" | "RW"

export function normalizeSubPosition(raw: string): SubPosition | null {
  const s = raw.trim().toUpperCase()
  // Direct hits
  const SUB: SubPosition[] = ["GK", "LB", "CB", "RB", "DM", "CM", "AM", "LM", "RM", "LW", "ST", "RW"]
  if (SUB.includes(s as SubPosition)) return s as SubPosition
  // Common aliases — Sofifa / Transfermarkt variants
  if (s === "CF") return "ST"          // centre-forward → striker
  if (s === "LF") return "LW"
  if (s === "RF") return "RW"
  if (s === "CDM") return "DM"
  if (s === "CAM") return "AM"
  if (s === "LWB") return "LB"
  if (s === "RWB") return "RB"
  if (s === "GOALKEEPER" || s === "GOAL") return "GK"
  return null
}
