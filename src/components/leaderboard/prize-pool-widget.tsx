"use client"

// Per-competition rewards pool widget.
//
// Renders the comp's accrued $TF (5% USD marketplace fees × 777),
// paid-out total, and "Top N paid" derived from active-user count.
// Used on /leaderboard and (optionally) on the team-page comp
// summary card. Same component, two render sizes ("full" /
// "compact").
//
// Live-ish — reads from /api/competition-pool which serves the
// trade-fee trigger's running total in USD. The widget converts to
// $TF for display at the 777:1 peg. Polled on a 30s interval to
// catch new accrual.

import { useEffect, useState } from "react"
import { SeasonZeroBadge } from "@/components/ui/season-zero-badge"
import { cn } from "@/lib/utils"
import { TF_PER_USD, formatTf } from "@/lib/tf-display"

interface PoolData {
  accruedUsdc: number
  paidOutUsdc: number
  pendingPayoutUsdc: number
  activeUsers: number
  placesPaid: number
}

// Re-export so the parent Leaderboard can type its prop forwarding
// without re-declaring the shape.
export type PrizePoolWidgetData = PoolData

interface PrizePoolWidgetProps {
  compId: string
  size?: "full" | "compact"
  /**
   * Optional preloaded snapshot. When provided the live fetch +
   * 30s poll are skipped and the widget renders against this row
   * directly — used by /dev/preview to drive the surface against
   * deterministic mock data. Production callers leave it undefined.
   */
  initialData?: PoolData
  className?: string
}

export function PrizePoolWidget({ compId, size = "full", initialData, className }: PrizePoolWidgetProps) {
  const usePreloaded = initialData !== undefined
  const [data, setData] = useState<PoolData | null>(initialData ?? null)
  const [loading, setLoading] = useState(!usePreloaded)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (usePreloaded) return
    let cancelled = false

    const fetchPool = async () => {
      try {
        const res = await fetch(`/api/competition-pool?compId=${encodeURIComponent(compId)}`)
        if (!res.ok) throw new Error(`status ${res.status}`)
        const d = await res.json()
        if (cancelled) return
        setData({
          accruedUsdc: Number(d.accruedUsdc) || 0,
          paidOutUsdc: Number(d.paidOutUsdc) || 0,
          pendingPayoutUsdc: Number(d.pendingPayoutUsdc) || 0,
          activeUsers: Number(d.activeUsers) || 0,
          placesPaid: Number(d.placesPaid) || 0,
        })
        setError(false)
      } catch {
        if (!cancelled) setError(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchPool()
    const interval = setInterval(fetchPool, 30_000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [compId, usePreloaded])

  if (loading) {
    return (
      <div
        className={cn(
          "rounded-md border border-border-subtle bg-surface-elevated",
          size === "compact" ? "px-3 py-2" : "px-5 py-4",
          className,
        )}
      >
        <div className="text-muted text-xs">Loading pool…</div>
      </div>
    )
  }

  if (error || !data) {
    return (
      <div
        className={cn(
          "rounded-md border border-state-danger/30 bg-state-danger/5",
          size === "compact" ? "px-3 py-2" : "px-5 py-4",
          className,
        )}
      >
        <div className="text-state-danger text-xs">Pool unavailable</div>
      </div>
    )
  }

  // Underlying field is USD accrued from 5% marketplace fees; convert
  // to $TF for display at the closed-loop peg.
  const accrued = formatTf(Math.floor(data.accruedUsdc * TF_PER_USD), { compact: true })
  const placesLabel = data.placesPaid > 0
    ? `Top ${data.placesPaid.toLocaleString()} paid`
    : "Pool seeding"

  if (size === "compact") {
    return (
      <div
        className={cn(
          "inline-flex items-center gap-3 rounded-md border border-border-subtle",
          "bg-brand-soft/40 px-3 py-1.5",
          className,
        )}
      >
        <div>
          <div className="eyebrow eyebrow-acid text-[8px]">Pool</div>
          <div className="serif tab text-base leading-none mt-0.5 text-text-primary">
            {accrued}
          </div>
        </div>
        <div className="border-l border-border-subtle pl-3">
          <div className="eyebrow text-[8px]">Paid</div>
          <div className="mono tab text-[11px] mt-0.5 text-text-secondary">
            {placesLabel}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        "rounded-md border p-5",
        className,
      )}
      style={{
        borderColor: "var(--brand-soft)",
        background: "linear-gradient(180deg, var(--brand-soft) 0%, transparent 100%)",
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="eyebrow eyebrow-acid">Rewards Pool</div>
          <div className="serif tab text-3xl md:text-4xl leading-none mt-1.5 text-text-primary">
            {accrued}
          </div>
          <div className="mt-2">
            <SeasonZeroBadge size="xs" />
          </div>
          <p className="text-[11px] text-muted mt-2 leading-snug max-w-[42ch]">
            Distributed at season-end as $TF + exclusive non-tradable cards to top finishers. $TF buys packs, Forge tickets, and tournament entries.
          </p>
        </div>
      </div>
    </div>
  )
}
