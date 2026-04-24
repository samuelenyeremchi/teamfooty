"use client"

import { useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import type { Pack, Player } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { calculatePackValue } from "@/lib/pack-generator"
import { cn } from "@/lib/utils"

interface PackOpeningProps {
  pack: Pack
  onComplete: () => void
}

type Phase = "sealed" | "opening" | "revealing" | "complete"

/**
 * Pack opening — one card at a time with per-card commentary.
 *
 * Phases:
 *   sealed    — pack art, user taps to open
 *   opening   — brief dramatic animation
 *   revealing — each card is revealed one-at-a-time; user advances manually
 *               so rare pulls get their moment. Skip-to-squad escape hatch.
 *   complete  — grid summary of all cards + "Build your team" CTA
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
    if (currentIndex < pack.cards.length - 1) {
      setCurrentIndex((i) => i + 1)
    } else {
      setPhase("complete")
    }
  }

  const handleSkip = () => {
    setCurrentIndex(pack.cards.length - 1)
    setPhase("complete")
  }

  const currentCard = pack.cards[currentIndex]
  const isLast = currentIndex === pack.cards.length - 1

  return (
    <div className="fixed inset-0 z-50 bg-black/90 overflow-y-auto">
      <div className="min-h-full flex items-center justify-center p-4 py-8">
        <div className="max-w-md w-full">
          <AnimatePresence mode="wait">
            {/* SEALED PACK */}
            {phase === "sealed" && (
              <motion.div
                key="sealed"
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 1.2, opacity: 0 }}
                className="text-center"
              >
                <motion.div
                  className="relative w-56 aspect-[63/88] mx-auto mb-8 cursor-pointer"
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.97 }}
                  onClick={handleOpen}
                >
                  <div className="absolute inset-0 bg-gradient-to-b from-brand-emphasis to-primary rounded-lg border border-primary shadow-2xl shadow-primary/30 overflow-hidden">
                    <div className="absolute inset-0 card-shimmer" aria-hidden />
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-6">
                      <p className="text-white/85 text-[10px] font-semibold uppercase tracking-[0.18em] mb-2">Season Zero</p>
                      <h3 className="font-display text-white font-bold text-3xl tracking-tight">TeamFooty</h3>
                      <p className="text-white/70 text-sm mt-1">World Cup 2026</p>
                      <div className="mt-6 bg-white/15 border border-white/20 rounded-full px-3 py-1">
                        <span className="font-display text-white text-xs font-semibold tabular tracking-wide">11 cards</span>
                      </div>
                    </div>
                    <div className="absolute top-0 left-0 right-0 h-0.5 bg-rank-worldclass" aria-hidden />
                  </div>
                </motion.div>

                <h2 className="font-display text-2xl font-bold text-white mb-2 tracking-tight">Your starter pack</h2>
                <p className="text-white/70 mb-6 text-sm">Tap to open.</p>
                <Button onClick={handleOpen} size="lg">Open pack</Button>
              </motion.div>
            )}

            {/* OPENING ANIMATION */}
            {phase === "opening" && (
              <motion.div
                key="opening"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="text-center"
              >
                <motion.div
                  className="w-56 aspect-[63/88] mx-auto relative"
                  animate={{
                    rotateY: [0, 10, -10, 15, -15, 0],
                    scale: [1, 1.05, 1.05, 1.1, 1.1, 1.2],
                  }}
                  transition={{ duration: 1.5 }}
                >
                  <div className="absolute inset-0 bg-gradient-to-b from-primary to-brand-emphasis rounded-lg border-2 border-rank-worldclass shadow-2xl shadow-rank-worldclass/50 overflow-hidden">
                    <div className="absolute inset-0 bg-white/20" aria-hidden />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <motion.div
                        animate={{ scale: [1, 1.6, 2.2], opacity: [1, 0.5, 0] }}
                        transition={{ duration: 1.5 }}
                        className="font-display text-white font-black text-6xl tracking-tight"
                        aria-hidden
                      >
                        TF
                      </motion.div>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}

            {/* REVEAL — ONE CARD AT A TIME */}
            {phase === "revealing" && currentCard && (
              <motion.div
                key="revealing"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="text-center"
              >
                {/* Progress header */}
                <div className="mb-6">
                  <p className="mono text-[10px] text-white/70 tracking-[0.24em] uppercase mb-3">
                    Card {currentIndex + 1} of {pack.cards.length}
                  </p>
                  {/* Progress dots */}
                  <div className="flex justify-center gap-1">
                    {pack.cards.map((_, i) => (
                      <div
                        key={i}
                        className={cn(
                          "h-1 rounded-full transition-all",
                          i < currentIndex
                            ? "w-4 bg-rank-worldclass/80"
                            : i === currentIndex
                              ? "w-6 bg-rank-worldclass"
                              : "w-1.5 bg-white/20",
                        )}
                      />
                    ))}
                  </div>
                </div>

                {/* Current card + commentary — keyed on index so each
                    reveal gets its own enter/exit animation. */}
                <AnimatePresence mode="wait">
                  <motion.div
                    key={currentCard.id}
                    initial={{ rotateY: 180, scale: 0.8, opacity: 0 }}
                    animate={{ rotateY: 0, scale: 1, opacity: 1 }}
                    exit={{ scale: 0.9, opacity: 0 }}
                    transition={{ duration: 0.55, ease: "easeOut" }}
                    className="flex justify-center mb-5"
                  >
                    <PlayerCardComponent player={currentCard.player} card={currentCard} size="lg" />
                  </motion.div>

                  <motion.div
                    key={`commentary-${currentCard.id}`}
                    initial={{ y: 10, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: -10, opacity: 0 }}
                    transition={{ duration: 0.3, delay: 0.35 }}
                    className="max-w-sm mx-auto mb-8"
                  >
                    {(() => {
                      const chip = getPullChip(currentCard.player)
                      return chip ? (
                        <div className="inline-flex items-center gap-1.5 bg-rank-worldclass/10 border border-rank-worldclass/30 rounded-full px-3 py-1 mb-3">
                          <span aria-hidden>↗</span>
                          <span className="mono text-[10px] text-rank-worldclass tracking-widest font-semibold">
                            {chip}
                          </span>
                        </div>
                      ) : null
                    })()}
                    <p className="text-white/85 text-sm leading-relaxed">
                      {getCommentary(currentCard.player)}
                    </p>
                  </motion.div>
                </AnimatePresence>

                {/* Actions */}
                <div className="flex flex-col items-center gap-3">
                  <Button onClick={handleNext} size="lg" className="w-full max-w-xs">
                    {isLast ? "See your squad" : "Reveal next card"}
                  </Button>
                  {!isLast && (
                    <button
                      onClick={handleSkip}
                      className="text-white/60 text-sm hover:text-white transition-colors"
                    >
                      Skip to squad
                    </button>
                  )}
                </div>
              </motion.div>
            )}

            {/* COMPLETE — grid summary */}
            {phase === "complete" && (
              <motion.div
                key="complete"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-center"
              >
                <h2 className="font-display text-2xl font-bold text-white mb-2 tracking-tight">Your cards</h2>
                <p className="text-white/70 mb-6 text-sm tabular">
                  {worldClassCount > 0 && <span className="text-rank-worldclass font-semibold">{worldClassCount} World Class</span>}
                  {worldClassCount > 0 && eliteCount > 0 && " · "}
                  {eliteCount > 0 && <span className="text-rank-elite font-semibold">{eliteCount} Elite</span>}
                  {(worldClassCount > 0 || eliteCount > 0) && " · "}
                  <span className="text-rank-squad">{pack.cards.length - worldClassCount - eliteCount} Others</span>
                </p>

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

                <Button onClick={onComplete} size="lg">Build your team</Button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}

// ---------- Commentary + pull-chip generators ----------
// Copy is per rank + position so a World Class forward and a
// First Team defender don't read the same. Keep them short — the
// card is the hero, the text is a one-line nudge toward a game
// action the pull unlocks.

function getPullChip(player: Player): string | null {
  if (player.rank === "world-class") {
    // A 92+ WC inside the 2% WC bucket is roughly the top 0.4% of
    // all pulls — worth a louder chip. Others get the rank baseline.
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
