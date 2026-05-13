"use client"

import { useEffect, useMemo, useState } from "react"
import { motion, AnimatePresence, type PanInfo } from "framer-motion"
import { ACTIVE_COMPETITIONS, type CompMeta, compAccent } from "@/lib/competitions-meta"
import { useAppStore } from "@/lib/store"
import { calculateSquadStrength } from "@/lib/scoring"
import { getStarterSlotKeys } from "@/lib/formations"
import { SeasonZeroBadge } from "@/components/ui/season-zero-badge"
import type { PlayerCard } from "@/types"
import { cn } from "@/lib/utils"
import { TF_PER_USD, formatTf } from "@/lib/tf-display"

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
      {/* Slides share grid-cell 1/1 so the outgoing + incoming overlap
          during the transition without forcing a fixed height — the
          parent grows to fit the tallest slide. AnimatePresence keeps
          both mounted while the swap animates so there's no blank
          dropout between dwells. */}
      <div className="grid overflow-hidden">
        <AnimatePresence initial={false} custom={direction}>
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
            style={{ gridArea: "1 / 1" }}
          >
            <CompSlide comp={comp} data={data ?? null} squadStrength={squadStrength} />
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

function CompSlide({
  comp, data, squadStrength,
}: {
  comp: CompMeta
  data: CompSlideData | null
  squadStrength: number
}) {
  const accent = compAccent(comp.id)
  const isLineup = comp.kind === "lineup"
  const roundLabel = data?.currentRoundLabel ?? "Pre-tournament"
  const isLive = Boolean(data?.currentRoundLabel)

  return (
    <div className="relative border-y border-border-subtle bg-surface-elevated overflow-hidden">
      {/* v5 scoreboard chrome — per-comp accent stripe down the left
          edge. Reads as the side stripe on a broadcast scoreboard band
          and ties the slide to the comp colour without bleeding into
          the typography. Sprint-1 tokens (var(--c-*)) consumed via
          compAccent(). */}
      <div
        aria-hidden
        className="absolute left-0 top-0 bottom-0"
        style={{ width: 4, background: accent }}
      />

      <div className="p-5 md:p-6 pl-6 md:pl-7">
        <div className="mb-3">
          <div className="mono uppercase text-[10px] tracking-[0.14em] text-muted mb-1.5 flex items-center gap-1.5">
            {isLive ? (
              <span
                aria-hidden
                className="inline-block tf-pulse"
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  background: accent,
                }}
              />
            ) : (
              <span className="text-primary">▸</span>
            )}
            {roundLabel}
          </div>
          <div
            className="font-display uppercase text-2xl md:text-3xl leading-none tracking-tight"
            style={{ color: accent }}
          >
            {comp.name}
          </div>
        </div>

        <div className="border-t border-border-subtle pt-3 md:pt-4 grid grid-cols-2 gap-3">
          {/* Rewards pool denominated in $TF (closed-loop in-game
              currency). Underlying API field `prizePool` is the USD
              accrual of marketplace fees; we display it in $TF via
              the 777:1 display peg so users see the unit they'll
              actually receive at season-end. */}
          <SlideStat label="Rewards Pool" value={data ? formatTf(data.prizePool * TF_PER_USD, { compact: true }) : "—"} large />
          <SlideStat label="Active Mgrs" value={data && data.activeManagers > 0 ? data.activeManagers.toLocaleString() : "—"} large />
        </div>
        <div className="mt-2">
          <SeasonZeroBadge size="xs" />
        </div>

        <div className="border-t border-border-subtle/40 mt-3 md:mt-4 pt-3" />

        {/* Vicente's gets a 3-col bottom row (Your Pts · Rank · Squad
            Str) — the squad-strength readout is a meaningful pre-
            tournament signal that's already calculated upstream and
            was previously thrown away. Stat comps stay 2-col; they
            don't have a formation. */}
        <div className={cn("grid gap-3", isLineup ? "grid-cols-3" : "grid-cols-2")}>
          <SlideStat
            label="Your Points"
            value={data ? data.yourPoints.toLocaleString() : "—"}
            tone="accent"
            accent={accent}
          />
          <SlideStat
            label="Rank"
            value={data?.yourRank ? `#${data.yourRank.toLocaleString()}` : "—"}
            tone="accent"
            accent={accent}
          />
          {isLineup && (
            <SlideStat
              label="Squad Str"
              value={squadStrength > 0 ? squadStrength.toString() : "—"}
              tone="accent"
              accent={accent}
            />
          )}
        </div>
      </div>
    </div>
  )
}

function SlideStat({
  label, value, tone, accent, large,
}: {
  label: string
  value: string
  tone?: "accent"
  accent?: string
  large?: boolean
}) {
  return (
    <div>
      <div className="eyebrow text-[9px]">{label}</div>
      <div
        className={cn(
          "serif tab leading-none mt-1.5",
          large ? "text-[28px] md:text-[32px]" : "text-[22px] md:text-[24px]",
        )}
        style={tone === "accent" && accent ? { color: accent } : undefined}
      >
        {value}
      </div>
    </div>
  )
}
