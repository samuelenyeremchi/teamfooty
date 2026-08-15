"use client"

// Inline lock countdown chip.
//
// Renders the time remaining until the round's lock_at, color-tinted
// by urgency:
//   - >2h:   muted (default)
//   - <2h:   brand-tinted
//   - <1h:   state-warning amber
//   - locked: state-danger red + lock glyph
//
// Updates every 60s when far out, every 1s when <5m. Used in the
// page chrome on /team and the leaderboard pool widget. The global
// banner that surfaces inside <4h is a separate component (TBD —
// belongs in a shared layout).

import { useEffect, useState } from "react"
import { Clock, AlertTriangle, Lock } from "lucide-react"
import { cn } from "@/lib/utils"

interface LockCountdownProps {
  lockAt: Date | null
  /** Compact variant — drops the icon, uses smaller text. Used inside
   *  table cells or rail chrome where space is tight. */
  compact?: boolean
  className?: string
}

function formatRelative(ms: number): string {
  if (ms <= 0) return "Locked"
  const seconds = Math.floor(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  if (days > 0) return `${days}d ${hours % 24}h`
  if (hours > 0) return `${hours}h ${minutes % 60}m`
  if (minutes > 0) return `${minutes}m`
  return `${seconds}s`
}

export function LockCountdown({ lockAt, compact, className }: LockCountdownProps) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!lockAt) return
    const remaining = lockAt.getTime() - Date.now()
    // High-frequency tick (1s) when <5min remain; otherwise every minute.
    const interval = remaining > 5 * 60_000 ? 60_000 : 1_000
    const id = setInterval(() => setNow(Date.now()), interval)
    return () => clearInterval(id)
  }, [lockAt, now])

  if (!lockAt) return null

  const remaining = lockAt.getTime() - now
  const locked = remaining <= 0
  const urgent = remaining > 0 && remaining < 60 * 60_000           // <1h
  const close = remaining > 60 * 60_000 && remaining < 2 * 60 * 60_000   // <2h

  const Icon = locked ? Lock : urgent ? AlertTriangle : Clock
  const tone = locked
    ? "text-state-danger"
    : urgent
      ? "text-state-warning"
      : close
        ? "text-primary"
        : "text-muted"

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 mono uppercase font-semibold tracking-[0.06em] tab",
        compact ? "text-[9px]" : "text-[10px]",
        tone,
        className,
      )}
      title={lockAt.toLocaleString()}
    >
      {!compact && <Icon className="w-3 h-3" strokeWidth={2.4} />}
      {locked ? (
        <span>Locked</span>
      ) : (
        <span>Locks in {formatRelative(remaining)}</span>
      )}
    </span>
  )
}
