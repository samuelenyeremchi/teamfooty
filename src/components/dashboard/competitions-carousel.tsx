"use client"

import { useEffect, useMemo, useState } from "react"
import { motion, AnimatePresence, type PanInfo } from "framer-motion"
import { ACTIVE_COMPETITIONS, type CompMeta } from "@/lib/competitions-meta"
import { useAppStore } from "@/lib/store"
import { calculateSquadStrength } from "@/lib/scoring"
import { getStarterSlotKeys } from "@/lib/formations"
import type { PlayerCard } from "@/types"
import { cn, formatCurrency } from "@/lib/utils"

interface CompSlideData {
  prizePool: number
  activeManagers: number
  yourPoints: number
  yourRank: number | null
  currentRoundLabel: string | null
}

const ROTATION_MS = 4000

export function CompetitionsCarousel() {
  const { userId, cards, squad } = useAppStore()
  const [idx, setIdx] = useState(0)
  const [paused, setPaused] = useState(false)
  const [direction, setDirection] = useState<1 | -1>(1)
  const [dataByComp, setDataByComp] = useState<Record<string, CompSlideData>>({})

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
                : Promise.resolve({ entries: [], userEntry: null }),
              fetch(`/api/competition-rounds?compId=${comp.id}`).then((r) => r.json()),
            ])
            const currentRound = roundsRes?.rounds?.find((r: { id: string }) => r.id === roundsRes?.currentRoundId)
              ?? roundsRes?.rounds?.[0]
            results[comp.id] = {
              prizePool: Number(poolRes?.accruedUsdc) || 0,
              activeManagers: Number(poolRes?.activeUsers) || 0,
              yourPoints: Number(lbRes?.userEntry?.points) || 0,
              yourRank: lbRes?.userEntry?.rank ?? null,
              currentRoundLabel: currentRound?.roundLabel ?? null,
            }
          } catch {
            results[comp.id] = {
              prizePool: 0,
              activeManagers: 0,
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
      {/* Outgoing + incoming slides occupy the same absolutely-positioned
          stack so the next slide is already animating in before the
          previous finishes leaving. `popLayout` keeps the exiting slide
          present until its exit transition completes, eliminating the
          blank-gap dropout that `mode="wait"` produces. */}
      <div className="relative overflow-hidden" style={{ minHeight: 180 }}>
        <AnimatePresence mode="popLayout" initial={false} custom={direction}>
          <motion.div
            key={comp.id}
            custom={direction}
            initial={{ x: direction * 60, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -direction * 60, opacity: 0 }}
            transition={{ duration: 0.7, ease: [0.32, 0.72, 0, 1] }}
            drag="x"
            dragSnapToOrigin
            dragElastic={0.2}
            dragConstraints={{ left: 0, right: 0 }}
            onDragEnd={(_e, info: PanInfo) => {
              if (info.offset.x < -40 && idx < ACTIVE_COMPETITIONS.length - 1) {
                setDirection(1); setIdx(idx + 1)
              } else if (info.offset.x > 40 && idx > 0) {
                setDirection(-1); setIdx(idx - 1)
              }
            }}
            className="absolute inset-0"
          >
            <CompSlide comp={comp} data={data ?? null} />
          </motion.div>
        </AnimatePresence>
      </div>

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

function CompSlide({ comp, data }: { comp: CompMeta; data: CompSlideData | null }) {
  const roundLabel = data?.currentRoundLabel ?? "Pre-tournament"
  return (
    <div className="border-y border-border-subtle bg-surface-elevated p-5 md:p-6">
      <div className="mb-3">
        <div className="mono uppercase text-[10px] tracking-[0.14em] text-muted mb-1.5">
          <span className="text-primary mr-1">▸</span>
          {roundLabel}
        </div>
        <div className="font-display uppercase text-xl md:text-2xl leading-none text-text-primary tracking-tight">
          {comp.name}
        </div>
      </div>

      <div className="border-t border-border-subtle pt-4 grid grid-cols-2 gap-3">
        <SlideStat label="Prize Pool" value={data ? formatCurrency(data.prizePool) : "—"} />
        <SlideStat label="Active Mgrs" value={data && data.activeManagers > 0 ? data.activeManagers.toLocaleString() : "—"} />
      </div>

      <div className="border-t border-border-subtle/40 mt-4 pt-3" />

      <div className="grid grid-cols-2 gap-3">
        <SlideStat
          label="Your Points"
          value={data ? data.yourPoints.toLocaleString() : "—"}
          tone="brand"
        />
        <SlideStat
          label="Rank"
          value={data?.yourRank ? `#${data.yourRank.toLocaleString()}` : "—"}
          tone="brand"
        />
      </div>
    </div>
  )
}

function SlideStat({
  label, value, tone,
}: {
  label: string
  value: string
  tone?: "brand"
}) {
  return (
    <div>
      <div className="eyebrow text-[9px]">{label}</div>
      <div
        className={cn(
          "serif tab leading-none mt-1.5 text-[24px] md:text-[28px]",
          tone === "brand" ? "text-primary" : "text-text-primary",
        )}
      >
        {value}
      </div>
    </div>
  )
}
