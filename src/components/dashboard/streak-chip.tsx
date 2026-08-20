"use client"

// Daily sign-in streak chip.
//
// Sits at the top of the dashboard (above the carousel) and renders
// the user's streak position + a "claim" CTA when today's reward
// is available. Auto-hides for signed-out users and shrinks to a
// passive "Day N · 1,250 pts earned" pill on days the user has
// already claimed.
//
// State machine:
//   loading      → skeleton-y placeholder
//   claimable    → big "Claim X pts" button + streak position
//   claimed      → quiet "Day N · come back tomorrow" pill
//   no-streak    → "Day 1 · 100 pts · Sign in to start" CTA (same
//                  shape as claimable for first-time users)
//
// The component drives its own fetch state (no parent prop drilling).
// On successful claim, locally updates the in-store points balance so
// the sidebar re-renders without a separate roundtrip.

import { useEffect, useState, useCallback } from "react"
import { Flame, Loader2 } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { formatPoints } from "@/lib/points-display"
import { cn } from "@/lib/utils"

interface StreakState {
  currentStreak: number
  longestStreak: number
  lastClaimAt: string | null
  canClaimToday: boolean
  nextReward: number
  nextStreakLength: number
}

interface ClaimResponse {
  success: boolean
  claimed: boolean
  pointsReward: number
  newStreakLength: number
  newBalance?: number
  achievement?: {
    granted: boolean
    achievement: { id: string; title: string; description: string } | null
    pointsReward: number
  } | null
  error?: string
}

export function StreakChip() {
  const { userId, isAuthenticated, setPointsBalance } = useAppStore()
  const authFetch = useAuthFetch()
  const [state, setState] = useState<StreakState | null>(null)
  const [claiming, setClaiming] = useState(false)
  const [recentClaim, setRecentClaim] = useState<ClaimResponse | null>(null)

  // Initial peek — fetches current streak state without claiming.
  // Uses authFetch (not plain fetch) because the streak endpoint is
  // auth-gated; plain fetch would 401 in production where Privy is
  // configured.
  useEffect(() => {
    if (!isAuthenticated || !userId) return
    let cancelled = false
    authFetch(`/api/points/streak?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: StreakState) => {
        // Guard against error-shape responses ({ error: "..." } from
        // 401/500). The state machine downstream assumes
        // currentStreak is a number; an error object's missing field
        // would render "Day undefined".
        if (!cancelled && typeof d?.currentStreak === "number") setState(d)
      })
      .catch(() => {
        // Non-fatal — the chip just doesn't render.
      })
    return () => { cancelled = true }
  }, [userId, isAuthenticated, authFetch])

  const handleClaim = useCallback(async () => {
    if (!userId || claiming) return
    setClaiming(true)
    try {
      const res = await authFetch("/api/points/streak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      })
      const data: ClaimResponse = await res.json()
      if (!res.ok || !data.success) {
        // Silent fail — surface via toast in a later UX pass.
        return
      }
      setRecentClaim(data)
      // Push new balance into the store immediately so the sidebar
      // updates without a separate /api/points round-trip.
      if (typeof data.newBalance === "number") {
        setPointsBalance(data.newBalance)
      }
      // Refresh local state so the chip flips to the claimed view.
      setState({
        currentStreak: data.newStreakLength,
        longestStreak: Math.max(state?.longestStreak ?? 0, data.newStreakLength),
        lastClaimAt: new Date().toISOString(),
        canClaimToday: false,
        nextReward: 0,
        nextStreakLength: data.newStreakLength,
      })
    } finally {
      setClaiming(false)
    }
  }, [userId, claiming, authFetch, setPointsBalance, state?.longestStreak])

  // Don't render for guests or while we don't have state yet.
  if (!isAuthenticated || !userId || !state) return null

  // Claimable view (active claim CTA).
  if (state.canClaimToday) {
    return (
      <div className="px-4 md:px-6 pt-3">
        <button
          type="button"
          onClick={handleClaim}
          disabled={claiming}
          className={cn(
            "w-full md:w-auto inline-flex items-center gap-3 rounded-full pl-3 pr-1.5 py-1",
            "bg-card border border-card-border text-xs transition-colors",
            "hover:border-primary/40 hover:bg-card/80 disabled:opacity-60",
          )}
          aria-label={`Claim daily ${state.nextReward} points`}
        >
          <span className="inline-flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-primary" strokeWidth={2} aria-hidden />
            <span className="mono uppercase text-[10px] text-muted tracking-[0.18em]">
              Day {state.nextStreakLength} · Daily streak
            </span>
          </span>
          <span className="flex-1 min-w-0 text-foreground/90 truncate text-center md:text-left">
            Claim {formatPoints(state.nextReward)} pts
          </span>
          <span
            className={cn(
              "shrink-0 px-3 py-1 rounded-full text-[11px] font-semibold",
              "bg-primary text-primary-foreground",
            )}
          >
            {claiming ? <Loader2 className="w-3 h-3 animate-spin" /> : "Claim"}
          </span>
        </button>
      </div>
    )
  }

  // Claimed view (passive pill).
  return (
    <div className="px-4 md:px-6 pt-3">
      <div className="inline-flex items-center gap-2 bg-card/60 border border-card-border rounded-full pl-3 pr-3 py-1 text-xs">
        <Flame className="w-3.5 h-3.5 text-primary/70" strokeWidth={2} aria-hidden />
        <span className="mono uppercase text-[10px] text-muted tracking-[0.18em]">
          Day {state.currentStreak} · streak active
        </span>
        <span className="text-foreground/70 text-[11px]">
          {recentClaim?.pointsReward
            ? `+${formatPoints(recentClaim.pointsReward)} pts today`
            : "Come back tomorrow"}
        </span>
      </div>
    </div>
  )
}
