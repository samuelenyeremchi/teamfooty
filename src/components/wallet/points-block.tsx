"use client"

// Profile-tab progression strip: points balance as the centerpiece +
// streak + achievements count + season placement. The "what have you
// earned" pane.
//
// Points live here rather than on /cards because they're a
// progression unit, not an asset position. Cards are the tradeable
// property side; points, streak and achievements are the progression
// side. Points accrue and never leave — there is no spend path — so
// they belong next to the other things you accumulate by showing up.

import { useEffect, useState } from "react"
import { Flame, Award, Trophy } from "lucide-react"
import Link from "next/link"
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

interface AchievementsResp {
  achievements?: Array<{ achievement_id: string }>
  unlockedCount?: number
  totalCount?: number
}

const STREAK_DENOMINATOR = 30 // matches STREAK_MAX_DAY in points-display.ts

export function PointsBlock() {
  const { userId, pointsBalance } = useAppStore()
  const authFetch = useAuthFetch()
  const [streak, setStreak] = useState<StreakState | null>(null)
  const [unlockedCount, setUnlockedCount] = useState<number | null>(null)
  const [totalCount, setTotalCount] = useState<number>(12)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    // authFetch (not plain fetch) — the streak endpoint is
    // auth-gated; plain fetch 401s in production and the cell
    // would render "Day undefined" off the error response.
    authFetch(`/api/points/streak?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: StreakState) => {
        // Defensive: only accept payloads that look like StreakState.
        // Error responses ({ error: "..." }) are truthy objects whose
        // currentStreak field is undefined — rendering "Day undefined".
        if (!cancelled && typeof d?.currentStreak === "number") setStreak(d)
      })
      .catch(() => { /* non-fatal */ })
    return () => { cancelled = true }
  }, [userId, authFetch])

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    authFetch(`/api/achievements?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: AchievementsResp) => {
        if (cancelled) return
        if (typeof d.unlockedCount === "number") setUnlockedCount(d.unlockedCount)
        else if (Array.isArray(d.achievements)) setUnlockedCount(d.achievements.length)
        if (typeof d.totalCount === "number" && d.totalCount > 0) setTotalCount(d.totalCount)
      })
      .catch(() => { /* non-fatal */ })
    return () => { cancelled = true }
  }, [userId, authFetch])

  // Streak value — uses the same "X / Y" format as the achievements
  // cell so the strip reads consistently. Day 0 shown as "0 / 30" so
  // new users see the cap upfront. Loading state stays as "—".
  const streakValue = streak
    ? `${streak.currentStreak} / ${STREAK_DENOMINATOR}`
    : "—"
  const streakSub = streak?.longestStreak
    ? `Best · ${streak.longestStreak}d`
    : streak
      ? "Sign in daily"
      : "Sign in daily"

  return (
    <div className="grid grid-cols-3 gap-3 md:gap-6">
      <Cell
        label="Points"
        value={pointsBalance != null ? formatPoints(pointsBalance, { compact: true }) : "—"}
        sub="In-game currency"
        accent
        href="/how-to-play"
        Icon={Trophy}
      />
      <Cell
        label="Streak"
        value={streakValue}
        sub={streakSub}
        Icon={Flame}
      />
      <Cell
        label="Achievements"
        value={unlockedCount != null ? `${unlockedCount} / ${totalCount}` : "—"}
        sub="Unlocked"
        Icon={Award}
        align="right"
      />
    </div>
  )
}

function Cell({
  label, value, sub, accent, align, Icon, href,
}: {
  label: string
  value: string
  sub: string
  accent?: boolean
  align?: "right"
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
  href?: string
}) {
  const alignment = align === "right" ? "items-end text-right" : ""
  const body = (
    <div className={cn("flex flex-col gap-1 min-w-0", alignment)}>
      <p className="mono text-[10px] text-muted tracking-widest uppercase truncate inline-flex items-center gap-1.5">
        <Icon className="w-3 h-3" strokeWidth={2} aria-hidden />
        {label}
      </p>
      <p
        className={cn(
          "font-display tab text-2xl md:text-3xl leading-none mt-1 truncate",
          accent ? "text-primary" : "text-foreground",
        )}
      >
        {value}
      </p>
      <p className="mono text-[9px] text-muted/70 tracking-wider truncate">{sub}</p>
    </div>
  )
  if (href) {
    return (
      <Link href={href} className="block hover:opacity-80 transition-opacity">
        {body}
      </Link>
    )
  }
  return body
}
