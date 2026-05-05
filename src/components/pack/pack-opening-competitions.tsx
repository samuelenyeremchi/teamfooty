"use client"

// CompetitionsHandoff — final phase of the pack-opening flow.
//
// Shown after the user has finished revealing their 11 cards. Renders a
// 2x3 grid of the active WC competitions with their per-comp prefill
// status (Vicente's = "build it yourself"; stat comps = "Pre-filled" or
// "Trade for fits" depending on whether the heuristic produced picks).
// Two CTAs both fire onContinue (primary = "Build my Vicente's →";
// secondary = "Skip — I'll set up later"); the parent decides where to
// route afterwards.
//
// Picks are fetched from /api/picks for each stat comp, with a single
// retry after 1s in case the server-side prefill insert hadn't landed
// when the first request fired.

import { useEffect, useState } from "react"
import { motion } from "framer-motion"
import { useRouter } from "next/navigation"
import { AlertCircle } from "lucide-react"
import type { PlayerCard } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { ACTIVE_COMPETITIONS, type CompMeta, compAccent } from "@/lib/competitions-meta"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"

export function CompetitionsHandoff({ onContinue }: { onContinue: () => void }) {
  const router = useRouter()
  const { userId, cards } = useAppStore()
  const authFetch = useAuthFetch()
  // Per-comp prefill picks (pulled from /api/picks once mint + prefill
  // have settled server-side). Vicente's stays empty by design.
  const [picksByComp, setPicksByComp] = useState<Record<string, string[]>>({})

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    // Pre-fill happens server-side after pack mint completes; first
    // request might race the prefill insert. Retry once after 1s if
    // any stat comp comes back empty — the heuristic ran and the
    // rows are about to land.
    const fetchAll = async (attempt: number) => {
      const compsToFetch = ACTIVE_COMPETITIONS.filter((c) => c.kind === "stat")
      const results = await Promise.all(
        compsToFetch.map(async (c) => {
          // Need the round id — call competition-rounds for each comp
          // (current round). For pack-open we can use the first round.
          try {
            const r = await fetch(`/api/competition-rounds?compId=${c.id}`)
            const d = await r.json()
            const roundId = d?.currentRoundId ?? d?.rounds?.[0]?.id
            if (!roundId) return [c.id, [] as string[]] as const
            const picksRes = await authFetch(`/api/picks?compId=${c.id}&roundId=${roundId}&userId=${userId}`)
            const pd = await picksRes.json()
            const cardIds = (pd?.picks ?? [])
              .filter((p: { isBench: boolean }) => !p.isBench)
              .map((p: { cardId: string }) => p.cardId)
            return [c.id, cardIds] as const
          } catch {
            return [c.id, [] as string[]] as const
          }
        }),
      )
      if (cancelled) return
      const map: Record<string, string[]> = {}
      for (const [k, v] of results) map[k] = v
      setPicksByComp(map)
      // Retry once if every stat comp is empty — prefill might have
      // not landed yet.
      if (attempt === 0 && Object.values(map).every((v) => v.length === 0)) {
        setTimeout(() => fetchAll(1), 1000)
      }
    }
    fetchAll(0)
    return () => { cancelled = true }
  }, [userId, authFetch])

  const cardById = new Map<string, PlayerCard>(cards.map((c) => [c.id, c]))

  return (
    <div className="max-w-3xl mx-auto pb-8">
      <div className="text-center mb-7">
        <motion.h2
          initial={{ y: 8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.1 }}
          className="font-display text-2xl md:text-3xl font-bold text-white tracking-tight"
        >
          You&apos;re in 6 competitions
        </motion.h2>
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.2 }}
          className="text-white/70 text-sm mt-2 max-w-md mx-auto"
        >
          We picked your stat-comp lineups from your pack. Customize anytime
          before each round&apos;s lock.
        </motion.p>
      </div>

      <div className="grid gap-3 md:grid-cols-2 mb-7">
        {ACTIVE_COMPETITIONS.map((comp, i) => {
          const pickIds = picksByComp[comp.id] ?? []
          const pickedCards = pickIds.map((id) => cardById.get(id)).filter((c): c is PlayerCard => Boolean(c))
          return (
            <motion.div
              key={comp.id}
              initial={{ y: 16, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.3 + i * 0.06, duration: 0.32 }}
            >
              <CompetitionTile
                comp={comp}
                pickedCards={pickedCards}
                onTap={() => router.push(`/team?compId=${comp.id}`)}
              />
            </motion.div>
          )
        })}
      </div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.8 }}
        className="flex flex-col items-center gap-3"
      >
        <Button onClick={onContinue} size="lg" className="min-w-[220px]">
          Build my Vicente&apos;s →
        </Button>
        <button
          type="button"
          onClick={onContinue}
          className="text-white/50 text-xs hover:text-white/80 transition-colors"
        >
          Skip — I&apos;ll set up later
        </button>
      </motion.div>
    </div>
  )
}

// CompetitionTile — one card in the 2x3 grid. Vicente's gets an Empty /
// "build it yourself" badge; stat comps get the Pre-filled badge + mini
// cards.

function CompetitionTile({
  comp, pickedCards, onTap,
}: {
  comp: CompMeta
  pickedCards: PlayerCard[]
  onTap: () => void
}) {
  const isLineup = comp.kind === "lineup"
  const slotSummary = isLineup
    ? "8 starters · 3 bench · captain"
    : `${comp.starterSlots} starters · ${comp.benchSlots} bench`
  // Treat as pre-filled when at least one starter pick is present.
  const isPreFilled = !isLineup && pickedCards.length > 0
  const accent = compAccent(comp.id)

  return (
    <button
      type="button"
      onClick={onTap}
      className={cn(
        "relative overflow-hidden border px-4 py-3.5 pl-5 w-full text-left group",
        "bg-white/[0.04] border-white/10 hover:bg-white/[0.06]",
        "transition-colors",
      )}
    >
      {/* Per-comp accent stripe down the left edge — same chrome
          language as the dashboard carousel slide, settlement modal,
          team pitch, and ONE-THING chip. Each of the 6 tiles ends
          up lit in its own comp colour so the user reads "you're in
          6 different competitions" at a glance. */}
      <div
        aria-hidden
        className="absolute left-0 top-0 bottom-0"
        style={{ width: 3, background: accent }}
      />
      {/* Soft accent glow inside the tile so the colour bleeds past
          the stripe without overwhelming the content. */}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `radial-gradient(70% 60% at 0% 0%, color-mix(in srgb, ${accent} 14%, transparent) 0%, transparent 70%)`,
        }}
      />
      <div className="relative">
        <div className="flex items-start justify-between gap-3 mb-1.5">
          <div
            className="mono uppercase text-[10px] tracking-[0.14em] font-semibold"
            style={{ color: accent }}
          >
            {comp.name}
          </div>
          {isLineup ? (
            <span className="inline-flex items-center gap-1 text-[10px] text-amber-300 mono uppercase tracking-[0.06em] font-semibold shrink-0">
              <AlertCircle className="w-3 h-3" strokeWidth={2.4} />
              Build it
            </span>
          ) : isPreFilled ? (
            <span className="inline-flex items-center gap-1.5 text-[10px] mono uppercase tracking-[0.06em] font-semibold shrink-0" style={{ color: accent }}>
              <span
                aria-hidden
                className="tf-pulse"
                style={{ width: 5, height: 5, borderRadius: "50%", background: accent, display: "inline-block" }}
              />
              Pre-filled
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[10px] text-amber-300 mono uppercase tracking-[0.06em] font-semibold shrink-0">
              <AlertCircle className="w-3 h-3" strokeWidth={2.4} />
              Trade for fits
            </span>
          )}
        </div>
        <p className="text-white/70 text-xs leading-relaxed mb-2">
          {comp.subtitle}
        </p>
        {/* Mini card row — surfaces the actual prefill picks per spec
            round 3 §"Tile spec" so users see who got picked, not just
            a pre-filled badge. xs size = ~40×56px. */}
        {pickedCards.length > 0 && (
          <div className="flex gap-1 mb-2 overflow-hidden">
            {pickedCards.slice(0, 3).map((card) => (
              <div
                key={card.id}
                className="shrink-0 origin-top-left"
                style={{ width: 48, transform: "scale(0.4)", transformOrigin: "top left", height: 67 }}
              >
                <PlayerCardComponent player={card.player} card={card} size="sm" />
              </div>
            ))}
          </div>
        )}
        <p className="mono uppercase text-[9px] tracking-[0.1em] text-white/40">
          {slotSummary}
        </p>
      </div>
    </button>
  )
}
