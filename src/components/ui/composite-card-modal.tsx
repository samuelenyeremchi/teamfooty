"use client"

import { useState, useEffect, useCallback } from "react"
import { motion, AnimatePresence, type PanInfo } from "framer-motion"
import { ChevronLeft, ChevronRight, Minus } from "lucide-react"
import { type PlayerCard, type MatchLogEvent, RANK_COLORS } from "@/types"
import { cn } from "@/lib/utils"
import {
  FaceSlide, BioSlide, PositionsSlide, StatsSlide,
  rankVarName,
  type FloorStats,
} from "./composite-card-slides"

/**
 * 4-slide read-only composite modal.
 *
 *   0 Face       — full card, identity line, framed by the modal-level slab
 *   1 Bio        — bio narration + age/height/foot/kit + floor price + a
 *                  single "Trade on marketplace" deep-link
 *   2 Positions  — 12-dot pitch graphic showing eligible roles
 *   3 Key stats  — numeric key stats + totals + per-card-instance ledger
 *                  stamps (Captained / MOTM / Best round / Knockouts badge)
 *
 * The modal is the slab — header (TEAMFOOTY · CERTIFIED) and footer
 * (Series 1 · WC26 · Rank #N) persist across slide changes; only the
 * inner content swaps. Transactional flows (list, buy, offer, barter)
 * live in /marketplace; this modal is purely an "inspect this card"
 * surface. Notification deep-links for transactional events route
 * straight to /marketplace and skip the modal entirely (see
 * notification-bell TRANSACTIONAL_TYPES).
 */
const SLIDES = ["face", "bio", "positions", "key-stats"] as const
type SlideKey = (typeof SLIDES)[number]

interface CompositeCardModalProps {
  card: PlayerCard
  onClose: () => void
  /** No-op for v0 — kept on the prop signature so existing call sites
   *  (dashboard, profile) don't have to change. The modal no longer
   *  performs actions, so there's nothing for the parent to refresh. */
  onAction?: () => void
  initialSlide?: SlideKey
}

// ---------------- Main: CompositeCardModal ----------------

export function CompositeCardModal({ card, onClose, initialSlide = "face" }: CompositeCardModalProps) {
  const player = card.player
  const rank = RANK_COLORS[player.rank]
  const rankVar = rankVarName(player.rank)
  const rank_ = card.mintNumber > 0 ? card.mintNumber : null

  // --- slide navigation ---
  const [[slideIdx, direction], setSlide] = useState<[number, number]>([
    Math.max(0, SLIDES.indexOf(initialSlide)),
    0,
  ])
  const paginate = useCallback((delta: 1 | -1) => {
    setSlide(([i]) => {
      const next = Math.max(0, Math.min(SLIDES.length - 1, i + delta))
      return [next, next > i ? 1 : -1]
    })
  }, [])
  const goto = useCallback((i: number) => {
    setSlide(([prev]) => [i, i > prev ? 1 : -1])
  }, [])

  // Keyboard: Escape closes, arrows paginate.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
      else if (e.key === "ArrowLeft") paginate(-1)
      else if (e.key === "ArrowRight") paginate(1)
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [onClose, paginate])

  // --- data fetch (floor + match log only) ---
  // The modal no longer touches offers / barters / listings beyond the
  // floor read. All transactional fetches were dropped with the
  // Market+Barter slides in PR 1; PR 2 swapped the whole-market
  // fetchListings call for a focused /api/floor-stats endpoint that
  // returns just-this-player's floor + 24h trade comparison.
  const [floorStats, setFloorStats] = useState<FloorStats | null>(null)
  const [matchLog, setMatchLog] = useState<MatchLogEvent[]>([])
  const [loadingData, setLoadingData] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const matchLogPromise = fetch(`/api/match-log?playerId=${encodeURIComponent(card.playerId)}`)
        .then((r) => r.json())
        .then((d: { matches?: MatchLogEvent[] }) => Array.isArray(d?.matches) ? d.matches : [])
        .catch(() => [] as MatchLogEvent[])
      const floorPromise = fetch(`/api/floor-stats?playerId=${encodeURIComponent(card.playerId)}`)
        .then((r) => r.json())
        .then((d: FloorStats) => d)
        .catch(() => ({ floor: null, listingCount: 0, h24: null } as FloorStats))
      const [stats, log] = await Promise.all([floorPromise, matchLogPromise])
      if (cancelled) return
      setFloorStats(stats)
      setMatchLog(log)
      setLoadingData(false)
    })()
    return () => { cancelled = true }
  }, [card.playerId])

  // --- render ---

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3"
      onClick={onClose}
    >
      {/* Slide nav arrows — anchored to the viewport at the modal's
          vertical centre, OUTSIDE the modal canvas. No circle / no
          background — just the glyph itself, sized big enough to
          read as a tap target without competing with the slide
          content underneath. On desktop they sit in the dim
          backdrop ~24px from the modal edge; on mobile they hug the
          viewport edges and overlap minimally with the modal's
          rounded corners. stopPropagation prevents the backdrop's
          onClose from firing when an arrow is tapped. */}
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); paginate(-1) }}
        disabled={slideIdx === 0}
        aria-label="Previous slide"
        className={cn(
          "fixed left-1 md:left-6 top-1/2 -translate-y-1/2 z-[60] p-2 transition-colors",
          slideIdx === 0
            ? "text-foreground/20 cursor-not-allowed"
            : "text-foreground/85 hover:text-foreground",
        )}
      >
        <ChevronLeft className="w-8 h-8 md:w-10 md:h-10" strokeWidth={2.4} />
      </button>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); paginate(1) }}
        disabled={slideIdx === SLIDES.length - 1}
        aria-label="Next slide"
        className={cn(
          "fixed right-1 md:right-6 top-1/2 -translate-y-1/2 z-[60] p-2 transition-colors",
          slideIdx === SLIDES.length - 1
            ? "text-foreground/20 cursor-not-allowed"
            : "text-foreground/85 hover:text-foreground",
        )}
      >
        <ChevronRight className="w-8 h-8 md:w-10 md:h-10" strokeWidth={2.4} />
      </button>

      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${player.shortName} card`}
        // Phone-ish dimensions; same canvas size across slides so swap
        // doesn't reflow. Slab framing styling is here at the modal
        // level so the header / footer cert bands persist while only
        // the inner content swaps on slide change. Solid bg-card so
        // the modal doesn't show the page through it — earlier
        // transparency washed the card colours out.
        style={{
          width: "min(420px, calc(100vw - 24px))",
          height: "min(560px, calc(100vh - 48px))",
          border: `1px solid color-mix(in srgb, var(${rankVar}) 28%, transparent)`,
          boxShadow: `0 12px 32px -12px color-mix(in srgb, var(${rankVar}) 60%, transparent)`,
        }}
        className="bg-card rounded-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top nav row: dot indicators centered, close glyph at right.
            "—" reads as minimize per the user's spec — physical-app-style
            metaphor. The 1/N counter from the prior design is dropped;
            the dot row already carries position state. */}
        <div className="flex items-center justify-between px-4 pt-3 pb-2 shrink-0">
          {/* Left spacer so the dot row stays visually centered. Width
              matches the close button on the right. */}
          <span className="w-7" aria-hidden />
          <div className="flex gap-1.5" role="tablist" aria-label="Card sections">
            {SLIDES.map((s, i) => (
              <button
                key={s}
                role="tab"
                aria-selected={i === slideIdx}
                aria-label={`${s} slide`}
                onClick={() => goto(i)}
                className={cn(
                  "h-1.5 rounded-full transition-all",
                  i === slideIdx ? "w-8 bg-primary" : "w-1.5 bg-muted/40 hover:bg-muted/60",
                )}
              />
            ))}
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-7 h-7 flex items-center justify-center rounded-md text-muted hover:text-foreground hover:bg-card-border/40 transition-colors"
          >
            <Minus className="w-4 h-4" strokeWidth={2.4} />
          </button>
        </div>

        {/* Slab header — TEAMFOOTY · CERTIFIED brand mark. Persistent
            across all slides; the slab frames the whole modal now,
            not just the Face slide. */}
        <div
          className="flex items-center justify-center px-4 py-1.5 shrink-0"
          style={{
            borderBottom: `1px solid color-mix(in srgb, var(${rankVar}) 22%, transparent)`,
            background: `color-mix(in srgb, var(${rankVar}) 7%, transparent)`,
          }}
        >
          <span
            className={cn("mono text-[9px] tracking-[0.22em] uppercase font-bold", rank.text)}
            title="Issued and registered by TeamFooty."
          >
            TeamFooty · Certified
          </span>
        </div>

        {/* Slide content area. Drag for horizontal swipe gestures;
            arrow buttons sit above as a discoverable affordance. The
            inner wrapper carries vertical scroll when content
            overflows the fixed canvas.

            The container sets a 3D perspective + preserve-3d so the
            child motion.div's rotateY reads as a card flip rather
            than a flat 2D rotation. backfaceVisibility hides the
            inverted "back" of the card mid-flip — we want the
            outgoing slide to disappear at 90deg, not show its
            mirror image. */}
        <div
          className="flex-1 overflow-hidden relative"
          style={{ perspective: "1200px", transformStyle: "preserve-3d" }}
        >
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={slideIdx}
              custom={direction}
              // Card-flip: outgoing slide rotates AWAY at 90deg, incoming
              // slide rotates IN from -90deg. With backfaceVisibility:hidden
              // the slide disappears at 90deg so we never see its mirror
              // image mid-rotation. Net read: a single card flipping
              // forward (or backward when paginating left).
              initial={{ rotateY: direction === 0 ? 0 : direction * 90, opacity: 0 }}
              animate={{ rotateY: 0, opacity: 1 }}
              exit={{ rotateY: -direction * 90, opacity: 0 }}
              transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
              drag="x"
              dragSnapToOrigin
              dragElastic={0.2}
              dragConstraints={{ left: 0, right: 0 }}
              onDragEnd={(_e, info: PanInfo) => {
                if (info.offset.x < -60 && slideIdx < SLIDES.length - 1) paginate(1)
                else if (info.offset.x > 60 && slideIdx > 0) paginate(-1)
              }}
              style={{
                touchAction: "pan-y",
                backfaceVisibility: "hidden",
                transformOrigin: "center center",
              }}
              className="h-full"
            >
              <div className="h-full overflow-y-auto px-4 py-2.5 overscroll-contain">
                {SLIDES[slideIdx] === "face" && <FaceSlide card={card} />}
                {SLIDES[slideIdx] === "bio" && (
                  <BioSlide card={card} stats={floorStats} loading={loadingData} />
                )}
                {SLIDES[slideIdx] === "positions" && <PositionsSlide card={card} />}
                {SLIDES[slideIdx] === "key-stats" && (
                  <StatsSlide card={card} events={matchLog} onClose={onClose} />
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Slab footer — Series + dynamic Rank. Persistent across all
            slides. Series fixed; Rank shifts as earlier mints burn
            (currently uses the static mint number as a placeholder
            until burns can decrement earlier mints). */}
        <div
          className="flex items-center justify-between px-4 py-1.5 shrink-0"
          style={{
            borderTop: `1px solid color-mix(in srgb, var(${rankVar}) 22%, transparent)`,
          }}
        >
          <span className="mono text-[10px] text-muted/80 tracking-widest uppercase">
            Series 1 · WC26
          </span>
          {rank_ != null && (
            <span
              className={cn("mono tab text-[10px] tracking-widest uppercase font-semibold", rank.text)}
              title="Your rank in the surviving population. Shifts as earlier cards are burned."
            >
              Rank #{rank_}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
