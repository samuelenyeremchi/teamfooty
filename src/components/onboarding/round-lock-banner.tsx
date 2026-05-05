"use client"

// Round-lock active banner — Layer B per design spec round 4.
//
// Sticky top banner that appears globally when the next round-lock is
// within 4 hours. State transitions:
//   >4h     hidden
//   <4h     amber (state-warning soft), normal weight
//   <1h     bold, "47 minutes" anchored as font-display
//   locked  state-info — "Round in play · next swap window opens
//           after final whistle"
//
// One banner per session (dismissable) — re-appears on next session
// if still <4h. Auto-dismisses on lock, replaced by the calmer
// in-play state.
//
// Picks the *earliest* upcoming lock across all 6 active comps. WC
// rounds share the same lock_at across comps so this devolves to one
// timer; spec confirmed "all 6 comps share the same lock window."

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { AlertTriangle, X as XIcon, Clock } from "lucide-react"
import { ACTIVE_COMPETITIONS } from "@/lib/competitions-meta"
import { cn } from "@/lib/utils"

interface RoundInfo {
  id: string
  competitionId: string
  roundLabel: string
  lockAt: string
  firstKickoffAt: string
}

const SESSION_DISMISSED_KEY = "tf-round-lock-banner-dismissed"

function formatRelative(ms: number): string {
  if (ms <= 0) return "0m"
  const minutes = Math.floor(ms / 60_000)
  const hours = Math.floor(minutes / 60)
  if (hours > 0) return `${hours}h ${minutes % 60}m`
  return `${minutes}m`
}

export function RoundLockBanner() {
  // Per-comp current rounds. Vicente's is the comp users actively
  // build for — we fetch its rounds; lock_at is shared across comps.
  const [rounds, setRounds] = useState<RoundInfo[]>([])
  const [now, setNow] = useState(() => Date.now())
  // Lazy init from sessionStorage so we don't have to setDismissed in
  // an effect after the initial render. SSR-safe via the typeof guard.
  const [dismissed, setDismissed] = useState(() =>
    typeof window !== "undefined" && Boolean(window.sessionStorage.getItem(SESSION_DISMISSED_KEY)),
  )

  // Fetch each active comp's current round once. The drawer of rounds
  // is small (≤ 8 per comp); aggregate client-side.
  useEffect(() => {
    let cancelled = false
    Promise.all(
      ACTIVE_COMPETITIONS.map((c) =>
        fetch(`/api/competition-rounds?compId=${c.id}`)
          .then((r) => r.json())
          .then((d: { rounds?: RoundInfo[] }) => d.rounds ?? [])
          .catch(() => [] as RoundInfo[]),
      ),
    ).then((all) => {
      if (cancelled) return
      const flat: RoundInfo[] = []
      for (const list of all) {
        for (const r of list) flat.push(r)
      }
      setRounds(flat)
    })
    return () => { cancelled = true }
  }, [])

  // Tick the clock — once per minute when far out, every second when <5m.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])

  // Earliest upcoming lock across all rounds.
  const nextLock = useMemo(() => {
    const upcoming = rounds
      .map((r) => ({ ...r, lockMs: new Date(r.lockAt).getTime() }))
      .filter((r) => r.lockMs > now - 30 * 60_000)  // include "just locked"
      .sort((a, b) => a.lockMs - b.lockMs)
    return upcoming[0] ?? null
  }, [rounds, now])

  if (dismissed || !nextLock) return null

  const remaining = nextLock.lockMs - now
  const inPlay = remaining <= 0 && remaining > -30 * 60_000

  // >4h: don't render. Locked >30min ago: don't render either —
  // the moment has passed, banner just adds chrome noise.
  if (remaining > 4 * 60 * 60_000) return null
  if (remaining < -30 * 60_000) return null

  const tier = inPlay ? "in-play"
    : remaining < 60 * 60_000 ? "urgent"
    : "warning"

  const handleDismiss = () => {
    setDismissed(true)
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(SESSION_DISMISSED_KEY, "1")
    }
  }

  if (tier === "in-play") {
    return (
      <div
        role="status"
        className={cn(
          "sticky top-0 md:top-0 z-30 border-b border-border-subtle px-4 md:px-10 py-2",
          "bg-state-info/5 text-text-secondary flex items-center gap-3",
        )}
      >
        <Clock className="w-4 h-4 text-text-secondary shrink-0" strokeWidth={2} />
        <span className="text-xs">
          <strong className="text-text-primary">{nextLock.roundLabel} in play</strong> · next swap window opens after the final whistle
        </span>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss"
          className="ml-auto text-muted hover:text-text-primary transition-colors p-1"
        >
          <XIcon className="w-3.5 h-3.5" strokeWidth={2.4} />
        </button>
      </div>
    )
  }

  return (
    <div
      role="status"
      className={cn(
        "sticky top-0 md:top-0 z-30 border-b px-4 md:px-10 py-2.5 flex items-start gap-3",
        tier === "urgent"
          ? "bg-state-warning/15 border-state-warning/40"
          : "bg-state-warning/8 border-state-warning/25",
      )}
    >
      <AlertTriangle
        className={cn(
          "shrink-0 mt-0.5 text-state-warning",
          tier === "urgent" ? "w-5 h-5" : "w-4 h-4",
        )}
        strokeWidth={2}
      />
      <div className="flex-1 min-w-0">
        <p className={cn("text-text-primary text-sm leading-tight", tier === "urgent" && "font-semibold")}>
          {nextLock.roundLabel} locks in{" "}
          <span className={cn(
            tier === "urgent" ? "font-display tab text-base" : "tab font-semibold",
          )}>
            {formatRelative(remaining)}
          </span>
          {" — customize your picks now"}
        </p>
        <p className="text-muted text-[11px] mt-0.5 leading-tight hidden sm:block">
          All 6 comps share the same lock window
        </p>
      </div>
      <Link
        href="/team"
        className="shrink-0 inline-flex items-center gap-1.5 mono uppercase text-[10px] tracking-[0.06em] font-semibold text-primary hover:text-brand-emphasis transition-colors px-2 py-1 rounded-md bg-primary/10"
      >
        Customize
      </Link>
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Dismiss"
        className="shrink-0 text-muted hover:text-text-primary transition-colors p-1"
      >
        <XIcon className="w-3.5 h-3.5" strokeWidth={2.4} />
      </button>
    </div>
  )
}
