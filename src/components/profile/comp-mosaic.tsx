"use client"

// Profile Standing block — comp-aware 2x2 stat grid plus a reward-tier
// row underneath. The grid cells are Points / Cards / Season Pool /
// Rank, all comp-scoped except Cards (inventory size is global). The
// reward-tier row reads "Tier X · top Y%" with a progress bar showing
// distance to the next tier — same vocabulary as the pre-pivot tier
// card, kept here as a Season-Zero placeholder pending the live tier
// engine.

import { useEffect, useState } from "react"
import { CompDropdown } from "@/components/ui/comp-dropdown"
import { SeasonZeroBadge } from "@/components/ui/season-zero-badge"
import {
  ACTIVE_COMPETITIONS,
  DEFAULT_COMP_ID,
} from "@/lib/competitions-meta"
import { useAppStore } from "@/lib/store"
import { TF_PER_USD, formatTf } from "@/lib/tf-display"
import type { PlayerCard } from "@/types"

interface ProfileCompMosaicProps {
  cards: PlayerCard[]
  startersAssigned: number
  benchFilled: number
  userPoints: { total: number; group: number; knockout: number; weighted: number }
}

interface CompSnapshot {
  points: number
  rank: number | null
  poolUsdc: number
  activeUsers: number
  placesPaid: number
}

interface TierInfo {
  label: string         // "Tier III"
  topPct: number | null // 12 → "top 12%"
  progressPct: number   // 0..100 toward next tier
  pointsToNext: number | null
  nextLabel: string | null
}

// Five-tier ladder by rank percentile. Pre-pivot used four tiers + an
// "outside paying" floor; same idea, picked tier breakpoints to read
// like a payout curve preview.
const TIER_BREAKS = [
  { topPct: 1,  label: "Tier I" },
  { topPct: 5,  label: "Tier II" },
  { topPct: 15, label: "Tier III" },
  { topPct: 35, label: "Tier IV" },
] as const

function deriveTier(snap: CompSnapshot | null): TierInfo {
  if (!snap || !snap.rank || !snap.activeUsers) {
    return { label: "—", topPct: null, progressPct: 0, pointsToNext: null, nextLabel: null }
  }
  const userTopPct = (snap.rank / snap.activeUsers) * 100
  // Find the user's current tier: highest break whose topPct >= user's
  // percentile (so #1 in a 1000-user comp lands in Tier I).
  const tierIdx = TIER_BREAKS.findIndex((b) => userTopPct <= b.topPct)
  if (tierIdx === -1) {
    // Outside paying / below all breaks.
    return {
      label: "Outside tiers",
      topPct: Math.round(userTopPct),
      progressPct: 0,
      pointsToNext: null,
      nextLabel: TIER_BREAKS[TIER_BREAKS.length - 1].label,
    }
  }
  const current = TIER_BREAKS[tierIdx]
  const next = tierIdx > 0 ? TIER_BREAKS[tierIdx - 1] : null
  // Progress within current tier: how much of the way from this break
  // to the next break the user has covered.
  const lowerEdge = next ? next.topPct : 0
  const upperEdge = current.topPct
  const progress = upperEdge === lowerEdge
    ? 100
    : Math.max(0, Math.min(100, ((upperEdge - userTopPct) / (upperEdge - lowerEdge)) * 100))
  return {
    label: current.label,
    topPct: Math.max(1, Math.round(userTopPct)),
    progressPct: Math.round(progress),
    pointsToNext: null,  // Real points-needed math waits for live data.
    nextLabel: next?.label ?? null,
  }
}

export function ProfileCompMosaic({ cards }: ProfileCompMosaicProps) {
  const { userId } = useAppStore()
  const [compId, setCompId] = useState<string>(DEFAULT_COMP_ID)
  const [snap, setSnap] = useState<CompSnapshot | null>(null)
  // Lazy init so signed-out renders start with loading=false instead
  // of cascading a setLoading(false) inside the effect on first paint.
  const [loading, setLoading] = useState(() => Boolean(userId))

  useEffect(() => {
    if (!userId) return  // initial state already settled; no need to set
    // No setLoading(true) here — the initial render already starts with
    // loading=true (lazy init above). For compId changes the UI shows
    // stale data until fresh data arrives — acceptable for a small
    // mosaic and avoids cascading a render inside the effect.
    let cancelled = false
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

  const tier = deriveTier(snap)

  return (
    <div>
      <div className="flex items-center justify-between mb-2.5">
        <div className="eyebrow">Standing</div>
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
        />
        <Cell
          label="Cards"
          value={String(cards.length)}
          sub={cards.length === 22 ? "at cap" : "/ 22"}
        />
        <Cell
          label="Season Pool"
          value={
            loading
              ? "…"
              : formatTf(Math.floor((snap?.poolUsdc ?? 0) * TF_PER_USD), { compact: true })
          }
          sub={snap?.activeUsers ? `${snap.activeUsers.toLocaleString()} active` : "—"}
        />
        <Cell
          label="Rank"
          value={loading ? "…" : snap?.rank ? `#${snap.rank.toLocaleString()}` : "—"}
        />
      </div>
      <div className="mt-2 flex justify-end">
        <SeasonZeroBadge size="xs" />
      </div>

      {/* Reward tier — current tier + progress to the next, brought
          back from the pre-pivot card. Comp-aware: re-derives when
          the dropdown changes. */}
      <div
        className="mt-3 rounded-lg border p-4"
        style={{
          background: "linear-gradient(180deg, rgba(34,197,94,0.08) 0%, var(--surface-raised) 70%)",
          borderColor: "rgba(34,197,94,0.18)",
        }}
      >
        <div className="flex items-baseline justify-between gap-3">
          <div>
            <div className="eyebrow eyebrow-acid">Reward tier</div>
            <h3 className="font-display text-[18px] mt-1 leading-tight">
              {tier.label}
              {tier.topPct != null && (
                <span className="text-muted text-sm ml-2 font-normal">· top {tier.topPct}%</span>
              )}
            </h3>
          </div>
          {snap?.rank && (
            <span className="mono tab text-[12px] text-text-secondary shrink-0">
              #{snap.rank.toLocaleString()}
            </span>
          )}
        </div>
        {tier.nextLabel && (
          <div className="mt-3">
            <div
              className="w-full h-1.5 rounded-[3px] overflow-hidden"
              style={{ background: "var(--surface-elevated)" }}
            >
              <div
                className="h-full"
                style={{
                  width: `${tier.progressPct}%`,
                  background: "linear-gradient(90deg, var(--brand) 0%, var(--rank-worldclass) 100%)",
                }}
              />
            </div>
            <div className="flex items-baseline justify-between mt-2">
              <span className="mono text-[10px] text-muted tracking-[0.06em] uppercase">
                {tier.progressPct}% to {tier.nextLabel}
              </span>
              <span className="mono text-[10px] text-text-secondary">
                {tier.pointsToNext != null
                  ? `Needs · ${tier.pointsToNext.toLocaleString()} pts`
                  : "Climb the leaderboard"}
              </span>
            </div>
          </div>
        )}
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
