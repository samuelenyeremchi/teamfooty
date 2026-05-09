"use client"

// Team page Logs section. Bar chart of the user's points per round
// in the selected comp. Reuses MatchLogChart with one event per
// round (mapped from /api/user-comp-scores).
//
// Pre-tournament: empty state "No matchdays played yet · Updates
// after each fixture" (per design spec round 3).

import { useEffect, useState } from "react"
import { MatchLogChart, type MatchLogChartEvent } from "@/components/ui/match-log-chart"
import { cn } from "@/lib/utils"

interface UserCompScoreSeriesItem {
  roundId: string
  roundLabel: string
  roundNumber: number
  stage: "group" | "knockout"
  lockAt: string
  points: number
  hasPlayed: boolean
}

interface LogsSectionProps {
  compId: string
  userId: string | null
  /**
   * Optional preloaded series. When provided the live fetch is
   * skipped and the chart renders against these rows directly —
   * used by /dev/preview to drive the surface against deterministic
   * mock data. Production callers leave it undefined.
   */
  initialSeries?: UserCompScoreSeriesItem[]
  initialTotalPoints?: number
  className?: string
}

export function LogsSection({ compId, userId, initialSeries, initialTotalPoints, className }: LogsSectionProps) {
  const usePreloaded = initialSeries !== undefined
  // Lazy init — when there's no userId or initialSeries was supplied,
  // we skip the network and start with a settled state so the effect
  // doesn't have to setState synchronously (which trips React 19's
  // set-state-in-effect lint).
  const [series, setSeries] = useState<UserCompScoreSeriesItem[] | null>(() =>
    usePreloaded ? initialSeries! : userId ? null : [],
  )
  const [loading, setLoading] = useState(() => !usePreloaded && Boolean(userId))
  const [totalPoints, setTotalPoints] = useState(() => initialTotalPoints ?? 0)

  useEffect(() => {
    if (usePreloaded) return
    if (!userId) return
    let cancelled = false
    fetch(`/api/user-comp-scores?compId=${compId}&userId=${userId}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return
        setSeries(Array.isArray(d?.series) ? d.series : [])
        setTotalPoints(Number(d?.totalPoints) || 0)
      })
      .catch(() => { if (!cancelled) setSeries([]) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [compId, userId, usePreloaded])

  // Show only rounds whose lock has passed (in-play / completed).
  // Pre-tournament: series filters to empty array.
  const playedRounds = (series ?? []).filter((r) => r.hasPlayed)

  const events: MatchLogChartEvent[] = playedRounds.map((r) => ({
    matchId: r.roundId,
    label: r.roundLabel,
    opponentTla: null,
    totalPoints: r.points,
    goals: 0,
    assists: 0,
    manOfTheMatch: false,
    yellowCards: 0,
    redCards: 0,
  }))

  return (
    <section className={cn("space-y-3", className)}>
      <div className="flex items-center justify-between">
        <div>
          <h3 className="eyebrow">Logs · points per round</h3>
        </div>
        {playedRounds.length > 0 && (
          <div className="text-right">
            <p className="mono text-[9px] text-muted tracking-[0.06em] uppercase">Total</p>
            <p className="serif tab text-lg text-primary leading-none">
              {Math.round(totalPoints * 10) / 10}
            </p>
          </div>
        )}
      </div>
      <MatchLogChart
        events={events}
        loading={loading}
        emptyTitle="No matchdays played yet"
        emptySubtitle="Updates after each fixture"
      />
    </section>
  )
}
