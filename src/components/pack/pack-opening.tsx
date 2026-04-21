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
              {/* Pack visual */}
              <motion.div
                className="relative w-64 h-80 mx-auto mb-8 cursor-pointer"
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={handleOpen}
              >
                {/* Pack background */}
                <div className="absolute inset-0 bg-gradient-to-b from-primary/80 to-primary rounded-2xl border-2 border-primary shadow-2xl shadow-primary/30 overflow-hidden">
                  <div className="absolute inset-0 card-shimmer" />

                  {/* Pack design */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6">
                    <div className="text-6xl mb-4">&#9917;</div>
                    <h3 className="text-white font-black text-2xl">TeamFooty</h3>
                    <p className="text-white/80 text-sm mt-1">World Cup 2026</p>
                    <div className="mt-4 bg-white/20 rounded-full px-4 py-1">
                      <span className="text-white text-sm font-semibold">11 Players</span>
                    </div>
                  </div>

                  {/* Seal line */}
                  <div className="absolute top-0 left-0 right-0 h-1 bg-yellow-400" />
                </div>
              </motion.div>

              <h2 className="text-2xl font-bold text-white mb-2">Your Starter Pack</h2>
              <p className="text-muted mb-6">Tap to open</p>
              <Button onClick={handleOpen} size="lg">
                Open Pack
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
                className="w-64 h-80 mx-auto relative"
                animate={{
                  rotateY: [0, 10, -10, 15, -15, 0],
                  scale: [1, 1.05, 1.05, 1.1, 1.1, 1.2],
                }}
                transition={{ duration: 1.5 }}
              >
                <div className="absolute inset-0 bg-gradient-to-b from-primary to-primary/80 rounded-2xl border-2 border-yellow-400 shadow-2xl shadow-yellow-400/50 overflow-hidden">
                  <div className="absolute inset-0 bg-white/20" />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <motion.div
                      animate={{ scale: [1, 2, 3], opacity: [1, 0.5, 0] }}
                      transition={{ duration: 1.5 }}
                      className="text-8xl"
                    >
                      &#9917;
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
              <h2 className="text-2xl font-bold text-white mb-2">
                {phase === "complete" ? "Your Cards" : "Revealing..."}
              </h2>
              {phase === "complete" && (
                <p className="text-muted mb-4 text-sm">
                  {worldClassCount > 0 && <span className="text-yellow-400 font-bold">{worldClassCount} World Class</span>}
                  {worldClassCount > 0 && eliteCount > 0 && " · "}
                  {eliteCount > 0 && <span className="text-purple-400 font-bold">{eliteCount} Elite</span>}
                  {(worldClassCount > 0 || eliteCount > 0) && " · "}
                  <span className="text-slate-400">{pack.cards.length - worldClassCount - eliteCount} Others</span>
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
                  Build Your Team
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
