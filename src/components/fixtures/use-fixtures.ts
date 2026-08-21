"use client"

// One fetch of /api/fixtures, plus a poll while anything is live.
//
// The old version polled a separate live-delta endpoint every 30
// seconds for the whole time the page was mounted. That endpoint
// existed because the bundle it patched was a static file. It isn't
// any more — the fixtures come from the database, which the scoring
// cron already updates — so a refetch of the same route is simpler and
// carries the score with it.
//
// Polling only while a match is actually in play. A gameweek has
// fixtures on three days out of seven, and most of the time the page
// is showing a schedule that will not change; hammering the route for
// that is a cost with no upside.

import { useCallback, useEffect, useRef, useState } from "react"
import type { FixturesBundle } from "@/types/fixtures"

const LIVE_POLL_MS = 45_000

export interface UseFixtures {
  data: FixturesBundle | null
  loading: boolean
  error: Error | null
  /** Which gameweek is being shown. */
  gameweek: number | null
  setGameweek: (gw: number) => void
  refresh: () => void
}

export function useFixtures(): UseFixtures {
  const [data, setData] = useState<FixturesBundle | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const [gameweek, setGameweek] = useState<number | null>(null)

  // Tracks the in-flight request so a fast tab-switch doesn't let an
  // older response overwrite a newer one.
  const requestId = useRef(0)

  const load = useCallback(
    async (gw: number | null, { quiet = false } = {}) => {
      const id = ++requestId.current
      if (!quiet) setLoading(true)
      try {
        const url = gw === null ? "/api/fixtures" : `/api/fixtures?gw=${gw}`
        const res = await fetch(url)
        if (!res.ok) throw new Error(`Fixtures unavailable (${res.status})`)
        const bundle = (await res.json()) as FixturesBundle
        if (id !== requestId.current) return
        setData(bundle)
        setError(null)
        // First load: adopt whichever gameweek the server considers
        // current, so the page opens on the one being played.
        setGameweek((prev) => prev ?? bundle.currentGameweek)
      } catch (err) {
        if (id !== requestId.current) return
        // A failed refresh keeps the last good bundle on screen. Blanking
        // a rendered schedule because one poll missed is worse than
        // showing one that is a minute stale.
        if (!quiet) setError(err instanceof Error ? err : new Error(String(err)))
      } finally {
        if (id === requestId.current) setLoading(false)
      }
    },
    [],
  )

  useEffect(() => {
    void load(gameweek)
  }, [gameweek, load])

  const hasLive = !!data?.fixtures.some((f) => f.status === "live" || f.status === "ht")

  useEffect(() => {
    if (!hasLive) return
    const t = setInterval(() => void load(gameweek, { quiet: true }), LIVE_POLL_MS)
    return () => clearInterval(t)
  }, [hasLive, gameweek, load])

  return {
    data,
    loading,
    error,
    gameweek,
    setGameweek,
    refresh: () => void load(gameweek, { quiet: true }),
  }
}
