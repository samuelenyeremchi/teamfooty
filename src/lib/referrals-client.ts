"use client"

// Referral capture.
//
// When a user lands on the app via /?ref=<code>, we stash the code in
// localStorage BEFORE any auth flow starts — Privy's signup can redirect
// or reload, which would blow away a React-state-only capture. After the
// user successfully signs up, auth-sync consumes the stash and POSTs to
// /api/referrals. One-shot — the stash is removed once consumed, so
// subsequent logins don't re-record.
//
// Stashes include a timestamp so a stale code (opened a ref link weeks
// ago, never signed up until today) doesn't get attributed to the
// referrer retroactively.

const STORAGE_KEY = "teamfooty:pending_ref"
const TTL_MS = 7 * 24 * 60 * 60 * 1000  // 7 days

interface Stash {
  code: string
  ts: number
}

/** Read ?ref=<code> from the current URL. If present, stash it in
 *  localStorage and strip it from the URL so it doesn't leak into
 *  bookmarks or shared screenshots. No-op on SSR. */
export function captureRefFromUrl(): void {
  if (typeof window === "undefined") return
  const params = new URLSearchParams(window.location.search)
  const ref = params.get("ref")
  if (!ref) return
  try {
    const stash: Stash = { code: ref.trim().toLowerCase(), ts: Date.now() }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stash))
  } catch {
    // localStorage disabled (private mode on some browsers) — give up
    // silently. The referral just won't be recorded.
  }
  params.delete("ref")
  const newSearch = params.toString()
  const newUrl = `${window.location.pathname}${newSearch ? "?" + newSearch : ""}${window.location.hash}`
  window.history.replaceState(null, "", newUrl)
}

/** Pop the stashed ref code if present + fresh. Returns null if no
 *  stash or if it's expired. Always removes the stash to prevent
 *  replay — caller gets one shot. */
export function consumePendingRef(): string | null {
  if (typeof window === "undefined") return null
  let raw: string | null = null
  try {
    raw = window.localStorage.getItem(STORAGE_KEY)
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    return null
  }
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Stash
    if (!parsed.code || typeof parsed.code !== "string") return null
    if (Date.now() - parsed.ts > TTL_MS) return null
    return parsed.code
  } catch {
    return null
  }
}

/** Peek without consuming — for surfacing "you were invited by X" copy
 *  after landing, before signup completes. Does NOT remove the stash. */
export function peekPendingRef(): string | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Stash
    if (!parsed.code) return null
    if (Date.now() - parsed.ts > TTL_MS) return null
    return parsed.code
  } catch {
    return null
  }
}
