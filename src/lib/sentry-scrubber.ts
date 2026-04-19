// Sentry PII scrubber.
//
// Shared `beforeSend` hook for client, server, and edge Sentry configs.
// Redacts fields that are likely to carry user-identifying data before
// anything leaves the browser / server. Runs on every event.
//
// What gets redacted:
//   - Top-level `user` identifiers (email, ip_address)
//   - Common PII keys anywhere in `extra` / `contexts`
//   - Wallet addresses (0x-prefixed hex)
//   - Privy IDs (did:privy:...)
//   - URL query strings containing userId / email

import type { ErrorEvent, EventHint } from "@sentry/core"

const PII_KEYS = new Set([
  "email",
  "walletAddress",
  "wallet_address",
  "wallet",
  "privyId",
  "privy_id",
  "privyUserId",
  "userId",
  "user_id",
  "userEmail",
  "phone",
  "phoneNumber",
  "address",
])

const WALLET_ADDRESS_RE = /0x[a-fA-F0-9]{40}/g
const PRIVY_ID_RE = /did:privy:[A-Za-z0-9]+/g

function redactString(value: string): string {
  return value
    .replace(WALLET_ADDRESS_RE, "0x[REDACTED]")
    .replace(PRIVY_ID_RE, "did:privy:[REDACTED]")
}

function redactUrl(url: string): string {
  try {
    const u = new URL(url, "http://placeholder.local")
    for (const key of ["userId", "user_id", "email", "privyId", "privy_id"]) {
      if (u.searchParams.has(key)) u.searchParams.set(key, "[REDACTED]")
    }
    return u.pathname + (u.search || "") + (u.hash || "")
  } catch {
    return url
  }
}

function redactObject(obj: unknown, depth = 0): unknown {
  if (depth > 6 || obj === null || obj === undefined) return obj
  if (typeof obj === "string") return redactString(obj)
  if (Array.isArray(obj)) return obj.map((x) => redactObject(x, depth + 1))
  // Preserve built-in objects whose own enumerable properties are empty
  // (Date, Error, RegExp). Recursing into them with Object.entries returns
  // nothing and loses the original data. Keep their useful shape instead.
  if (obj instanceof Date) return obj.toISOString()
  if (obj instanceof RegExp) return obj.toString()
  if (obj instanceof Error) {
    return {
      name: obj.name,
      message: redactString(obj.message),
      // stack often carries file paths and wallet/user context — redact strings
      // but keep it for debugging.
      stack: obj.stack ? redactString(obj.stack) : undefined,
    }
  }
  if (typeof obj === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (PII_KEYS.has(k)) {
        out[k] = "[REDACTED]"
      } else if (k === "url" && typeof v === "string") {
        out[k] = redactUrl(v)
      } else {
        out[k] = redactObject(v, depth + 1)
      }
    }
    return out
  }
  return obj
}

export function scrubPii(event: ErrorEvent, _hint?: EventHint): ErrorEvent | null {
  // Strip identifying fields from the top-level user object.
  if (event.user) {
    event.user = {
      ...event.user,
      email: event.user.email ? "[REDACTED]" : undefined,
      ip_address: undefined,
      username: event.user.username,
      // Keep id so we can still aggregate by user without knowing who they are.
    }
  }

  // Scrub request URL + query.
  if (event.request?.url) event.request.url = redactUrl(event.request.url)
  if (event.request?.query_string && typeof event.request.query_string === "string") {
    event.request.query_string = redactUrl("?" + event.request.query_string).slice(1)
  }

  // Recursively redact PII from extras and contexts.
  if (event.extra) event.extra = redactObject(event.extra) as typeof event.extra
  if (event.contexts) event.contexts = redactObject(event.contexts) as typeof event.contexts
  if (event.tags) event.tags = redactObject(event.tags) as typeof event.tags

  return event
}
