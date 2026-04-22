"use client"

import { useState, useEffect } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { Pack } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { calculatePackValue } from "@/lib/pack-generator"

interface PackOpeningProps {
  pack: Pack
  onComplete: () => void
}

type Phase = "sealed" | "opening" | "revealing" | "complete"

export function PackOpening({ pack, onComplete }: PackOpeningProps) {
  const [phase, setPhase] = useState<Phase>("sealed")
  const [revealedCount, setRevealedCount] = useState(0)
  const { worldClassCount, eliteCount } = calculatePackValue(pack)

  const handleOpen = () => {
    setPhase("opening")
    setTimeout(() => {
      setPhase("revealing")
    }, 1500)
  }

  useEffect(() => {
    if (phase === "revealing" && revealedCount < pack.cards.length) {
      // Slower reveal: 600ms per card so users can appreciate rare pulls
      // Rare cards (world-class/elite) get a longer pause
      const currentCard = pack.cards[revealedCount]
      const isRare = currentCard?.player?.rank === "world-class" || currentCard?.player?.rank === "elite"
      const delay = isRare ? 900 : 600
      const timer = setTimeout(() => {
        setRevealedCount((c) => c + 1)
      }, delay)
      return () => clearTimeout(timer)
    }
    if (phase === "revealing" && revealedCount >= pack.cards.length) {
      setTimeout(() => setPhase("complete"), 800)
    }
  }, [phase, revealedCount, pack.cards.length, pack.cards])

  return (
    <div className="fixed inset-0 z-50 bg-black/90 overflow-y-auto">
      <div className="min-h-full flex items-center justify-center p-4 py-8">
        <div className="max-w-4xl w-full">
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
              {/* Pack visual — 63:88 locked to match the card product
                  ratio; card-shimmer kept here (it's the one surface in
                  the app allowed to shimmer, per the Phase 2 motion
                  policy — sealed pack is explicitly the foil moment). */}
              <motion.div
                className="relative w-56 aspect-[63/88] mx-auto mb-8 cursor-pointer"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleOpen}
              >
                <div className="absolute inset-0 bg-gradient-to-b from-brand-emphasis to-primary rounded-lg border border-primary shadow-2xl shadow-primary/30 overflow-hidden">
                  <div className="absolute inset-0 card-shimmer" aria-hidden />

                  {/* Pack face */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6">
                    <p className="text-white/85 text-[10px] font-semibold uppercase tracking-[0.18em] mb-2">Season Zero</p>
                    <h3 className="font-display text-white font-bold text-3xl tracking-tight">TeamFooty</h3>
                    <p className="text-white/70 text-sm mt-1">World Cup 2026</p>
                    <div className="mt-6 bg-white/15 border border-white/20 rounded-full px-3 py-1">
                      <span className="font-display text-white text-xs font-semibold tabular tracking-wide">11 cards</span>
                    </div>
                  </div>

                  {/* Seal line — thin gold edge at top */}
                  <div className="absolute top-0 left-0 right-0 h-0.5 bg-rank-worldclass" aria-hidden />
                </div>
              </motion.div>

              <h2 className="font-display text-2xl font-bold text-white mb-2 tracking-tight">Your starter pack</h2>
              <p className="text-white/70 mb-6 text-sm">Tap to open.</p>
              <Button onClick={handleOpen} size="lg">
                Open pack
              </Button>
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

          {/* CARD REVEAL */}
          {(phase === "revealing" || phase === "complete") && (
            <motion.div
              key="reveal"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="text-center"
            >
              <h2 className="font-display text-2xl font-bold text-white mb-2 tracking-tight">
                {phase === "complete" ? "Your cards" : "Revealing…"}
              </h2>
              {phase === "complete" && (
                <p className="text-white/70 mb-4 text-sm tabular">
                  {worldClassCount > 0 && <span className="text-rank-worldclass font-semibold">{worldClassCount} World Class</span>}
                  {worldClassCount > 0 && eliteCount > 0 && " · "}
                  {eliteCount > 0 && <span className="text-rank-elite font-semibold">{eliteCount} Elite</span>}
                  {(worldClassCount > 0 || eliteCount > 0) && " · "}
                  <span className="text-rank-squad">{pack.cards.length - worldClassCount - eliteCount} Others</span>
                </p>
              )}

              {/* Card grid */}
              <div className="flex flex-wrap justify-center gap-3 mb-8">
                {pack.cards.map((card, i) => (
                  <motion.div
                    key={card.id}
                    initial={{ rotateY: 180, scale: 0.5, opacity: 0 }}
                    animate={
                      i < revealedCount
                        ? { rotateY: 0, scale: [0.5, 1.08, 1], opacity: 1 }
                        : { rotateY: 180, scale: 0.5, opacity: 0 }
                    }
                    transition={{ duration: 0.6, ease: "easeOut" }}
                  >
                    <PlayerCardComponent
                      player={card.player}
                      card={card}
                      size="sm"
                    />
                  </motion.div>
                ))}
              </div>

              {phase === "complete" && (
                <Button onClick={onComplete} size="lg">
                  Build your team
                </Button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        </div>
      </div>
    </div>
  )
}
