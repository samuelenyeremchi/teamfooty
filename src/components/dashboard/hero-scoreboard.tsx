"use client"

// HeroScoreboard — broadcast-style 6-comp status strip for /home.
//
// Shape (mobile):
//   ┌─────────────────────────────────────────────┐
//   │ ● LIVE · MD1 · 4 of 8         NEXT LOCK     │
//   │                               2D 14H        │
//   ├──────┬──────┬──────┬──────┬──────┬──────────┤
//   │ VICEN│ CRIST│ LION │ LUKA │ NGOLO│ THIBAUT  │
//   │  84  │  12  │   8  │  15  │   4  │    —     │
//   │  +12 │  +4  │  +0  │  +5  │  +0  │          │
//   └──────┴──────┴──────┴──────┴──────┴──────────┘
//
// Replaces the implicit "open the dashboard, scan the competitions
// carousel to see your scores" loop with a single dense above-the-fold
// strip. Keeps the data: per-comp `totalPoints` from
// /api/user-comp-scores; round status from /api/competition-rounds.
//
// Pre-tournament: cells render with em-dash placeholders. Lock
// countdown reads "OPENS JUN 11" instead of an HMS countdown.
// Lock countdown is computed from the soonest round across all comps —
// stat comps and lineup comps share matchday lock times in WC2026.

import { useEffect, useMemo, useState } from "react"
import { ACTIVE_COMPETITIONS, compAccent, type CompMeta } from "@/lib/competitions-meta"
import { useAppStore } from "@/lib/store"
import { useNowMs } from "@/lib/use-now"
import { WORLD_CUP_START } from "@/lib/utils"
import { cn } from "@/lib/utils"

interface CompCell {
  comp: CompMeta
  totalPoints: number | null
  /** Last round's delta — points scored in the most recent finished
   *  round. null when no rounds have finished yet. */
  lastDelta: number | null
  /** True if any round is currently between lock and result publish
   *  (i.e. the user's picks are live and matches are happening). */
  isLive: boolean
}

interface RoundInfo {
  id: string
  roundNumber: number
  stage: "group" | "knockout"
  lockAt: string
}

export function HeroScoreboard() {
  const { userId } = useAppStore()
  const nowMs = useNowMs()
  const [cells, setCells] = useState<CompCell[]>(
    ACTIVE_COMPETITIONS.map((c) => ({ comp: c, totalPoints: null, lastDelta: null, isLive: false }))
  )
  const [nextLockAt, setNextLockAt] = useState<number | null>(null)
  const [currentRoundLabel, setCurrentRoundLabel] = useState<string | null>(null)
  // Number of matches currently in play. Server-side derivation pending —
  // hardcoded 0 until /api/matches/live (or similar) is wired. Keeps the
  // shape ready for the live-state hookup.
  const liveCount = 0

  // Fetch per-comp totals + last-delta for the signed-in user.
  // 6 parallel requests; data is small (totalPoints + last 2 round
  // points). Re-runs when userId arrives.
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const fetches = ACTIVE_COMPETITIONS.map(async (c) => {
      try {
        const res = await fetch(`/api/user-comp-scores?compId=${c.id}&userId=${userId}`)
        const d: { totalPoints: number; series: { points: number; hasPlayed: boolean }[] } = await res.json()
        const played = (d.series ?? []).filter((s) => s.hasPlayed)
        const lastDelta = played.length > 0 ? played[played.length - 1].points : null
        return { id: c.id, totalPoints: d.totalPoints ?? 0, lastDelta }
      } catch {
        return { id: c.id, totalPoints: null, lastDelta: null }
      }
    })
    Promise.all(fetches).then((results) => {
      if (cancelled) return
      const byId = new Map(results.map((r) => [r.id, r]))
      setCells(ACTIVE_COMPETITIONS.map((c) => {
        const r = byId.get(c.id)
        return {
          comp: c,
          totalPoints: r?.totalPoints ?? null,
          lastDelta: r?.lastDelta ?? null,
          isLive: false, // server-side derivation pending; default off until we wire match-state.
        }
      }))
    })
    return () => { cancelled = true }
  }, [userId])

  // Pull rounds from any one comp to derive the soonest unlocked
  // matchday — rounds align across all comps for WC2026 (one schedule
  // governs all six). Vicente's is canonical for this lookup.
  useEffect(() => {
    let cancelled = false
    fetch(`/api/competition-rounds?compId=wc2026-vicentes`)
      .then((r) => r.json())
      .then((d: { rounds?: RoundInfo[] }) => {
        if (cancelled) return
        const rounds = d.rounds ?? []
        const upcoming = rounds
          .map((r) => ({ ...r, lockMs: new Date(r.lockAt).getTime() }))
          .filter((r) => r.lockMs > Date.now())
          .sort((a, b) => a.lockMs - b.lockMs)
        if (upcoming.length === 0) {
          // All rounds locked — tournament over or about to be.
          setNextLockAt(null)
          setCurrentRoundLabel(rounds.length > 0 ? `MD${rounds[rounds.length - 1].roundNumber}` : null)
        } else {
          setNextLockAt(upcoming[0].lockMs)
          setCurrentRoundLabel(`MD${upcoming[0].roundNumber}`)
        }
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  const lockCountdown = useMemo(() => formatLockCountdown(nextLockAt, nowMs), [nextLockAt, nowMs])
  const isPreTournament = nowMs < WORLD_CUP_START.getTime()

  return (
    <section
      className="border-b border-border-subtle bg-card"
      aria-label="Your competitions — live scoreboard"
    >
      {/* Top status row — live indicator left, next-lock right */}
      <div className="flex items-center justify-between px-4 py-2.5 sm:px-5">
        <div className="flex items-baseline gap-2">
          {!isPreTournament && liveCount > 0 ? (
            <>
              <span
                className="tf-pulse inline-block w-1.5 h-1.5 rounded-full bg-state-danger"
                aria-hidden
              />
              <span className="mono uppercase text-[10px] font-bold tracking-[0.16em] text-state-danger">
                LIVE · {currentRoundLabel ?? "MD?"}
              </span>
              <span className="mono text-[10px] text-muted">
                · {liveCount} of 8
              </span>
            </>
          ) : (
            <span className="mono uppercase text-[10px] font-bold tracking-[0.16em] text-muted">
              {isPreTournament ? "SEASON ZERO" : `STANDINGS · ${currentRoundLabel ?? "—"}`}
            </span>
          )}
        </div>
        <div className="text-right">
          <div className="mono uppercase text-[8px] tracking-[0.16em] text-muted">
            {nextLockAt ? "NEXT LOCK" : "STATUS"}
          </div>
          <div className="font-display tab text-sm leading-none mt-0.5 text-primary">
            {lockCountdown}
          </div>
        </div>
      </div>

      {/* 6-cell comp grid */}
      <div className="grid grid-cols-6 border-t border-border-subtle">
        {cells.map((cell, i) => (
          <CompCellView key={cell.comp.id} cell={cell} isLastCol={i === cells.length - 1} />
        ))}
      </div>
    </section>
  )
}

function CompCellView({ cell, isLastCol }: { cell: CompCell; isLastCol: boolean }) {
  const { comp, totalPoints, lastDelta, isLive } = cell
  const accent = compAccent(comp.id)
  const labelShort = comp.shortName.replace(/['']s$/, "").slice(0, 7).toUpperCase()
  return (
    <div
      className={cn(
        "relative px-1 py-2 text-center",
        !isLastCol && "border-r border-border-subtle",
        isLive && "bg-primary/[0.08]",
      )}
    >
      {isLive && (
        <span
          aria-hidden
          className="tf-pulse absolute top-1.5 right-1.5 w-1 h-1 rounded-full"
          style={{ background: accent }}
        />
      )}
      <div
        className="mono uppercase text-[7.5px] font-bold tracking-[0.14em]"
        style={{ color: isLive ? accent : "var(--text-muted)" }}
      >
        {labelShort}
      </div>
      <div className="font-display tab text-lg leading-none mt-1 text-foreground">
        {totalPoints == null ? "—" : Math.round(totalPoints).toString()}
      </div>
      {lastDelta != null && lastDelta !== 0 && (
        <div
          className={cn(
            "mono tab text-[8px] font-bold mt-0.5",
            lastDelta > 0 ? "text-state-success" : "text-state-danger",
          )}
        >
          {lastDelta > 0 ? "+" : ""}
          {Math.round(lastDelta)}
        </div>
      )}
    </div>
  )
}

// Format the next-lock timestamp as a tight broadcast-style countdown.
// Falls back to "OPENS JUN 11" pre-tournament (when the timestamp is
// far enough out that a HMS countdown is more confusing than helpful)
// and "—" when no future lock is known.
function formatLockCountdown(lockAt: number | null, nowMs: number): string {
  if (lockAt == null) return "—"
  const diff = lockAt - nowMs
  if (diff <= 0) return "LOCKED"
  const SECOND = 1000
  const MINUTE = 60 * SECOND
  const HOUR = 60 * MINUTE
  const DAY = 24 * HOUR
  if (diff > 7 * DAY) {
    // Pre-tournament window — show the date instead of a long
    // countdown. Format: "JUN 11" (no year).
    const d = new Date(lockAt)
    const month = d.toLocaleString("en-US", { month: "short" }).toUpperCase()
    return `OPENS ${month} ${d.getUTCDate()}`
  }
  const days = Math.floor(diff / DAY)
  const hours = Math.floor((diff % DAY) / HOUR)
  if (days > 0) return `${days}D ${hours}H`
  const minutes = Math.floor((diff % HOUR) / MINUTE)
  return `${hours}H ${minutes}M`
}
