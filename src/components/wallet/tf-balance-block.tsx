"use client"

// Profile-tab progression strip: $TF balance as the centerpiece +
// streak + achievements count + season placement. The "what have
// you earned" pane.
//
// $TF lives here (not on /cards) because it's the closed-loop
// in-game currency — your progression unit, not your real-money
// asset position. The split mirrors the regulatory shield: Cards
// = tradeable property side; $TF + streak + achievements = closed-
// loop progression side.

import { useEffect, useState } from "react"
import { Flame, Award, Trophy } from "lucide-react"
import Link from "next/link"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { formatTf } from "@/lib/tf-display"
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

export function TfBalanceBlock() {
  const { userId, tfBalance } = useAppStore()
  const authFetch = useAuthFetch()
  const [streak, setStreak] = useState<StreakState | null>(null)
  const [unlockedCount, setUnlockedCount] = useState<number | null>(null)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    fetch(`/api/tf/streak?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: StreakState) => {
        if (!cancelled) setStreak(d)
      })
      .catch(() => { /* non-fatal */ })
    return () => { cancelled = true }
  }, [userId])

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    authFetch(`/api/achievements?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: AchievementsResp) => {
        if (cancelled) return
        if (typeof d.unlockedCount === "number") setUnlockedCount(d.unlockedCount)
        else if (Array.isArray(d.achievements)) setUnlockedCount(d.achievements.length)
      })
      .catch(() => { /* non-fatal */ })
    return () => { cancelled = true }
  }, [userId, authFetch])

  return (
    <div className="grid grid-cols-3 gap-3 md:gap-6">
      <Cell
        label="$TF Balance"
        value={tfBalance != null ? formatTf(tfBalance, { compact: true }) : "—"}
        sub="In-game currency"
        accent
        href="/how-to-play"
        Icon={Trophy}
      />
      <Cell
        label="Streak"
        value={streak ? `Day ${streak.currentStreak}` : "—"}
        sub={streak?.longestStreak ? `Best · ${streak.longestStreak}d` : "Sign in daily"}
        Icon={Flame}
      />
      <Cell
        label="Achievements"
        value={unlockedCount != null ? `${unlockedCount} / 12` : "—"}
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
