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

export function formatNumber(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`
  return num.toString()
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

export const WORLD_CUP_START = new Date("2026-06-11T00:00:00Z")
export const WORLD_CUP_END = new Date("2026-07-19T23:59:59Z")

// Game balance constants
export const FAUCET_AMOUNT = 100 // $100 mock USDC — one-time per user for Season Zero
export const MAX_CARDS_PER_USER = 30

// Marketplace fee — 6% per cash trade.
//   1% (= MARKETPLACE_FEE_RATE × PLATFORM_FEE_SHARE) → platform wallet
//   5% (= MARKETPLACE_FEE_RATE × REWARDS_FEE_SHARE)  → TeamFootyRewardsPool
// Pool then splits per-comp at end-of-cycle via settleCycle() — see
// docs/REWARDS_POOL.md for the cycle/split design.
export const MARKETPLACE_FEE_RATE = 0.06
export const PLATFORM_FEE_SHARE = 1 / 6   // 1% of price (16.6̄% of fee)
export const REWARDS_FEE_SHARE  = 5 / 6   // 5% of price (83.3̄% of fee)
// Legacy alias — pre-pivot the "prize pool" got half of a 5% fee. Kept
// as an export only so old call sites keep compiling until they're
// migrated; the value matches REWARDS_FEE_SHARE so the on-chain transfer
// math is correct against the new MARKETPLACE_FEE_RATE.
export const PRIZE_POOL_FEE_SHARE = REWARDS_FEE_SHARE

export const MARKETPLACE_LOCKOUT_HOURS = 48 // New cards can't be listed for 48h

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
