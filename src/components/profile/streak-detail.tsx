"use client"

// Expanded streak detail on /profile. Same data source as the
// dashboard StreakChip, different presentation: current position +
// longest run + total claims + a 30-day milestone preview the user
// can scrub mentally ("how far until Day 7? how many points for Day
// 30?").
//
// Read-only here — the actual claim CTA lives on the dashboard
// StreakChip so the streak's primary surface (daily landing-page
// reward) stays in the daily-return path, not buried on /profile.

import { useEffect, useState } from "react"
import { Flame } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { formatPoints, STREAK_REWARDS, STREAK_MAX_DAY, STREAK_REWARD_AT_CAP } from "@/lib/points-display"
import { cn } from "@/lib/utils"

interface StreakState {
  currentStreak: number
  longestStreak: number
  lastClaimAt: string | null
  canClaimToday: boolean
  nextReward: number
  nextStreakLength: number
}

const MILESTONES = [3, 7, 14, 21, 30]

export function StreakDetail() {
  const { userId } = useAppStore()
  const authFetch = useAuthFetch()
  const [state, setState] = useState<StreakState | null>(null)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    authFetch(`/api/points/streak?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: StreakState) => {
        // Guard against 401/error payloads that would render
        // currentStreak as undefined downstream.
        if (!cancelled && typeof d?.currentStreak === "number") setState(d)
      })
      .catch(() => { /* non-fatal */ })
    return () => { cancelled = true }
  }, [userId, authFetch])

  if (!state) return null

  return (
    <section className="bg-card border border-card-border rounded-lg p-5 md:p-6">
      <div className="flex items-baseline justify-between mb-3">
        <div>
          <h2 className="font-display text-xl md:text-2xl text-text-primary tracking-tight inline-flex items-center gap-2">
            <Flame className="w-5 h-5 text-primary" strokeWidth={2} aria-hidden />
            Daily streak
          </h2>
          <p className="mono text-[10px] text-muted tracking-[0.14em] uppercase mt-0.5">
            Sign in every day to extend
          </p>
        </div>
        <div className="text-right">
          <p className="font-display tab text-3xl text-primary leading-none">
            Day {state.currentStreak}
          </p>
          <p className="mono text-[10px] text-muted tracking-wider mt-1">
            Best · {state.longestStreak}
          </p>
        </div>
      </div>

      {/* Milestone preview rail */}
      <div className="mt-5">
        <p className="mono uppercase text-[10px] tracking-[0.14em] text-muted mb-2">
          Milestones
        </p>
        <div className="grid grid-cols-5 gap-2">
          {MILESTONES.map((day) => {
            const reward = day <= STREAK_MAX_DAY
              ? (STREAK_REWARDS[day] ?? 0)
              : STREAK_REWARD_AT_CAP
            const reached = state.currentStreak >= day
            return (
              <div
                key={day}
                className={cn(
                  "flex flex-col items-center gap-1 p-2.5 rounded-md border min-w-0",
                  reached
                    ? "border-primary/40 bg-primary/5"
                    : "border-border-subtle bg-surface-base",
                )}
              >
                <p className={cn(
                  "mono uppercase text-[10px] tracking-[0.14em]",
                  reached ? "text-primary" : "text-muted",
                )}>
                  Day {day}
                </p>
                <p className={cn(
                  "mono tab text-[12px]",
                  reached ? "text-foreground" : "text-muted/80",
                )}>
                  {formatPoints(reward)}
                </p>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
