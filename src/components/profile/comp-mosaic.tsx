"use client"

// Profile stats mosaic — comp-aware version of the legacy 3-cell
// Points/Cards/Squad block. Drives off a CompDropdown so the user
// can pick which comp's stats to view.
//
// Per design spec round 2:
//   - Points: comp-scoped (sum across all rounds for the selected comp)
//   - Cards: global (inventory size doesn't scope per-comp)
//   - Season Pool: comp-scoped (selected comp's accrued mock-USDC)
//   - Your Tier: comp-scoped — derived from rank vs placesPaid;
//     reframed to "Pool Share Est." for stat comps (Tier III · 2
//     Elite cards is a Vicente's-only Season-Zero concept)

import { useEffect, useState } from "react"
import { CompDropdown } from "@/components/ui/comp-dropdown"
import {
  ACTIVE_COMPETITIONS,
  DEFAULT_COMP_ID,
  getCompMeta,
} from "@/lib/competitions-meta"
import { useAppStore } from "@/lib/store"
import { estimateUserShare } from "@/lib/payout-curve"
import { formatCurrency } from "@/lib/utils"
import type { PlayerCard } from "@/types"

interface ProfileCompMosaicProps {
  cards: PlayerCard[]
  startersAssigned: number
  benchFilled: number
  userPoints: { total: number; group: number; knockout: number; weighted: number }
}

interface CompSnapshot {
  // user-scoped
  points: number
  rank: number | null
  // comp-scoped
  poolUsdc: number
  activeUsers: number
  placesPaid: number
}

export function ProfileCompMosaic({ cards }: ProfileCompMosaicProps) {
  const { userId } = useAppStore()
  const [compId, setCompId] = useState<string>(DEFAULT_COMP_ID)
  const [snap, setSnap] = useState<CompSnapshot | null>(null)
  const [loading, setLoading] = useState(true)

  // Fetch snapshot for the selected comp. Two endpoints in parallel:
  // /api/leaderboard for rank+points, /api/competition-pool for pool
  // accrual + active-user count + placesPaid.
  useEffect(() => {
    if (!userId) {
      setSnap(null); setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    Promise.all([
      fetch(`/api/leaderboard?compId=${compId}&userId=${userId}&limit=1`).then((r) => r.json()),
      fetch(`/api/competition-pool?compId=${compId}`).then((r) => r.json()),
    ])
      .then(([lb, pool]) => {
        if (cancelled) return
        setSnap({
          points: Number(lb?.userEntry?.points) || 0,
          rank: lb?.userEntry?.rank ?? null,
          poolUsdc: Number(pool?.accruedUsdc) || 0,
          activeUsers: Number(pool?.activeUsers) || 0,
          placesPaid: Number(pool?.placesPaid) || 0,
        })
      })
      .catch(() => { if (!cancelled) setSnap(null) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [compId, userId])

  const comp = getCompMeta(compId)
  const isLineup = comp?.kind === "lineup"

  // Tier label — Vicente's keeps the legacy "Tier III · 2 Elite cards"
  // S0 placeholder; stat comps show "Pool Share Est." derived from
  // the user's rank against the comp's pool curve.
  const tierLabel = isLineup ? "Your tier" : "Pool share est."
  const tierValue = (() => {
    if (!snap || loading) return "—"
    if (isLineup) {
      // Season Zero placeholder — real tier logic ships post-WC.
      return "Tier III"
    }
    if (!snap.rank || snap.placesPaid === 0 || snap.poolUsdc === 0) return "—"
    // Use full pool as the estimate basis (live preview if user
    // sustains current rank to final settlement).
    const est = estimateUserShare(snap.poolUsdc, snap.rank, snap.placesPaid)
    return est > 0 ? formatCurrency(est) : "—"
  })()
  const tierSub = isLineup
    ? "2 Elite cards · S0"
    : snap?.rank ? `Rank #${snap.rank.toLocaleString()}` : "Outside paying"

  return (
    <div>
      <div className="flex items-center justify-between mb-2.5">
        <div className="eyebrow">Stats</div>
        <CompDropdown
          mode="pill"
          selectedKey={compId}
          options={ACTIVE_COMPETITIONS.map((c) => ({ key: c.id, label: c.name }))}
          onChange={setCompId}
        />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-border-subtle border border-border-subtle rounded-lg overflow-hidden">
        <Cell
          label="Points"
          value={loading ? "…" : (snap?.points ?? 0).toLocaleString()}
          tone="brand"
          sub={snap?.rank ? `Rank #${snap.rank.toLocaleString()}` : "Earn in matches"}
        />
        <Cell
          label="Cards"
          value={String(cards.length)}
          sub={cards.length === 22 ? "at cap" : "/ 22"}
        />
        <Cell
          label="Season Pool"
          value={loading ? "…" : formatCurrency(snap?.poolUsdc ?? 0)}
          sub={snap?.activeUsers ? `${snap.activeUsers.toLocaleString()} active` : "—"}
        />
        <Cell
          label={tierLabel}
          value={tierValue}
          sub={tierSub}
        />
      </div>
    </div>
  )
}

function Cell({
  label, value, sub, tone,
}: {
  label: string
  value: string
  sub?: string
  tone?: "brand"
}) {
  return (
    <div className="bg-surface-raised px-4 py-3 md:py-4">
      <div className="eyebrow text-[9px]">{label}</div>
      <div
        className="serif tab text-[20px] md:text-2xl leading-none mt-1.5"
        style={{ color: tone === "brand" ? "var(--brand)" : "var(--text-primary)" }}
      >
        {value}
      </div>
      {sub && (
        <div className="mono text-[9px] text-muted/80 tracking-[0.06em] mt-1.5 truncate">
          {sub}
        </div>
      )}
    </div>
  )
}
