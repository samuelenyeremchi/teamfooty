"use client"

// Claim pack — the celebration card a winner sees on /rewards.
//
// Visual: PackMockup at the centre (gold for elite tiers, cream for
// free / starter pack), tier label above, rank chip + tournament
// short-name above that, claim CTA below. A light parallax tilt on
// hover mimics holding a real pack; on tap it kicks into the existing
// PackOpening reveal flow with the tier-flavoured card pool.
//
// Two render modes:
//   "card"  — fits inside a list of pending claims (compact, two-up
//             grid on mobile, more on desktop).
//   "hero"  — full-stage takeover used when the user opens a single
//             reward to claim (sealed → opening → reveal handoff).
//
// This component owns presentation only. The state flip
// (queued → delivered) is owned by /api/rewards/claim — onClaim
// fires when the user holds the CTA long enough; the parent decides
// what to do after (route to reveal, show toast, etc).

import { motion } from "framer-motion"
import { useState } from "react"
import { PackMockup } from "@/components/pack/pack-mockup"
import { cn } from "@/lib/utils"
import type { MockReward } from "@/lib/preview-data"

interface ClaimPackProps {
  reward: MockReward
  tournamentShortName: string  // e.g. "World Cup '22"
  mode?: "card" | "hero"
  onClaim?: () => void
  className?: string
}

export function ClaimPack({
  reward,
  tournamentShortName,
  mode = "card",
  onClaim,
  className,
}: ClaimPackProps) {
  const isElite = reward.packArt === "gold"
  const isHero = mode === "hero"

  return (
    <article
      className={cn(
        "relative rounded-lg border bg-surface-elevated overflow-hidden",
        isElite ? "border-amber-400/40" : "border-border-subtle",
        isHero ? "p-8" : "p-5",
        className,
      )}
    >
      {/* Atmospheric glow — gold for elite, soft acid for cream. */}
      <BackdropGlow tone={isElite ? "gold" : "acid"} />

      {/* Top meta strip: tournament short name + rank. */}
      <header className="relative flex items-center justify-between mb-3">
        <span className="mono uppercase text-[9px] tracking-[0.18em] text-text-quaternary">
          {tournamentShortName}
        </span>
        <RankChip rank={reward.rank} elite={isElite} />
      </header>

      {/* Tier headline. */}
      <div className="relative mb-1">
        <div
          className={cn(
            "mono uppercase tracking-[0.14em] font-semibold",
            isElite ? "text-amber-300" : "text-primary",
            isHero ? "text-[11px]" : "text-[10px]",
          )}
        >
          Reward unlocked
        </div>
        <h3
          className={cn(
            "font-display uppercase tracking-tight leading-none mt-1",
            isHero ? "text-3xl" : "text-xl",
          )}
        >
          {reward.tierLabel}
        </h3>
      </div>

      {/* Tier flavour copy. */}
      <p
        className={cn(
          "relative text-text-secondary leading-relaxed",
          isHero ? "text-sm mb-5" : "text-[12px] mb-3",
        )}
      >
        {flavourFor(reward)}
      </p>

      {/* Pack art — cream or gold, with a subtle hover tilt. */}
      <div className="relative flex justify-center mb-4">
        <motion.div
          whileHover={{ rotate: isHero ? 0 : -2, y: -3 }}
          whileTap={{ scale: 0.97 }}
          transition={{ type: "spring", stiffness: 280, damping: 18 }}
        >
          <PackMockup
            variant={isElite ? "elite" : "newsprint"}
            className={isHero ? "w-72 sm:w-80" : "w-44"}
          />
        </motion.div>
      </div>

      {/* Contents preview chips. */}
      <ul
        className={cn(
          "relative flex flex-wrap justify-center gap-1.5",
          isHero ? "mb-6" : "mb-4",
        )}
      >
        {contentsChips(reward).map((chip) => (
          <li
            key={chip}
            className={cn(
              "mono uppercase text-[9px] tracking-[0.14em] px-2 py-1 rounded border",
              isElite
                ? "border-amber-400/35 text-amber-200/90 bg-amber-400/5"
                : "border-border-subtle text-text-secondary bg-surface-base/40",
            )}
          >
            {chip}
          </li>
        ))}
      </ul>

      {/* Claim CTA — hold-to-claim feels weightier than a tap, and
          the long-press ergonomics line up with brutalist physical-
          card vibes. */}
      <ClaimButton elite={isElite} hero={isHero} onClaim={onClaim} />
    </article>
  )
}

// ---- subcomponents --------------------------------------------------

function BackdropGlow({ tone }: { tone: "gold" | "acid" }) {
  const fill =
    tone === "gold"
      ? "radial-gradient(80% 60% at 50% 30%, rgba(251, 191, 36, 0.18), transparent 70%)"
      : "radial-gradient(80% 60% at 50% 30%, rgba(214, 255, 50, 0.10), transparent 70%)"
  return (
    <div
      className="absolute inset-0 pointer-events-none"
      style={{ background: fill }}
      aria-hidden
    />
  )
}

function RankChip({ rank, elite }: { rank: number; elite: boolean }) {
  return (
    <span
      className={cn(
        "mono uppercase text-[9px] tracking-[0.14em] font-semibold px-2 py-1 rounded border",
        elite
          ? "border-amber-400/40 text-amber-200 bg-amber-400/10"
          : "border-primary/40 text-primary bg-primary/5",
      )}
    >
      Finished #{rank}
    </span>
  )
}

function ClaimButton({
  elite, hero, onClaim,
}: {
  elite: boolean
  hero: boolean
  onClaim?: () => void
}) {
  const [progress, setProgress] = useState(0)
  const [holdId, setHoldId] = useState<number | null>(null)

  function startHold() {
    if (holdId !== null) return
    const start = Date.now()
    const id = window.setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / 600)
      setProgress(p)
      if (p >= 1) {
        window.clearInterval(id)
        setHoldId(null)
        onClaim?.()
      }
    }, 16)
    setHoldId(id)
  }

  function endHold() {
    if (holdId !== null) {
      window.clearInterval(holdId)
      setHoldId(null)
    }
    setProgress(0)
  }

  return (
    <button
      type="button"
      onMouseDown={startHold}
      onMouseUp={endHold}
      onMouseLeave={endHold}
      onTouchStart={startHold}
      onTouchEnd={endHold}
      onTouchCancel={endHold}
      className={cn(
        "relative w-full rounded-md font-semibold mono uppercase tracking-[0.14em] transition-colors overflow-hidden",
        hero ? "py-4 text-[12px]" : "py-3 text-[11px]",
        elite
          ? "bg-amber-400 text-black tf-shadow-offset-sm hover:bg-amber-300"
          : "bg-primary text-brand-foreground tf-shadow-offset-sm hover:bg-primary/90",
      )}
      aria-label="Hold to claim"
    >
      {/* Progress fill — left-to-right wipe in a contrasting tone. */}
      <span
        aria-hidden
        className={cn(
          "absolute inset-y-0 left-0",
          elite ? "bg-black/10" : "bg-black/15",
        )}
        style={{ width: `${progress * 100}%`, transition: progress === 0 ? "width 120ms ease" : "none" }}
      />
      <span className="relative">
        {progress > 0 ? "Hold to open" : "Claim pack"}
      </span>
    </button>
  )
}

// ---- helpers --------------------------------------------------------

function flavourFor(reward: MockReward): string {
  switch (reward.rewardType) {
    case "elite_bundle":
      return "Top-10% finish. Eleven cards including a guaranteed Elite — yours for the next season's roster."
    case "elite_card":
      return "A guaranteed Elite-tier card, hand-picked from the post-tournament drop pool."
    case "pack":
      return "A free standard pack — eleven cards, weighted toward the form players of the tournament."
    case "starter_pack":
      return "Thanks for playing Season Zero. Eleven cards to kick off the next campaign with."
  }
}

function contentsChips(reward: MockReward): string[] {
  switch (reward.rewardType) {
    case "elite_bundle":
      return ["11 cards", "1 guaranteed Elite", "5 World-Class+", "Soulbound"]
    case "elite_card":
      return ["1 Elite card", "Hand-picked", "Soulbound"]
    case "pack":
      return ["11 cards", "Weighted draws", "Tradeable"]
    case "starter_pack":
      return ["11 cards", "Standard rates", "Tradeable"]
  }
}
