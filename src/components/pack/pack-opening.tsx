"use client"

import { useEffect, useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { useRouter } from "next/navigation"
import { ArrowRight, TrendingUp, X, Check, AlertCircle } from "lucide-react"
import type { Pack, Player, PlayerCard, PlayerRank } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { calculatePackValue } from "@/lib/pack-generator"
import { cn } from "@/lib/utils"
import { ACTIVE_COMPETITIONS, type CompMeta, compAccent } from "@/lib/competitions-meta"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"

interface PackOpeningProps {
  pack: Pack
  onComplete: () => void
}

type Phase = "sealed" | "opening" | "revealing" | "complete" | "competitions"

/**
 * Pack opening — one card at a time with per-card commentary, then a
 * "you're in 6 competitions" handoff before the user lands on /team.
 *
 * Phases:
 *   sealed       — pack art, user taps to open
 *   opening      — brief dramatic animation
 *   revealing    — each card revealed one-at-a-time; rank-tinted
 *                  backdrop (radial glow + ray burst). User advances
 *                  manually via sticky-bottom CTA.
 *   complete     — grid summary of all cards + "Continue" CTA
 *   competitions — 6-comp tile grid showing prefill status; primary
 *                  CTA "Build my Vicente's →" fires onComplete which
 *                  routes user to /team.
 */
export function PackOpening({ pack, onComplete }: PackOpeningProps) {
  const [phase, setPhase] = useState<Phase>("sealed")
  const [currentIndex, setCurrentIndex] = useState(0)
  const { worldClassCount, eliteCount } = calculatePackValue(pack)

  const handleOpen = () => {
    setPhase("opening")
    setTimeout(() => setPhase("revealing"), 1500)
  }

  const handleNext = () => {
    if (currentIndex < pack.cards.length - 1) setCurrentIndex((i) => i + 1)
    else setPhase("complete")
  }

  const handleSkip = () => {
    setCurrentIndex(pack.cards.length - 1)
    setPhase("complete")
  }

  const handleContinue = () => setPhase("competitions")

  const currentCard = pack.cards[currentIndex]
  const isLast = currentIndex === pack.cards.length - 1

  return (
    <div className="fixed inset-0 z-50 bg-black overflow-hidden">
      <AnimatePresence mode="wait">
        {/* SEALED PACK — silver foil pack. Multi-stop metallic gradient
            for the brushed-silver base, diagonal foil sweep for the
            sheen catch, brushed-metal vertical hairlines for texture, a
            soft holographic conic shimmer borrowed from the World-Class
            card finish, gold rules top + bottom and corner reg-marks
            for the diecut/printed feel. Text sits ink-on-silver so it
            actually reads against the bright surface. */}
        {phase === "sealed" && (
          <motion.div
            key="sealed"
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 1.2, opacity: 0 }}
            className="absolute inset-0 flex items-center justify-center p-4"
          >
            <div className="text-center">
              <motion.div
                className="relative w-56 aspect-[63/88] mx-auto mb-8 cursor-pointer"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleOpen}
              >
                <div
                  className="absolute inset-0 overflow-hidden"
                  style={{
                    background:
                      "linear-gradient(135deg, #ececec 0%, #b6b6bd 30%, #f5f5f6 52%, #8e8e96 76%, #cfcfd4 100%)",
                    border: "1px solid #71717a",
                    boxShadow:
                      "0 28px 56px -18px rgba(0,0,0,0.65), 0 12px 22px -8px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.45)",
                  }}
                >
                  {/* Diagonal foil sweep — the highlight catch you see
                      on a real foil pack. */}
                  <div
                    className="absolute inset-0"
                    style={{
                      background:
                        "linear-gradient(115deg, transparent 28%, rgba(255,255,255,0.55) 47%, rgba(255,255,255,0.18) 50%, rgba(255,255,255,0.55) 53%, transparent 72%)",
                      mixBlendMode: "overlay",
                    }}
                    aria-hidden
                  />
                  {/* Brushed-metal vertical hairlines. */}
                  <div
                    className="absolute inset-0"
                    style={{
                      background:
                        "repeating-linear-gradient(90deg, rgba(255,255,255,0.05) 0 2px, rgba(0,0,0,0.05) 2px 4px)",
                    }}
                    aria-hidden
                  />
                  {/* Subtle holographic shimmer. */}
                  <div className="absolute inset-0 card-foil-worldclass" style={{ opacity: 0.18 }} aria-hidden />

                  {/* Top + bottom gold rules. */}
                  <div
                    className="absolute top-0 left-0 right-0 h-[3px]"
                    style={{
                      background:
                        "linear-gradient(90deg, transparent, var(--rank-worldclass), transparent)",
                    }}
                    aria-hidden
                  />
                  <div
                    className="absolute bottom-0 left-0 right-0 h-[3px]"
                    style={{
                      background:
                        "linear-gradient(90deg, transparent, var(--rank-worldclass), transparent)",
                    }}
                    aria-hidden
                  />

                  {/* Corner registration marks — sportswear/print
                      signature, same motif as the player card. */}
                  {([
                    ["tl", { top: 10, left: 10 }],
                    ["tr", { top: 10, right: 10 }],
                    ["bl", { bottom: 10, left: 10 }],
                    ["br", { bottom: 10, right: 10 }],
                  ] as const).map(([k, pos]) => (
                    <svg
                      key={k}
                      aria-hidden
                      className="absolute z-10 pointer-events-none"
                      style={{ ...pos, width: 12, height: 12 }}
                      viewBox="0 0 14 14"
                    >
                      <path d="M0 7 H14 M7 0 V14" stroke="#52525b" strokeWidth="0.7" />
                      <circle cx="7" cy="7" r="2.5" fill="none" stroke="#52525b" strokeWidth="0.7" />
                    </svg>
                  ))}

                  {/* Content — ink on silver. */}
                  <div className="relative h-full flex flex-col items-center justify-center p-6 z-[2]">
                    <p
                      className="mono uppercase font-bold"
                      style={{ color: "rgba(11,11,12,0.65)", fontSize: 9.5, letterSpacing: "0.22em" }}
                    >
                      Season Zero
                    </p>
                    <h3
                      className="font-display"
                      style={{ color: "#0b0b0c", fontSize: 30, lineHeight: 1, letterSpacing: "0.005em", marginTop: 8 }}
                    >
                      TeamFooty
                    </h3>
                    <div className="mt-2 h-px w-14" style={{ background: "rgba(11,11,12,0.35)" }} aria-hidden />
                    <p
                      className="mono uppercase font-bold mt-2"
                      style={{ color: "rgba(11,11,12,0.55)", fontSize: 8.5, letterSpacing: "0.18em" }}
                    >
                      Series 1 · WC26
                    </p>
                    <div
                      className="mt-6 px-3 py-1"
                      style={{ background: "rgba(11,11,12,0.88)", color: "var(--paper)" }}
                    >
                      <span className="font-display tabular" style={{ fontSize: 11, letterSpacing: "0.06em" }}>
                        11 CARDS
                      </span>
                    </div>
                  </div>
                </div>
              </motion.div>
              <h2 className="font-display text-2xl text-white mb-2">Your starter pack</h2>
              <p className="text-white/70 mb-6 text-sm">Tap to open.</p>
              <Button onClick={handleOpen} size="lg">Open pack</Button>
            </div>
          </motion.div>
        )}

        {/* OPENING ANIMATION */}
        {phase === "opening" && (
          <motion.div
            key="opening"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex items-center justify-center p-4"
          >
            <motion.div
              className="w-56 aspect-[63/88] mx-auto relative"
              animate={{
                rotateY: [0, 10, -10, 15, -15, 0],
                scale: [1, 1.05, 1.05, 1.1, 1.1, 1.2],
              }}
              transition={{ duration: 1.5 }}
            >
              {/* Opening animation — same silver finish as the sealed
                  pack so the transition reads as the same object
                  cracking open, not switching to a different prop. */}
              <div
                className="absolute inset-0 overflow-hidden"
                style={{
                  background:
                    "linear-gradient(135deg, #ececec 0%, #b6b6bd 30%, #f5f5f6 52%, #8e8e96 76%, #cfcfd4 100%)",
                  border: "2px solid var(--rank-worldclass)",
                  boxShadow:
                    "0 0 60px rgba(245,182,66,0.45), 0 28px 56px -18px rgba(0,0,0,0.65)",
                }}
              >
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      "linear-gradient(115deg, transparent 28%, rgba(255,255,255,0.7) 50%, transparent 72%)",
                    mixBlendMode: "overlay",
                  }}
                  aria-hidden
                />
                <div className="absolute inset-0 flex items-center justify-center">
                  <motion.div
                    animate={{ scale: [1, 1.6, 2.2], opacity: [1, 0.5, 0] }}
                    transition={{ duration: 1.5 }}
                    className="font-display"
                    style={{ color: "#0b0b0c", fontSize: 64, letterSpacing: "0.005em" }}
                    aria-hidden
                  >
                    TF
                  </motion.div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}

        {/* REVEAL — one card at a time, rank-tinted ray-burst backdrop. */}
        {phase === "revealing" && currentCard && (
          <RevealScene
            key="revealing"
            currentIndex={currentIndex}
            total={pack.cards.length}
            card={currentCard}
            isLast={isLast}
            onNext={handleNext}
            onSkip={handleSkip}
            onClose={onComplete}
          />
        )}

        {/* COMPLETE — grid summary with v5 scoreboard panel. The
            old inline "X World Class · Y Elite · Z Others" text was
            data-dense but visually thin; sprint-8 promotes it to a
            three-cell stat row that reads as a stadium scoreboard
            line, mirroring the dashboard scoreboard chrome. */}
        {phase === "complete" && (
          <motion.div
            key="complete"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 overflow-y-auto flex items-center justify-center p-4 py-8"
          >
            <div className="max-w-md w-full text-center">
              <p className="mono uppercase text-[10px] tracking-[0.18em] text-white/50 mb-1.5">
                Your haul
              </p>
              <h2 className="font-display text-2xl font-bold text-white mb-5 tracking-tight">
                {pack.cards.length} cards minted
              </h2>

              {/* Scoreboard panel — three rank cells. Each value
                  reads in its rank colour for instant legibility;
                  zero-counts grey out so the panel still renders
                  clean even when a pack pulled no World Class. */}
              <div className="grid grid-cols-3 gap-3 mb-7 px-1">
                <RankStat
                  count={worldClassCount}
                  label="World Class"
                  colorVar="--rank-worldclass"
                />
                <RankStat
                  count={eliteCount}
                  label="Elite"
                  colorVar="--rank-elite"
                />
                <RankStat
                  count={pack.cards.length - worldClassCount - eliteCount}
                  label="Others"
                  colorVar="--rank-squad"
                />
              </div>

              <div className="flex flex-wrap justify-center gap-3 mb-8">
                {pack.cards.map((card, i) => (
                  <motion.div
                    key={card.id}
                    initial={{ scale: 0.5, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ duration: 0.3, delay: i * 0.03 }}
                  >
                    <PlayerCardComponent player={card.player} card={card} size="sm" />
                  </motion.div>
                ))}
              </div>
              <Button onClick={handleContinue} size="lg">Continue</Button>
            </div>
          </motion.div>
        )}

        {/* COMPETITIONS — handoff to /team after showing the 6-comp
            picture. Tiles are static / informational; the actual
            prefill happens server-side after mint, so by the time
            the user reaches /team their picks are already saved. */}
        {phase === "competitions" && (
          <motion.div
            key="competitions"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 overflow-y-auto px-4 py-8"
          >
            <CompetitionsHandoff onContinue={onComplete} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ---------- CompetitionsHandoff ----------
// Shown after the card-reveal sequence completes. Six tiles describing
// each WC competition + their prefill status. Vicente's gets a
// "build it yourself" empty-state badge; stat comps show "✓ Pre-filled"
// when the heuristic ran. Two CTAs: skip (fires onContinue) and
// "Build my Vicente's →" (also fires onContinue, routes to /team).

function CompetitionsHandoff({ onContinue }: { onContinue: () => void }) {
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

// ---------- CompetitionTile ----------
// One card in the 2x3 grid. Vicente's gets an Empty / "build it
// yourself" badge; stat comps get the Pre-filled badge + mini cards.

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

// Rank accent as a CSS-var name (matches the composite-modal helper).
function rankVarName(rank: PlayerRank): string {
  return ({
    "world-class": "--rank-worldclass",
    "elite": "--rank-elite",
    "first-team": "--rank-firstteam",
    "squad-player": "--rank-squad",
  } as const)[rank]
}
function rankTextClass(rank: PlayerRank): string {
  return ({
    "world-class": "text-rank-worldclass",
    "elite": "text-rank-elite",
    "first-team": "text-rank-firstteam",
    "squad-player": "text-rank-squad",
  } as const)[rank]
}

// ---------- RevealScene ----------
// Own sub-component so the ray burst only re-renders when the card
// changes (the rank color is keyed on the card). Structure: rank-tinted
// radial backdrop → ray-burst SVG → eyebrow + heading + progress dots →
// tilted card with heavy drop shadow → pull chip → commentary →
// sticky-bottom CTA bar.

function RevealScene({
  currentIndex, total, card, isLast, onNext, onSkip, onClose,
}: {
  currentIndex: number
  total: number
  card: Pack["cards"][number]
  isLast: boolean
  onNext: () => void
  onSkip: () => void
  onClose: () => void
}) {
  const rank = card.player.rank
  const rankVar = rankVarName(rank)
  const rankText = rankTextClass(rank)
  const pullChip = getPullChip(card.player)
  const commentary = getCommentary(card.player)

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0"
    >
      {/* Rank-tinted radial glow. Layered with a soft top-wash to
          avoid looking flat. */}
      <div
        className="absolute inset-0"
        style={{
          background: `
            radial-gradient(70% 45% at 50% 38%, color-mix(in srgb, var(${rankVar}) 20%, transparent) 0%, transparent 70%),
            radial-gradient(110% 70% at 50% 8%, rgba(255,255,255,0.04) 0%, transparent 60%),
            #070809
          `,
        }}
        aria-hidden
      />

      {/* Ray burst — 14 lines radiating from the card. Screen-blend
          keeps them as glowing strokes over the backdrop, not flat lines. */}
      <svg
        viewBox="0 0 402 874"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none"
        style={{ opacity: 0.22, mixBlendMode: "screen" }}
        aria-hidden
      >
        {Array.from({ length: 14 }).map((_, i) => {
          const angle = i * (360 / 14)
          const x2 = 201 + Math.cos((angle * Math.PI) / 180) * 600
          const y2 = 360 + Math.sin((angle * Math.PI) / 180) * 600
          return (
            <line
              key={i}
              x1="201"
              y1="360"
              x2={x2}
              y2={y2}
              stroke={`var(${rankVar})`}
              strokeWidth="1"
            />
          )
        })}
      </svg>

      {/* Close X — top right. Closes the whole pack-opening flow. */}
      <button
        onClick={onClose}
        aria-label="Close"
        className="absolute top-3 right-4 z-30 w-10 h-10 rounded-full flex items-center justify-center text-white/75 hover:text-white border border-white/10"
        style={{
          background: "rgba(10,12,15,0.55)",
          backdropFilter: "blur(16px)",
          WebkitBackdropFilter: "blur(16px)",
        }}
      >
        <X size={20} strokeWidth={1.75} />
      </button>

      {/* Content — anchored from the top with padding that matches the
          reference's 72/20 layout. */}
      <div className="relative h-full overflow-y-auto pt-16 pb-[calc(140px+env(safe-area-inset-bottom))] px-5 text-center">
        {/* Rank eyebrow */}
        <p className={cn("mono text-[10px] tracking-[0.22em] uppercase font-semibold", rankText)}>
          {rankLabel(rank)} pull
        </p>

        {/* Card N of 11 — heading. font-display resolves to Inter
            semibold sans (non-italic) per globals.css — matches the
            v2 templates reference exactly. */}
        <h1 className="font-display text-white text-[26px] sm:text-[30px] mt-2 leading-[1.1]">
          Card {currentIndex + 1} of {total}
        </h1>

        {/* Progress dots */}
        <div className="flex justify-center gap-1 mt-3.5">
          {Array.from({ length: total }).map((_, i) => (
            <div
              key={i}
              className="h-1 rounded-sm transition-all duration-300"
              style={{
                width: i < currentIndex ? 8 : i === currentIndex ? 24 : 8,
                background:
                  i <= currentIndex
                    ? `var(${rankVar})`
                    : "rgba(255,255,255,0.18)",
                opacity: i < currentIndex ? 0.8 : 1,
              }}
            />
          ))}
        </div>

        {/* Card — tilted, heavy rank-tinted drop shadow. Keyed on
            card id so each new reveal re-animates. */}
        <AnimatePresence mode="wait">
          <motion.div
            key={card.id}
            initial={{ rotateY: 180, scale: 0.85, opacity: 0 }}
            animate={{ rotateY: 0, scale: 1, opacity: 1 }}
            exit={{ scale: 0.9, opacity: 0 }}
            transition={{ duration: 0.55, ease: "easeOut" }}
            className="mt-9 flex justify-center"
          >
            <div
              style={{
                transform: "rotateZ(-2deg)",
                filter: `drop-shadow(0 24px 48px color-mix(in srgb, var(${rankVar}) 40%, transparent))`,
              }}
            >
              <PlayerCardComponent player={card.player} card={card} size="lg" />
            </div>
          </motion.div>

          {/* Pull chip — tinted pill with trending icon. Hidden for
              First Team / Squad (too common to celebrate). */}
          {pullChip && (
            <motion.div
              key={`chip-${card.id}`}
              initial={{ y: 10, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -10, opacity: 0 }}
              transition={{ duration: 0.3, delay: 0.35 }}
              className="inline-flex items-center gap-2 mt-7 px-4 py-2.5 rounded-full border"
              style={{
                background: `color-mix(in srgb, var(${rankVar}) 10%, transparent)`,
                borderColor: `color-mix(in srgb, var(${rankVar}) 30%, transparent)`,
              }}
            >
              <TrendingUp size={14} className={rankText} strokeWidth={2} />
              <span className={cn("mono text-[11px] tracking-[0.1em] uppercase font-semibold", rankText)}>
                {pullChip}
              </span>
            </motion.div>
          )}

          {/* Commentary */}
          <motion.p
            key={`commentary-${card.id}`}
            initial={{ y: 10, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -10, opacity: 0 }}
            transition={{ duration: 0.3, delay: 0.35 }}
            className="text-white/70 text-sm leading-relaxed max-w-[22rem] mx-auto mt-5"
          >
            {commentary}
          </motion.p>
        </AnimatePresence>
      </div>

      {/* Sticky bottom CTA bar — primary reveal + secondary skip. */}
      <div
        className="absolute bottom-0 left-0 right-0 z-20 px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-5 flex flex-col gap-2.5"
        style={{
          background:
            "linear-gradient(180deg, transparent 0%, rgba(7,8,9,0.85) 35%, #070809 65%)",
        }}
      >
        <Button onClick={onNext} size="lg" className="w-full" rightIcon={<ArrowRight size={16} />}>
          {isLast ? "See your squad" : "Reveal next card"}
        </Button>
        {!isLast && (
          <button
            onClick={onSkip}
            className="text-white/55 text-sm hover:text-white transition-colors py-1"
          >
            Skip to squad
          </button>
        )}
      </div>
    </motion.div>
  )
}

// ---------- RankStat ----------
// Sprint-8 scoreboard cell — promotes the old inline rank breakdown
// in the "Your cards" complete state to a stadium-scoreboard line.
// Zero-count cells render with the rank colour at low opacity so the
// panel stays visually balanced when a pack pulled none of a tier.

function RankStat({
  count, label, colorVar,
}: {
  count: number
  label: string
  colorVar: string
}) {
  const has = count > 0
  return (
    <div className="bg-white/[0.04] border border-white/10 px-3 py-3 rounded-md">
      <div
        className="font-display tab leading-none"
        style={{
          fontSize: 32,
          color: has ? `var(${colorVar})` : "rgba(255,255,255,0.25)",
          letterSpacing: "-0.01em",
        }}
      >
        {count}
      </div>
      <div className="mono uppercase text-[9px] tracking-[0.14em] text-white/55 mt-1.5">
        {label}
      </div>
    </div>
  )
}

// ---------- Commentary + pull-chip generators ----------

function rankLabel(rank: PlayerRank): string {
  return ({
    "world-class": "World Class",
    "elite": "Elite",
    "first-team": "First Team",
    "squad-player": "Squad",
  } as const)[rank]
}

function getPullChip(player: Player): string | null {
  if (player.rank === "world-class") {
    return player.rating >= 92 ? "Top 0.4% pull" : "Top 2% pull"
  }
  if (player.rank === "elite") return "Top 8% pull"
  return null
}

function getCommentary(player: Player): string {
  const name = player.shortName
  const pos = player.position

  if (player.rank === "world-class") {
    if (pos === "FWD") {
      return `${name} joins your squad. Captain him before kickoff for a 1.5× multiplier on matchday points.`
    }
    if (pos === "MID") {
      return `${name} runs your midfield. Goals, assists, chances created and 90%+ pass completion all stack fast.`
    }
    if (pos === "DEF") {
      return `${name} anchors your back line. Clean sheets earn +4 on top of defensive actions and interceptions.`
    }
    return `${name} between the sticks. Clean sheet +4, saves +1 each, penalty saves +5.`
  }

  if (player.rank === "elite") {
    if (pos === "FWD") {
      return `${name} is a reliable scorer. Strong form could turn this into a starter-grade pickup.`
    }
    if (pos === "MID") {
      return `${name} adds creativity. Assists and chances created compound over the tournament.`
    }
    if (pos === "DEF") {
      return `${name} shores up your defence. Defensive actions stack steadily across matchdays.`
    }
    return `${name} is a starter-grade keeper. Solid behind any back line.`
  }

  if (player.rank === "first-team") {
    return `${name} adds depth to your roster. Good cover if your first-choice picks up a knock.`
  }
  return `${name} rounds out your bench. Keep an eye out for a form spike — squad players can surprise.`
}
