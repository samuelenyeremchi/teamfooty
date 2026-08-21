"use client"

// Achievements gallery on /profile.
//
// Reads the full catalog + per-user unlock state from
// /api/achievements and renders a grid of tiles split into
// "Unlocked" and "Locked" sections. Unlocked tiles show the
// unlock timestamp + points earned. Locked tiles show the points
// reward as a target so the user knows what's at stake.
//
// Categories (onboarding / streak / forge / competition /
// collection) drive a subtle icon-color hint per tile.

import { useEffect, useState } from "react"
import {
  Flame,
  Sparkles,
  Trophy,
  Users,
  ShoppingBag,
  Lock,
  CheckCircle2,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { formatPoints } from "@/lib/points-display"
import { cn } from "@/lib/utils"

interface Achievement {
  id: string
  title: string
  description: string
  pointsReward: number
  category: string
  displayOrder: number
  unlocked: boolean
  unlockedAt: string | null
}

const CATEGORY_META: Record<string, { Icon: LucideIcon; tint: string }> = {
  onboarding: { Icon: Sparkles, tint: "var(--brand)" },
  streak: { Icon: Flame, tint: "var(--rank-elite)" },
  forge: { Icon: ShoppingBag, tint: "var(--rank-firstteam)" },
  competition: { Icon: Trophy, tint: "var(--rank-worldclass)" },
  collection: { Icon: Users, tint: "var(--rank-squad)" },
}

export function AchievementsGallery() {
  const { userId } = useAppStore()
  const authFetch = useAuthFetch()
  const [achievements, setAchievements] = useState<Achievement[] | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!userId) {
      // No user → nothing to fetch. Stop the spinner. The set-state-
      // in-effect rule targets cascading-renders from sync updates;
      // this is a one-shot termination, not a render cascade.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoading(false)
      return
    }
    let cancelled = false
    authFetch(`/api/achievements?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: { achievements?: Achievement[] }) => {
        if (cancelled) return
        setAchievements(d.achievements ?? [])
      })
      .catch(() => { if (!cancelled) setAchievements([]) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [userId, authFetch])

  if (loading) {
    return (
      <section className="bg-card border border-card-border rounded-lg p-5">
        <p className="text-muted text-sm">Loading achievements…</p>
      </section>
    )
  }

  if (!achievements || achievements.length === 0) {
    return null
  }

  const unlocked = achievements.filter((a) => a.unlocked)
  const locked = achievements.filter((a) => !a.unlocked)
  const totalPointsEarned = unlocked.reduce((sum, a) => sum + a.pointsReward, 0)

  return (
    <section className="bg-card border border-card-border rounded-lg p-5 md:p-6">
      <div className="flex items-baseline justify-between mb-4">
        <div>
          <h2 className="font-display text-xl md:text-2xl text-text-primary tracking-tight">
            Achievements
          </h2>
          <p className="mono text-[10px] text-muted tracking-[0.14em] uppercase mt-0.5">
            {unlocked.length} of {achievements.length} unlocked · {formatPoints(totalPointsEarned, { compact: true })} pts earned
          </p>
        </div>
      </div>

      {/* Unlocked section */}
      {unlocked.length > 0 && (
        <div className="mb-6">
          <p className="mono uppercase text-[10px] tracking-[0.18em] text-primary font-semibold mb-3">
            Unlocked
          </p>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-3">
            {unlocked.map((a) => (
              <Tile key={a.id} achievement={a} />
            ))}
          </div>
        </div>
      )}

      {/* Locked section */}
      {locked.length > 0 && (
        <div>
          <p className="mono uppercase text-[10px] tracking-[0.18em] text-muted font-semibold mb-3">
            Locked
          </p>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-3">
            {locked.map((a) => (
              <Tile key={a.id} achievement={a} />
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

function Tile({ achievement }: { achievement: Achievement }) {
  const meta = CATEGORY_META[achievement.category] ?? CATEGORY_META.onboarding
  const Icon = achievement.unlocked ? meta.Icon : Lock
  return (
    <div
      className={cn(
        "relative flex flex-col gap-2 p-3 rounded-md border min-h-[120px]",
        achievement.unlocked
          ? "border-primary/30 bg-primary/5"
          : "border-border-subtle bg-surface-base opacity-70",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div
          className={cn(
            "w-8 h-8 rounded-md flex items-center justify-center shrink-0",
            achievement.unlocked ? "" : "opacity-60",
          )}
          style={{
            backgroundColor: achievement.unlocked
              ? `color-mix(in oklch, ${meta.tint} 18%, transparent)`
              : "var(--surface-elevated)",
          }}
          aria-hidden
        >
          <Icon
            className="w-4 h-4"
            strokeWidth={1.75}
            style={{ color: achievement.unlocked ? meta.tint : "var(--text-tertiary)" }}
          />
        </div>
        {achievement.unlocked && (
          <CheckCircle2 className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
        )}
      </div>
      <div className="min-w-0">
        <p className="text-text-primary text-[13px] font-semibold leading-tight truncate">
          {achievement.title}
        </p>
        <p className="text-muted text-[11px] leading-snug mt-0.5 line-clamp-2">
          {achievement.description}
        </p>
      </div>
      {achievement.pointsReward > 0 && (
        <p
          className={cn(
            "mono tab text-[11px] mt-auto",
            achievement.unlocked ? "text-primary" : "text-muted",
          )}
        >
          {formatPoints(achievement.pointsReward)}
        </p>
      )}
    </div>
  )
}
