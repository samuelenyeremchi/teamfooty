"use client"

// Homepage competitions carousel.
//
// Auto-advance vertical-slide carousel. Each slide summarises one
// active competition: top row = comp-wide stats (prize pool / active
// managers / best performance), bottom row = user's personal stats
// (your points / rank / squad str — for Vicente's; 2 cols centered
// for stat comps).
//
// Motion is intentionally vertical (axis-different from the hot-news
// ticker above). Slide-up on advance, ease-out 400ms, dwell 6s. Pause
// on hover/touch.
//
// Slide data comes from /api/competition-pool (per comp pool +
// active count + placesPaid) joined with /api/leaderboard?compId=X
// for the user's personal stats. Vicente's reads squads for the
// best-performance row; stat comps use their leaderboard top entry.

import { useEffect, useMemo, useState } from "react"
import { motion, AnimatePresence, type PanInfo } from "framer-motion"
import Link from "next/link"
import { ACTIVE_COMPETITIONS, getCompMeta, type CompMeta } from "@/lib/competitions-meta"
import { useAppStore } from "@/lib/store"
import { calculateSquadStrength } from "@/lib/scoring"
import { getStarterSlotKeys } from "@/lib/formations"
import type { PlayerCard } from "@/types"
import { cn, formatCurrency } from "@/lib/utils"

interface CompSlideData {
  // Comp-wide
  prizePool: number
  activeManagers: number
  // Best performance (Vicente's: top USER this round; stat comps:
  // top CARD this round). Pre-tournament: null.
  bestPerformer: { name: string; suffix: string } | null
  // user-personal
  yourPoints: number
  yourRank: number | null
  // optional comp-specific
  squadStrength?: number
  // Round label for the slide header
  currentRoundLabel: string | null
}

const ROTATION_MS = 6000

export function CompetitionsCarousel() {
  const { userId, cards, squad } = useAppStore()
  const [idx, setIdx] = useState(0)
  const [paused, setPaused] = useState(false)
  const [direction, setDirection] = useState<1 | -1>(1)

  // Slide data — fetched per comp on mount, memoized.
  const [dataByComp, setDataByComp] = useState<Record<string, CompSlideData>>({})

  // Squad strength is purely client-derived for Vicente's. Other
  // comps aren't lineup-based so they don't show this metric.
  const squadStrength = useMemo(() => {
    const slotKeys = getStarterSlotKeys(squad.formationId || "1-3-3-1")
    type SquadRec = Record<string, string | null | unknown>
    const squadRec = squad as SquadRec
    const cardById = new Map(cards.map((c) => [c.id, c]))
    const starters = slotKeys
      .map((k) => squadRec[k])
      .filter((v): v is string => typeof v === "string")
      .map((id) => cardById.get(id))
      .filter((c): c is PlayerCard => Boolean(c))
    const benchIds = (squad.bench ?? []) as (string | null)[]
    const benchCards = benchIds
      .filter((id): id is string => typeof id === "string")
      .map((id) => cardById.get(id))
      .filter((c): c is PlayerCard => Boolean(c))
    return calculateSquadStrength(starters, benchCards, squad.captainCardId ?? null)
  }, [cards, squad])

  // Fetch pool + leaderboard + rounds for each active comp. Three
  // requests per comp in parallel × six comps. Cached in dataByComp.
  useEffect(() => {
    let cancelled = false
    const fetchAll = async () => {
      const results: Record<string, CompSlideData> = {}
      await Promise.all(
        ACTIVE_COMPETITIONS.map(async (comp) => {
          try {
            const [poolRes, lbRes, roundsRes] = await Promise.all([
              fetch(`/api/competition-pool?compId=${comp.id}`).then((r) => r.json()),
              userId
                ? fetch(`/api/leaderboard?compId=${comp.id}&userId=${userId}&limit=1`).then((r) => r.json())
                : fetch(`/api/leaderboard?compId=${comp.id}&limit=1`).then((r) => r.json()),
              fetch(`/api/competition-rounds?compId=${comp.id}`).then((r) => r.json()),
            ])
            // Best performance — Vicente's = top user this round (we
            // proxy with Total leaderboard top entry); stat comps =
            // top CARD which would need a per-comp player-stats
            // endpoint. For v0 we surface the top user for both;
            // upgrade stat-comp variant when /api/players/featured
            // lands with comp-axis support.
            const topEntry = (lbRes?.entries ?? [])[0]
            const bestPerformer = topEntry
              ? { name: topEntry.displayName as string, suffix: `${Math.round((topEntry.points || 0) * 10) / 10}` }
              : null
            const currentRound = roundsRes?.rounds?.find((r: { id: string }) => r.id === roundsRes?.currentRoundId)
              ?? roundsRes?.rounds?.[0]
            results[comp.id] = {
              prizePool: Number(poolRes?.accruedUsdc) || 0,
              activeManagers: Number(poolRes?.activeUsers) || 0,
              bestPerformer,
              yourPoints: Number(lbRes?.userEntry?.points) || 0,
              yourRank: lbRes?.userEntry?.rank ?? null,
              squadStrength: comp.kind === "lineup" ? squadStrength : undefined,
              currentRoundLabel: currentRound?.roundLabel ?? null,
            }
          } catch {
            results[comp.id] = {
              prizePool: 0,
              activeManagers: 0,
              bestPerformer: null,
              yourPoints: 0,
              yourRank: null,
              currentRoundLabel: null,
            }
          }
        }),
      )
      if (!cancelled) setDataByComp(results)
    }
    fetchAll()
    return () => { cancelled = true }
  }, [userId, squadStrength])

  // Auto-advance.
  useEffect(() => {
    if (paused || ACTIVE_COMPETITIONS.length <= 1) return
    const t = setInterval(() => {
      setDirection(1)
      setIdx((i) => (i + 1) % ACTIVE_COMPETITIONS.length)
    }, ROTATION_MS)
    return () => clearInterval(t)
  }, [paused])

  const comp = ACTIVE_COMPETITIONS[idx]
  const data = dataByComp[comp.id]
  const goto = (i: number) => {
    setDirection(i > idx ? 1 : -1)
    setIdx(i)
  }

  return (
    <div
      role="region"
      aria-label="Active competitions"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="relative"
    >
      <div className="overflow-hidden" style={{ minHeight: 220 }}>
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            key={comp.id}
            custom={direction}
            // Vertical slide-up — outgoing pushes UP, incoming enters
            // from BELOW. Different axis from the hot-news ticker above
            // (horizontal continuous) so the eye reads them as separate
            // surfaces.
            initial={{ y: direction * 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -direction * 24, opacity: 0 }}
            transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }}
            drag="y"
            dragSnapToOrigin
            dragElastic={0.2}
            dragConstraints={{ top: 0, bottom: 0 }}
            onDragEnd={(_e, info: PanInfo) => {
              if (info.offset.y < -40 && idx < ACTIVE_COMPETITIONS.length - 1) {
                setDirection(1); setIdx(idx + 1)
              } else if (info.offset.y > 40 && idx > 0) {
                setDirection(-1); setIdx(idx - 1)
              }
            }}
          >
            <CompSlide comp={comp} data={data ?? null} />
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Dot indicators — one per active comp. Tap to jump. */}
      <div className="flex justify-center gap-1.5 mt-3" role="tablist" aria-label="Choose competition">
        {ACTIVE_COMPETITIONS.map((c, i) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={i === idx}
            aria-label={c.name}
            onClick={() => goto(i)}
            className={cn(
              "h-1.5 rounded-full transition-all",
              i === idx ? "w-6 bg-primary" : "w-1.5 bg-muted/40 hover:bg-muted/60",
            )}
          />
        ))}
      </div>
    </div>
  )
}

// ---- CompSlide ---------------------------------------------------------

function CompSlide({ comp, data }: { comp: CompMeta; data: CompSlideData | null }) {
  const isLineup = comp.kind === "lineup"
  const roundLabel = data?.currentRoundLabel ?? "Pre-tournament"
  return (
    <div className="rounded-xl border border-border-subtle bg-surface-elevated p-5 md:p-6">
      <div className="flex items-center justify-between mb-3">
        <div className="mono uppercase text-[10px] tracking-[0.14em] text-muted">
          <span className="text-primary mr-1">▸</span>
          {roundLabel} · <span className="text-text-primary font-semibold">{comp.name}</span>
        </div>
        <Link
          href={`/leaderboard?compId=${comp.id}`}
          className="mono text-[10px] uppercase tracking-[0.14em] text-primary hover:text-brand-emphasis transition-colors"
        >
          View all →
        </Link>
      </div>

      <div className="border-t border-border-subtle pt-4 grid grid-cols-3 gap-3">
        <SlideStat label="Prize Pool" value={data ? formatCurrency(data.prizePool) : "—"} />
        <SlideStat label="Active Mgrs" value={data && data.activeManagers > 0 ? data.activeManagers.toLocaleString() : "—"} />
        <SlideStat
          label="Best Perf."
          value={data?.bestPerformer?.name ?? "—"}
          sub={data?.bestPerformer ? `${data.bestPerformer.suffix} pts` : "match pending"}
        />
      </div>

      <div className="border-t border-border-subtle/40 mt-4 pt-3" />

      <div
        className={cn(
          "grid gap-3",
          isLineup ? "grid-cols-3" : "grid-cols-2",
        )}
      >
        <SlideStat
          label="Your Points"
          value={data ? data.yourPoints.toLocaleString() : "—"}
          tone="brand"
          variant="personal"
        />
        <SlideStat
          label="Rank"
          value={data?.yourRank ? `#${data.yourRank.toLocaleString()}` : "—"}
          tone="brand"
          variant="personal"
        />
        {isLineup && (
          <SlideStat
            label="Squad Str"
            value={data?.squadStrength != null ? String(data.squadStrength) : "—"}
            tone="brand"
            variant="personal"
          />
        )}
      </div>
    </div>
  )
}

function SlideStat({
  label, value, sub, tone, variant,
}: {
  label: string
  value: string
  sub?: string
  tone?: "brand"
  variant?: "personal"
}) {
  return (
    <div className={cn(variant === "personal" && "text-center md:text-left")}>
      <div className="eyebrow text-[9px]">{label}</div>
      <div
        className={cn(
          "serif tab leading-none mt-1.5",
          variant === "personal" ? "text-[20px] md:text-[22px]" : "text-[24px] md:text-[28px]",
          tone === "brand" ? "text-primary" : "text-text-primary",
        )}
      >
        {value}
      </div>
      {sub && (
        <div className="mono uppercase text-[9px] text-muted/70 tracking-widest mt-1">{sub}</div>
      )}
    </div>
  )
}
