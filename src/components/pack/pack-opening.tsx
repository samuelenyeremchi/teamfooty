"use client"

import { useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import type { Pack } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { calculatePackValue } from "@/lib/pack-generator"
import { RevealScene } from "./pack-opening-reveal"
import { CompetitionsHandoff } from "./pack-opening-competitions"
import { PackMockup } from "./pack-mockup"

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
 *                  manually via sticky-bottom CTA. Lives in
 *                  ./pack-opening-reveal.tsx.
 *   complete     — grid summary of all cards + "Continue" CTA
 *   competitions — 6-comp tile grid showing prefill status; primary
 *                  CTA "Build my Vicente's →" fires onComplete which
 *                  routes user to /team. Lives in
 *                  ./pack-opening-competitions.tsx.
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
        {/* SEALED PACK — Newsprint Editorial design (claude-design v2).
            Off-white paper wrapper, ghosted "26" numeral, dark-ink
            silhouette, italic-serif "Zero" lockup. Composed of three
            stacked layers (photo / mask-clipped colored art / copy +
            silhouette layout) inside <PackMockup variant="newsprint">.
            See pack-mockup.tsx for the layer breakdown. */}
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
                className="mx-auto mb-8 cursor-pointer"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleOpen}
              >
                <PackMockup variant="newsprint" className="w-72" />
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

// RankStat — sprint-8 scoreboard cell for the "complete" phase haul
// breakdown. Zero-count cells render with the rank colour at low opacity
// so the panel stays balanced when a pack pulled none of a tier.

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
