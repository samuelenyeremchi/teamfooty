import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(amount)
}

/** Format a USDG amount. USDG is dollar-pegged, so this renders as a
 *  dollar figure with the unit made explicit — users are paying in a
 *  token, and hiding that behind a bare "$" would misrepresent what
 *  leaves their wallet.
 *
 *  `compact` drops the cents for headline figures (pool totals,
 *  leaderboard tiles) where two decimals are noise. */
export function formatUsdg(amount: number, opts: { compact?: boolean } = {}): string {
  const n = Number.isFinite(amount) ? amount : 0
  if (opts.compact) {
    if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M USDG`
    if (Math.abs(n) >= 10_000) return `${(n / 1_000).toFixed(0)}k USDG`
    return `${Math.round(n).toLocaleString()} USDG`
  }
  return `${n.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} USDG`
}

/** Diacritic-insensitive lowercase fold for search queries + targets.
 *  Searching "Guler" should match "Güler", "Yildiz" should match
 *  "Yıldız", "Turkey" should match "Türkiye", "Vinicius" should match
 *  "Vinícius". Wraps NFD-decomposition + combining-mark strip into a
 *  single helper used by all marketplace + picker search filters.
 *
 *  Also handles a few common name equivalences that don't reduce via
 *  pure diacritic strip:
 *    - "turkey"  ⇄  "turkiye"
 *    - "holland" ⇄  "netherlands"
 *  These are needed because the SOURCE strings (CSV / seed names)
 *  may use either form, and the user could type either.
 */
const SEARCH_ALIASES: Record<string, string> = {
  "turkey": "turkiye",
  "holland": "netherlands",
}

export function foldForSearch(s: string): string {
  const folded = s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")  // strip combining diacriticals
    .toLowerCase()
    .replace(/ı/g, "i")               // Turkish dotless ı not handled by NFD
    .replace(/ø/g, "o")               // Norwegian ø (non-decomposable)
    .replace(/ł/g, "l")               // Polish ł
    .replace(/đ/g, "d")               // Croatian/Vietnamese đ
    .replace(/ß/g, "ss")              // German ß
    .replace(/æ/g, "ae")
    .trim()
  // Apply nation aliases — turn either side of the pair into the same
  // canonical form before substring matching.
  for (const [a, canon] of Object.entries(SEARCH_ALIASES)) {
    if (folded === a) return canon
  }
  return folded
}

/** Substring-match a search query against a target, diacritic-insensitive. */
export function matchesSearch(target: string, query: string): boolean {
  if (!query) return true
  return foldForSearch(target).includes(foldForSearch(query))
}

export function getCountdown(targetDate: Date): {
  days: number
  hours: number
  minutes: number
  seconds: number
} {
  const now = new Date().getTime()
  const target = targetDate.getTime()
  const diff = Math.max(0, target - now)

  return {
    days: Math.floor(diff / (1000 * 60 * 60 * 24)),
    hours: Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)),
    minutes: Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60)),
    seconds: Math.floor((diff % (1000 * 60)) / 1000),
  }
}

/**
 * Render a time-to-expiry ISO string as "expires in 5d / 3h / 12m", or
 * "expired" once it's in the past. Returns null for empty input.
 */
export function formatRelativeExpiry(iso: string | null | undefined): string | null {
  if (!iso) return null
  const ms = new Date(iso).getTime() - Date.now()
  if (!Number.isFinite(ms)) return null
  if (ms <= 0) return "expired"
  const days = Math.floor(ms / 86_400_000)
  if (days >= 1) return `expires in ${days}d`
  const hours = Math.floor(ms / 3_600_000)
  if (hours >= 1) return `expires in ${hours}h`
  const mins = Math.max(1, Math.floor(ms / 60_000))
  return `expires in ${mins}m`
}

// ── Two dates, two jobs ──
//
// These were one constant until the season overtook it. They answer
// different questions and have come apart:
//
//   SEASON_START — "is there live football to score?"  Already true.
//   LAUNCH_AT    — "can people actually play?"         Not yet.
//
// Conflating them meant every countdown pointed at a date in the past
// while the product wasn't open — a timer reading 00:00:00 above a
// closed door.

/** First matchday of the 2026/27 top-5 league season. In the past: the
 *  season kicked off before the rebuild was ready. Gates anything that
 *  depends on real fixtures existing — news mode, scoring windows. */
export const SEASON_START = new Date("2026-08-14T18:00:00Z")

/**
 * When the product opens to players.
 *
 * September 1st, and the date is a data decision rather than a
 * marketing one: the top-five leagues' summer transfer window shuts at
 * the end of August. Launching after it means the player pool is
 * settled — nobody buys a card on the 30th for a player who signs
 * elsewhere on the 31st, and the roster refresh that adds and drops
 * players against the final squads happens once instead of daily.
 *
 * Deliberately after SEASON_START. We are launching mid-season rather
 * than chasing the opening weekend.
 *
 * Everything user-facing that says "soon" reads from here.
 */
export const LAUNCH_AT = new Date("2026-09-01T12:00:00Z")

/** Has the product opened? */
export function isLaunched(now: Date = new Date()): boolean {
  return now.getTime() >= LAUNCH_AT.getTime()
}

/** Is there live football to score? Independent of whether we're open —
 *  during the pre-launch window this is true while isLaunched() is
 *  false, which is exactly the state the old single constant couldn't
 *  express. */
export function isSeasonUnderway(now: Date = new Date()): boolean {
  return now.getTime() >= SEASON_START.getTime()
}

// Game balance constants
export const MAX_CARDS_PER_USER = 30

// ── Marketplace fee ──
//
// 10% per trade, borne by the seller: the buyer pays the list price,
// the seller receives 90%, and the fee is routed on out of the buyer's
// payment.
//
// The fee splits 90/10 — 9% of trade value funds the rewards pool, 1%
// is operator revenue. This replaced an earlier 5%-entirely-to-pool
// split that existed to keep the operator clear of pool-betting
// exposure under the $TF framing, not for any product reason.
//
// Worth revisiting if volume comes in thin: a 10% fee only out-earns a
// 5% one if trading holds above half the volume it would otherwise
// have had, and the category norm (Sorare, MFL, Top Shot) is 5%. Run
// `npm run model:economy` for the sensitivity table.
export const MARKETPLACE_FEE_RATE = 0.10
/** Share of the fee routed to the rewards pool. Remainder → operator. */
export const REWARDS_FEE_SHARE = 0.90

export const CAPTAIN_MULTIPLIER = 1.5

// ── Stage weighting ──
//
// The WC build had one global 40/60 group/knockout split because every
// comp scored the same tournament. That doesn't survive the club
// season: Pep's and the stat comps run over a ~38-matchday league with
// no stage boundary at all, while Carlo's has a genuine two-phase
// shape (UCL league phase → knockouts).
//
// So weighting is per-competition. Comps with a single stage get 1.0
// on both terms, which makes the weighted score a plain sum — safer
// than zeroing the unused term, since a stray knockout row would
// silently vanish rather than being counted.
export interface StageWeights {
  /** Weight on regular / league-phase points. */
  first: number
  /** Weight on knockout points. Equal to `first` for single-stage comps. */
  second: number
}

const FLAT: StageWeights = { first: 1, second: 1 }

/** Two-phase comps only. Knockouts carry more than the league phase —
 *  same 40/60 shape the WC build used, for the same reason. */
const TWO_PHASE: StageWeights = { first: 0.40, second: 0.60 }

const STAGE_WEIGHTS: Record<string, StageWeights> = {
  "s2627-carlos": TWO_PHASE,
}

/** Stage weights for a competition. Single-stage (flat) is the default,
 *  so a new comp behaves sanely without needing an entry here. */
export function getStageWeights(compId: string): StageWeights {
  return STAGE_WEIGHTS[compId] ?? FLAT
}

// ── Rewards-pool settlement shares ──
//
// Basis points per competition for settleCycle(). Must sum to 10_000.
//
// platformShareBps is 0: the operator takes its cut at trade time via
// REWARDS_FEE_SHARE, so everything reaching the pool contract belongs
// to players. Splitting again at settlement would double-charge.
//
// Pep's takes the largest share as the flagship — biggest player pool,
// most entrants. Carlo's is smaller: UCL eligibility gates entry, so
// fewer players compete for it. Stat comps split the remainder evenly.
export const CYCLE_KEY = "s2627"
export const PEPS_BPS = 3000            // Pep's Madness — top-5 league lineup comp
export const CARLOS_BPS = 2000          // Carlo's Stoicism — UCL lineup comp
export const STAT_COMP_BPS = 1250       // each of 4 active stat comps
export const PLATFORM_OVERFLOW_BPS = 0  // operator cut happens at trade time

// Rate limiting lives in src/lib/rate-limit.ts — per-preset limits there.
