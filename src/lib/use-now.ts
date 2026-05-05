"use client"

// useNowMs — wall-clock timestamp captured into state on mount and
// refreshed every `intervalMs`. Use in render paths that need to
// compare against Date.now() without tripping React's "no impure
// functions during render" rule.
//
// Examples: gating "live" UI behind a lock_at threshold; deciding
// whether a notification is recent enough to pin.
//
// The interval is intentionally generous (default 30s) — the rule's
// concern is render-time non-determinism, not real-time precision.
// Components that need sub-second freshness should run their own
// faster ticker.

import { useEffect, useState } from "react"

export function useNowMs(intervalMs: number = 30_000): number {
  const [now, setNow] = useState<number>(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}
