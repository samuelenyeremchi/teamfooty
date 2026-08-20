"use client"

// RevealScene — the per-card slide of the pack-opening flow.
//
// Shown once per card during phase="revealing". Owns its own visual
// layout (rank-tinted radial backdrop, ray-burst SVG, eyebrow + heading
// + progress dots, tilted card with rank-coloured drop shadow, optional
// pull chip, commentary line, sticky-bottom CTA bar). Re-renders only
// when the card changes — the rank colour is keyed off the card so the
// expensive backdrop work doesn't run between unrelated state updates.
//
// All commentary + chip generators live here (private to this file)
// since they're only used by RevealScene; the orchestrator file doesn't
// need to know how a "Top 0.4% pull" string is decided.

import { motion, AnimatePresence } from "framer-motion"
import { ArrowRight, TrendingUp, X } from "lucide-react"
import type { Pack, Player, PlayerRank } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export function RevealScene({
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

// helpers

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

function rankLabel(rank: PlayerRank): string {
  return ({
    "world-class": "World Class",
    "elite": "Elite",
    "first-team": "First Team",
    "squad-player": "Squad",
  } as const)[rank]
}

// Rarity chip on a reveal. Reads the class, not the rating — the
// sub-tier split at rating 92 is gone with ratings, and class is what
// actually governs pull odds anyway.
//
// Percentages mirror CLASS_PULL_RATE in lib/packs.ts. They are the
// *advertised* rates; once a class sells out, fallback means realised
// rates drift below them. See docs/REBUILD_S2627.md.
function getPullChip(player: Player): string | null {
  if (player.rank === "world-class") return "Top 2% pull"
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
      return `${name} runs your midfield. Goals, assists, key passes and 85%+ pass completion all stack fast.`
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
      return `${name} adds creativity. Assists and key passes compound over the tournament.`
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
