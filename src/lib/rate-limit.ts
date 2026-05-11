// Rate limiting with graceful degradation.
//
// Primary backend: Upstash Redis (distributed, sliding window, survives
// Vercel instance churn). Activated when UPSTASH_REDIS_REST_URL and
// UPSTASH_REDIS_REST_TOKEN are both set.
//
// Fallback backend: in-memory Map (per-instance, best-effort). Used when
// Upstash is not configured — keeps development friction low but is NOT
// production-grade across multiple Vercel instances.
//
// Fail-open policy: if Upstash throws a network error, we log it and
// allow the request. Better to serve a legitimate user than hard-fail
// the entire app during a transient Redis outage.

import { NextResponse } from "next/server"
import { Ratelimit } from "@upstash/ratelimit"
import { Redis } from "@upstash/redis"
import { logger } from "./logger"

interface RateLimitResult {
  allowed: boolean
  remaining: number
  reset: number
  backend: "upstash" | "memory" | "upstash-fail-open"
}

interface RateLimitOptions {
  /** Stable identifier for the bucket (e.g., "pack", "faucet"). */
  key: string
  /** Max requests permitted in the window. */
  limit: number
  /** Duration string per @upstash/ratelimit: "1 s" | "1 m" | "1 h" | "1 d". */
  window: `${number} ${"s" | "m" | "h" | "d"}`
  /** Optional identity override (e.g., userId). Falls back to IP. */
  identity?: string | null
}

// ---- Preset bucket configurations ----
// Tuned for Season Zero (WC 2026). Revisit when traffic lands.
const RATE_LIMITS = {
  /** Free pack claim. Scoped per-user (caller passes userId as identity)
   *  so shared IPs — incognito + main browser, office wifi, mobile CGNAT —
   *  don't lock each other out. 3/h gives room for retry on transient
   *  failures; DB's has_claimed_pack is the real one-per-user gate. */
  pack: { limit: 3, window: "1 h" as const },
  /** Season Zero faucet. Also scoped per-user; DB's unique partial index
   *  on balance_transactions (migration 023) is the hard gate. 5/h is
   *  plenty of retry headroom. */
  faucet: { limit: 5, window: "1 h" as const },
  /** Admin endpoints — tighter than user endpoints. */
  admin: { limit: 30, window: "1 m" as const },
  /** Generic mutating user endpoints (squad save, user update, notifications). */
  mutation: { limit: 60, window: "1 m" as const },
  /** Read-heavy public endpoints (leaderboard, tournament, dashboard).
   *  More permissive than mutation since a typical page-load can chain
   *  several reads + a refresh doubles that. Caps abusive scrapers
   *  without locking out a user who reloads the page repeatedly. */
  read: { limit: 120, window: "1 m" as const },
  /** Trade-flow endpoints (list / buy / offer / barter / burn) —
   *  expensive RPCs behind them, but active marketplace use can
   *  legitimately chain 5-10 quick actions (offer-then-revise, browse
   *  with refresh, etc.). Per-user identity is passed from the route
   *  so CGNAT / shared-IP crowds don't share one bucket. */
  trade: { limit: 60, window: "1 m" as const },
  /** Mint / on-chain flows — gas-bound on our side. */
  mint: { limit: 10, window: "1 m" as const },
} as const

type RateLimitPreset = keyof typeof RATE_LIMITS

// ---- Upstash setup (lazy) ----
let upstashRedis: Redis | null = null
let upstashConfigured = false

function getUpstash(): Redis | null {
  if (upstashConfigured) return upstashRedis
  upstashConfigured = true
  const url = process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN
  if (!url || !token) {
    if (process.env.NODE_ENV === "production") {
      logger.warn("Upstash not configured in production — rate limiter falling back to per-instance in-memory")
    }
    return null
  }
  upstashRedis = new Redis({ url, token })
  return upstashRedis
}

// Cache Ratelimit instances per bucket so we reuse the sliding-window state.
const limiterCache = new Map<string, Ratelimit>()
function getUpstashLimiter(opts: RateLimitOptions): Ratelimit | null {
  const redis = getUpstash()
  if (!redis) return null
  const cacheKey = `${opts.key}:${opts.limit}:${opts.window}`
  let limiter = limiterCache.get(cacheKey)
  if (!limiter) {
    limiter = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(opts.limit, opts.window),
      prefix: "teamfooty:rl",
      analytics: false,
    })
    limiterCache.set(cacheKey, limiter)
  }
  return limiter
}

// ---- In-memory fallback ----
interface MemoryEntry {
  count: number
  resetAt: number
}

const memoryBuckets = new Map<string, MemoryEntry>()

function parseWindowMs(window: RateLimitOptions["window"]): number {
  const [numStr, unit] = window.split(" ")
  const n = Number(numStr)
  if (!Number.isFinite(n)) return 60_000
  switch (unit) {
    case "s": return n * 1_000
    case "m": return n * 60_000
    case "h": return n * 3_600_000
    case "d": return n * 86_400_000
    default: return 60_000
  }
}

function memoryLimit(opts: RateLimitOptions, id: string): RateLimitResult {
  const windowMs = parseWindowMs(opts.window)
  const bucketKey = `${opts.key}:${id}`
  const now = Date.now()
  const entry = memoryBuckets.get(bucketKey)

  if (!entry || now >= entry.resetAt) {
    memoryBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs })
    return { allowed: true, remaining: opts.limit - 1, reset: now + windowMs, backend: "memory" }
  }

  entry.count++
  if (entry.count > opts.limit) {
    return { allowed: false, remaining: 0, reset: entry.resetAt, backend: "memory" }
  }
  return { allowed: true, remaining: opts.limit - entry.count, reset: entry.resetAt, backend: "memory" }
}

// Evict expired memory entries on a slow interval so the map doesn't grow
// without bound on long-running instances.
if (typeof setInterval !== "undefined") {
  setInterval(() => {
    const now = Date.now()
    for (const [key, val] of memoryBuckets.entries()) {
      if (now >= val.resetAt) memoryBuckets.delete(key)
    }
  }, 60_000)
}

// ---- Public API ----

function resolveIdentity(req: Request, explicit?: string | null): string {
  if (explicit) return `u:${explicit}`
  const ip = req.headers.get("cf-connecting-ip") ||
             req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
             req.headers.get("x-real-ip") ||
             "unknown"
  return `ip:${ip}`
}

async function rateLimit(
  req: Request,
  opts: RateLimitOptions,
): Promise<RateLimitResult> {
  const id = resolveIdentity(req, opts.identity)
  const limiter = getUpstashLimiter(opts)

  if (limiter) {
    try {
      const result = await limiter.limit(id)
      return {
        allowed: result.success,
        remaining: result.remaining,
        reset: result.reset,
        backend: "upstash",
      }
    } catch (err) {
      // Upstash outage — fail open with a warning. Better to serve users
      // than to 500 the whole app on a transient Redis blip.
      logger.warn("Upstash rate limit check failed, failing open", {
        error: err instanceof Error ? err.message : String(err),
        bucket: opts.key,
      })
      return { allowed: true, remaining: opts.limit, reset: Date.now() + parseWindowMs(opts.window), backend: "upstash-fail-open" }
    }
  }

  return memoryLimit(opts, id)
}

/**
 * Convenience wrapper for API routes. Returns a 429 NextResponse when the
 * caller has exceeded the preset, or null to proceed.
 *
 * Usage:
 *   const rl = await enforceRateLimit(req, "trade", auth.privyId)
 *   if (rl) return rl
 */
export async function enforceRateLimit(
  req: Request,
  preset: RateLimitPreset,
  identity?: string | null,
): Promise<NextResponse | null> {
  const { limit, window } = RATE_LIMITS[preset]
  const result = await rateLimit(req, { key: preset, limit, window, identity })
  if (!result.allowed) {
    const retryAfter = Math.max(1, Math.ceil((result.reset - Date.now()) / 1000))
    return NextResponse.json(
      {
        error: "Rate limit exceeded. Slow down and try again shortly.",
        code: "RATE_LIMITED",
        retryAfterSeconds: retryAfter,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfter),
          "X-RateLimit-Limit": String(limit),
          "X-RateLimit-Remaining": "0",
          "X-RateLimit-Reset": String(result.reset),
        },
      },
    )
  }
  return null
}
