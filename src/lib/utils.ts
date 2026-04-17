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
export const FAUCET_AMOUNT = 100 // $100 mock USDC per claim
export const FAUCET_COOLDOWN_HOURS = 24
export const MAX_CARDS_PER_USER = 30
export const MARKETPLACE_FEE_RATE = 0.05 // 5% platform fee
export const PRIZE_POOL_FEE_SHARE = 0.5 // 50% of fees go to prize pool
export const MARKETPLACE_LOCKOUT_HOURS = 48 // New cards can't be listed for 48h
export const SCORING_WEIGHT_GROUP = 0.35
export const SCORING_WEIGHT_KNOCKOUT = 0.65
export const CAPTAIN_MULTIPLIER = 1.5
export const RATE_LIMIT_WINDOW_MS = 60_000
export const RATE_LIMIT_MAX_REQUESTS = 30
