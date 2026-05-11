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

// Plain ASCII only — HTTP headers must be ByteString (chars 0-255).
// Em-dashes etc. trip fetch with "Cannot convert argument to a ByteString".
//
// Use a real-browser UA: Sofifa + Transfermarkt block obvious bot UAs
// at the edge (Cloudflare challenge / 403). Wikipedia tolerates either
// but won't reject a real-browser UA. This is a one-time pre-WC
// operator scrape with self-throttle (≤20 req/min) so we're behaving
// politely on byte rate even if the UA looks browser-like.
const DEFAULT_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"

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

// Full WC 2026 confirmed roster (48 nations) — operator-supplied list
// of qualifiers as of May 2026. transfermarktId, sofifaId, and
// apiFootballTeamId need population on the non-anchor rows before
// running `scrape:wc-squads` and `map:api-football-ids`:
//   - transfermarkt: search nation → /verein/<id>/ in the URL
//   - sofifa:        sofifa.com/teams?type=national → click → URL id
//   - api-football:  GET /teams?search=<nation> with your key
// 0 sentinels mean "not yet populated" — the scrape will 404 on those
// nations, and the build-api-football-id-map script will warn + skip
// any nation missing apiFootballTeamId.
export const WC_2026_NATIONS: NationMeta[] = [
  // ===== Anchors (verified) =====
  { code: "BR", fifaTLA: "BRA", name: "Brazil",      wikipediaSection: "Brazil",      transfermarktId: 415,   sofifaId: 110137, apiFootballTeamId: 6    },
  { code: "AR", fifaTLA: "ARG", name: "Argentina",   wikipediaSection: "Argentina",   transfermarktId: 3437,  sofifaId: 1369,   apiFootballTeamId: 26   },
  { code: "FR", fifaTLA: "FRA", name: "France",      wikipediaSection: "France",      transfermarktId: 3377,  sofifaId: 1370,   apiFootballTeamId: 2    },
  { code: "ES", fifaTLA: "ESP", name: "Spain",       wikipediaSection: "Spain",       transfermarktId: 3375,  sofifaId: 1372,   apiFootballTeamId: 9    },
  { code: "GB", fifaTLA: "ENG", name: "England",     wikipediaSection: "England",     transfermarktId: 3299,  sofifaId: 1373,   apiFootballTeamId: 10   },
  { code: "DE", fifaTLA: "GER", name: "Germany",     wikipediaSection: "Germany",     transfermarktId: 3262,  sofifaId: 1336,   apiFootballTeamId: 25   },
  { code: "PT", fifaTLA: "POR", name: "Portugal",    wikipediaSection: "Portugal",    transfermarktId: 3300,  sofifaId: 1351,   apiFootballTeamId: 27   },
  { code: "NL", fifaTLA: "NED", name: "Netherlands", wikipediaSection: "Netherlands", transfermarktId: 3382,  sofifaId: 1352,   apiFootballTeamId: 1118 },
  // ===== CONCACAF hosts (3) =====
  { code: "US", fifaTLA: "USA", name: "United States", wikipediaSection: "United States", transfermarktId: 3505,  sofifaId: 1387,   apiFootballTeamId: 2384 },
  { code: "MX", fifaTLA: "MEX", name: "Mexico",        wikipediaSection: "Mexico",        transfermarktId: 6303,  sofifaId: 1386,   apiFootballTeamId: 16   },
  { code: "CA", fifaTLA: "CAN", name: "Canada",        wikipediaSection: "Canada",        transfermarktId: 3510,  sofifaId: 113000, apiFootballTeamId: 5529 },
  // ===== AFC (9: 8 direct + IRQ via inter-confed playoff) =====
  { code: "AU", fifaTLA: "AUS", name: "Australia",     wikipediaSection: "Australia",     transfermarktId: 3433,  sofifaId: 1415,   apiFootballTeamId: 20   },
  { code: "IQ", fifaTLA: "IRQ", name: "Iraq",          wikipediaSection: "Iraq",          transfermarktId: 3560,  sofifaId: 0,      apiFootballTeamId: 1567 },
  { code: "IR", fifaTLA: "IRN", name: "Iran",          wikipediaSection: "Iran",          transfermarktId: 3582,  sofifaId: 111115, apiFootballTeamId: 22   },
  { code: "JP", fifaTLA: "JPN", name: "Japan",         wikipediaSection: "Japan",         transfermarktId: 3435,  sofifaId: 1411,   apiFootballTeamId: 12   },
  { code: "JO", fifaTLA: "JOR", name: "Jordan",        wikipediaSection: "Jordan",        transfermarktId: 15737, sofifaId: 0,      apiFootballTeamId: 1548 },
  { code: "QA", fifaTLA: "QAT", name: "Qatar",         wikipediaSection: "Qatar",         transfermarktId: 14162, sofifaId: 111527, apiFootballTeamId: 1569 },
  { code: "SA", fifaTLA: "KSA", name: "Saudi Arabia",  wikipediaSection: "Saudi Arabia",  transfermarktId: 3807,  sofifaId: 111114, apiFootballTeamId: 23   },
  { code: "KR", fifaTLA: "KOR", name: "South Korea",   wikipediaSection: "South Korea",   transfermarktId: 3589,  sofifaId: 974,    apiFootballTeamId: 17   },
  { code: "UZ", fifaTLA: "UZB", name: "Uzbekistan",    wikipediaSection: "Uzbekistan",    transfermarktId: 3563,  sofifaId: 0,      apiFootballTeamId: 1568 },
  // ===== CAF (10: 9 direct + 1 via inter-confed playoff) =====
  { code: "DZ", fifaTLA: "ALG", name: "Algeria",       wikipediaSection: "Algeria",       transfermarktId: 3614,  sofifaId: 0,      apiFootballTeamId: 1532 },
  { code: "CV", fifaTLA: "CPV", name: "Cape Verde",    wikipediaSection: "Cape Verde",    transfermarktId: 4311,  sofifaId: 0,      apiFootballTeamId: 1533 },
  { code: "CD", fifaTLA: "COD", name: "DR Congo",      wikipediaSection: "DR Congo",      transfermarktId: 3854,  sofifaId: 0,      apiFootballTeamId: 1508 },
  { code: "CI", fifaTLA: "CIV", name: "Ivory Coast",   wikipediaSection: "Ivory Coast",   transfermarktId: 3591,  sofifaId: 111112, apiFootballTeamId: 1501 },
  { code: "EG", fifaTLA: "EGY", name: "Egypt",         wikipediaSection: "Egypt",         transfermarktId: 3672,  sofifaId: 111130, apiFootballTeamId: 32   },
  { code: "GH", fifaTLA: "GHA", name: "Ghana",         wikipediaSection: "Ghana",         transfermarktId: 3441,  sofifaId: 111462, apiFootballTeamId: 1504 },
  { code: "MA", fifaTLA: "MAR", name: "Morocco",       wikipediaSection: "Morocco",       transfermarktId: 3575,  sofifaId: 111111, apiFootballTeamId: 31   },
  { code: "SN", fifaTLA: "SEN", name: "Senegal",       wikipediaSection: "Senegal",       transfermarktId: 3499,  sofifaId: 1667,   apiFootballTeamId: 13   },
  { code: "ZA", fifaTLA: "RSA", name: "South Africa",  wikipediaSection: "South Africa",  transfermarktId: 3806,  sofifaId: 111099, apiFootballTeamId: 1531 },
  { code: "TN", fifaTLA: "TUN", name: "Tunisia",       wikipediaSection: "Tunisia",       transfermarktId: 3670,  sofifaId: 1391,   apiFootballTeamId: 28   },
  // ===== CONCACAF direct beyond hosts (3) =====
  { code: "CW", fifaTLA: "CUW", name: "Curaçao",       wikipediaSection: "Curaçao",       transfermarktId: 32364, sofifaId: 0,      apiFootballTeamId: 5530 },
  { code: "HT", fifaTLA: "HAI", name: "Haiti",         wikipediaSection: "Haiti",         transfermarktId: 14161, sofifaId: 0,      apiFootballTeamId: 2386 },
  { code: "PA", fifaTLA: "PAN", name: "Panama",        wikipediaSection: "Panama",        transfermarktId: 3577,  sofifaId: 0,      apiFootballTeamId: 11   },
  // ===== CONMEBOL beyond BRA/ARG (4) =====
  { code: "CO", fifaTLA: "COL", name: "Colombia",      wikipediaSection: "Colombia",      transfermarktId: 3816,  sofifaId: 111109, apiFootballTeamId: 8    },
  { code: "EC", fifaTLA: "ECU", name: "Ecuador",       wikipediaSection: "Ecuador",       transfermarktId: 5750,  sofifaId: 111465, apiFootballTeamId: 2382 },
  { code: "PY", fifaTLA: "PAR", name: "Paraguay",      wikipediaSection: "Paraguay",      transfermarktId: 3581,  sofifaId: 1375,   apiFootballTeamId: 2380 },
  { code: "UY", fifaTLA: "URU", name: "Uruguay",       wikipediaSection: "Uruguay",       transfermarktId: 3449,  sofifaId: 1377,   apiFootballTeamId: 7    },
  // ===== OFC (1) =====
  { code: "NZ", fifaTLA: "NZL", name: "New Zealand",   wikipediaSection: "New Zealand",   transfermarktId: 9171,  sofifaId: 111473, apiFootballTeamId: 4673 },
  // ===== UEFA beyond existing 6 (10 of 16) =====
  { code: "AT", fifaTLA: "AUT", name: "Austria",       wikipediaSection: "Austria",       transfermarktId: 3383,  sofifaId: 1322,   apiFootballTeamId: 775  },
  { code: "BE", fifaTLA: "BEL", name: "Belgium",       wikipediaSection: "Belgium",       transfermarktId: 3382,  sofifaId: 1325,   apiFootballTeamId: 1    },
  { code: "BA", fifaTLA: "BIH", name: "Bosnia and Herzegovina", wikipediaSection: "Bosnia and Herzegovina", transfermarktId: 3446, sofifaId: 0, apiFootballTeamId: 1113 },
  { code: "HR", fifaTLA: "CRO", name: "Croatia",       wikipediaSection: "Croatia",       transfermarktId: 3556,  sofifaId: 1328,   apiFootballTeamId: 3    },
  { code: "CZ", fifaTLA: "CZE", name: "Czechia",       wikipediaSection: "Czechia",       transfermarktId: 3445,  sofifaId: 1330,   apiFootballTeamId: 770  },
  { code: "NO", fifaTLA: "NOR", name: "Norway",        wikipediaSection: "Norway",        transfermarktId: 3440,  sofifaId: 1352,   apiFootballTeamId: 1090 },
  { code: "GB-SCT", fifaTLA: "SCO", name: "Scotland",  wikipediaSection: "Scotland",      transfermarktId: 3380,  sofifaId: 1359,   apiFootballTeamId: 1108 },
  { code: "SE", fifaTLA: "SWE", name: "Sweden",        wikipediaSection: "Sweden",        transfermarktId: 3557,  sofifaId: 1363,   apiFootballTeamId: 5    },
  { code: "CH", fifaTLA: "SUI", name: "Switzerland",   wikipediaSection: "Switzerland",   transfermarktId: 3384,  sofifaId: 1364,   apiFootballTeamId: 15   },
  { code: "TR", fifaTLA: "TUR", name: "Türkiye",       wikipediaSection: "Türkiye",       transfermarktId: 3381,  sofifaId: 1365,   apiFootballTeamId: 777  },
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
