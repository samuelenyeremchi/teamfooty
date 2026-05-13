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

// Opening match: Mexico v opponent at Estadio Azteca, Thursday June 11,
// 2026 — 3:00pm ET (EDT, UTC-4) → 19:00 UTC.
export const WORLD_CUP_START = new Date("2026-06-11T19:00:00Z")

// Game balance constants
export const FAUCET_AMOUNT = 100 // $100 trading credit — one-time per user during onboarding
export const MAX_CARDS_PER_USER = 30

// Marketplace fee — 5% per cash trade. The entire 5% accrues to the
// per-competition $TF rewards pool at the 777:1 USD→$TF rate (see
// CLAUDE.md and /rules). No portion is routed separately to a
// "platform" wallet — keeping the operator out of pool-betting
// territory requires the fee be earmarked entirely for the rewards
// mechanism. Operator revenue is the fee itself, denominated in
// USD, which then converts to closed-loop $TF for distribution.
//
// REWARDS_FEE_SHARE is left at 1.0 (100%) so settlement.ts paths
// don't need to special-case "no platform leg" — keeping the
// constant in place keeps the math obvious and reversible if we
// ever want to split fees again.
export const MARKETPLACE_FEE_RATE = 0.05
export const REWARDS_FEE_SHARE  = 1

// Leaderboard weighting — group stage vs knockout. WC has a single
// settlement cycle at end-of-final; weights sum to 1.0 and apply to
// every comp (Vicente's + 5 active stat comps).
export const SCORING_WEIGHT_GROUP = 0.40
export const SCORING_WEIGHT_KNOCKOUT = 0.60

export const CAPTAIN_MULTIPLIER = 1.5

// WC2026 cycle + comp basis-point shares for settleCycle().
//   sum(comp shares) + PLATFORM_OVERFLOW_BPS = 10_000 (100%)
// Re-export so the admin settle endpoint and any UI projection use the
// same source of truth as the on-chain call.
export const WC2026_CYCLE_KEY = "wc2026"
export const WC2026_VICENTES_BPS = 3000          // 1.5 / 5.0  → Vicente's Patience
export const WC2026_STAT_COMP_BPS = 1000         // 0.5 / 5.0  → each of 5 active stat comps
export const WC2026_PLATFORM_OVERFLOW_BPS = 2000 // 1.0 / 5.0  → Juninho's + Sergio's absorbed to platform during WC
// Rate limiting lives in src/lib/rate-limit.ts — per-preset limits there.
