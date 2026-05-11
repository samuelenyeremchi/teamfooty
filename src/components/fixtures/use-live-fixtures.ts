"use client"

import { useEffect, useState } from "react"
import type { MatchStatus } from "@/types/fixtures"

// useLiveFixtures — polls /api/tournament/live every 30s while the
// caller is mounted + the tab is visible, returns a Map<id, delta>
// for the consumer to merge into its base fixture list.
//
// The hook is intentionally minimal: it doesn't subscribe to focus
// events, doesn't expose loading/error, and doesn't deduplicate
// concurrent fetches across consumers (only MatchesTab uses it for
// now — if a second consumer arrives, lift this into a context like
// PlayerOverlayProvider).
//
// Polling backs off when document.hidden so we don't burn the
// api-football quota on a background tab. The first fetch fires
// immediately on mount so the user doesn't wait 30s for live data.

export interface LiveFixtureDelta {
  id: string
  status: Extract<MatchStatus, "live" | "ht" | "ft">
  minute: number | null
  homeScore: number
  awayScore: number
  homeTeamCode: string
  awayTeamCode: string
}

interface LiveResponse {
  items: LiveFixtureDelta[]
}

const POLL_INTERVAL_MS = 30_000

export function useLiveFixtures(): Map<string, LiveFixtureDelta> {
  const [byId, setById] = useState<Map<string, LiveFixtureDelta>>(() => new Map())

  useEffect(() => {
    let cancelled = false

    async function poll() {
      if (cancelled) return
      if (typeof document !== "undefined" && document.hidden) return
      try {
        const res = await fetch("/api/tournament/live")
        if (!res.ok) return
        const data = (await res.json()) as LiveResponse
        if (cancelled || !Array.isArray(data?.items)) return
        const next = new Map<string, LiveFixtureDelta>()
        for (const it of data.items) next.set(it.id, it)
        setById(next)
      } catch {
        // Silent — the base bundle still renders. Next poll retries.
      }
    }

    void poll()
    const handle = setInterval(poll, POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(handle)
    }
  }, [])

  return byId
}
