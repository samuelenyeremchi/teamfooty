"use client"

// Claim pack — the celebration card a winner sees in their wallet.
//
// Visual model
// ------------
// One pack design (gold) for every WC winner tier. Tier is communicated
// via a wax-seal badge layered on the top-right of the pack. The pack
// art itself is identical across every tier — the seal is the only
// differentiator.
//
// Claim flow (post-WC)
// --------------------
//   queued    → user holds CTA
//   sealed    → pack lives in their wallet, badge stamped, locked
//   delivered → S26/27 kickoff opens the pack (separate flow)
//
// Claim does NOT chain into PackOpening — the pack stays sealed in
// the wallet until S26/27 begins. The component owns presentation
// only; the queued→sealed flip is owned by /api/rewards/claim and
// fired via onClaim.

import { motion } from "framer-motion"
import { useState } from "react"
import { PackMockup } from "@/components/pack/pack-mockup"
import { cn } from "@/lib/utils"
import { TIER_DEFS } from "@/lib/rewards-tiers"
import { compAbbrev } from "@/lib/competitions-meta"
import type { UiReward } from "@/types/rewards"

interface ClaimPackProps {
  reward: UiReward
  /** Tournament prefix for the meta-strip header (e.g. "WC '26"). */
  tournamentShortName: string
  mode?: "card" | "hero"
  unlockLabel?: string                // e.g. "Unlocks 26/27 kickoff"
  onClaim?: () => void
  className?: string
}

export function ClaimPack({
  reward,
  tournamentShortName,
  mode = "card",
  unlockLabel = "Unlocks at 26/27 kickoff",
  onClaim,
  className,
}: ClaimPackProps) {
  const [claimed, setClaimed] = useState(reward.status !== "queued")
  const tier = TIER_DEFS[reward.tier]
  const isHero = mode === "hero"

  function handleClaim() {
    setClaimed(true)
    onClaim?.()
  }

  return (
    <article
      className={cn(
        "relative rounded-lg border border-amber-400/40 bg-surface-elevated overflow-hidden",
        isHero ? "p-8" : "p-5",
        className,
      )}
    >
      {/* Atmospheric glow — gold radial behind the pack. */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(80% 60% at 50% 30%, rgba(251, 191, 36, 0.18), transparent 70%)",
        }}
        aria-hidden
      />

      {/* Top meta strip: tournament short name + finished rank. */}
      <header className="relative flex items-center justify-between mb-3">
        <span className="mono uppercase text-[9px] tracking-[0.18em] text-text-quaternary">
          {tournamentShortName}
        </span>
        <span className="mono uppercase text-[9px] tracking-[0.14em] font-semibold px-2 py-1 rounded border border-amber-400/40 text-amber-200 bg-amber-400/10">
          Finished #{reward.rank}
        </span>
      </header>

      {/* Tier headline. */}
      <div className="relative mb-1">
        <div
          className={cn(
            "mono uppercase tracking-[0.14em] font-semibold text-amber-300",
            isHero ? "text-[11px]" : "text-[10px]",
          )}
        >
          {claimed ? "Sealed in your wallet" : "Reward unlocked"}
        </div>
        <h3
          className={cn(
            "font-display uppercase tracking-tight leading-none mt-1",
            isHero ? "text-3xl" : "text-xl",
          )}
        >
          {tier.rangeLabel}
        </h3>
      </div>

      {/* Tier flavour copy. */}
      <p
        className={cn(
          "relative text-text-secondary leading-relaxed",
          isHero ? "text-sm mb-5" : "text-[12px] mb-3",
        )}
      >
        {claimed
          ? `Locked in your wallet. ${unlockLabel}.`
          : `${tier.contentsLabel}. Claim it now — pack stays sealed until ${unlockLabel.toLowerCase()}.`}
      </p>

      {/* Pack art with on-pack wax-seal badge overlay. The badge
          carries the *competition* abbreviation (e.g. "V's P") +
          tier — not the tournament short name. Each comp has its own
          leaderboard so each pack belongs to one comp; the badge is
          how a winner reads which comp they earned it from. Falls
          back to the tournament prefix when the reward isn't tied
          to a comp (legacy tournament-level rewards). */}
      <div className="relative flex justify-center mb-4">
        <motion.div
          whileHover={{ rotate: -2, y: -3 }}
          whileTap={{ scale: 0.97 }}
          transition={{ type: "spring", stiffness: 280, damping: 18 }}
          className="relative"
        >
          <PackMockup variant="gold" className={isHero ? "w-72 sm:w-80" : "w-44"} />
          <OnPackBadge
            sourceLabel={reward.competitionId ? compAbbrev(reward.competitionId) : tournamentShortName}
            tierBadgeLabel={tier.badgeLabel}
          />
        </motion.div>
      </div>

      {/* Contents preview chips — the legend on the pack-claim card. */}
      <ul
        className={cn(
          "relative flex flex-wrap justify-center gap-1.5",
          isHero ? "mb-6" : "mb-4",
        )}
      >
        {contentsChips(reward).map((chip) => (
          <li
            key={chip}
            className="mono uppercase text-[9px] tracking-[0.14em] px-2 py-1 rounded border border-amber-400/35 text-amber-200/90 bg-amber-400/5"
          >
            {chip}
          </li>
        ))}
      </ul>

      {/* CTA — hold-to-claim → "Sealed" success state. */}
      {claimed ? (
        <SealedBanner unlockLabel={unlockLabel} hero={isHero} />
      ) : (
        <ClaimButton hero={isHero} onClaim={handleClaim} />
      )}
    </article>
  )
}

// ---- on-pack wax-seal badge -----------------------------------------

/**
 * Wax-seal badge sitting on the pack.
 *
 * Placement: top-right corner, slightly off the top edge so it reads
 * like a real foil sticker applied after the pack was printed. The
 * pack art itself doesn't include any tier marking, so this overlay
 * is the only signal of which competition + tier the pack belongs to.
 *
 * Visually it's a circular gold disc with two-line text:
 *   line 1 — comp abbreviation (e.g. "V's P", "T's W")
 *   line 2 — tier label        (e.g. "Winner", "Top 10")
 */
function OnPackBadge({
  sourceLabel,
  tierBadgeLabel,
}: {
  sourceLabel: string
  tierBadgeLabel: string
}) {
  return (
    <div
      className="absolute z-10"
      style={{ top: "-6%", right: "-6%" }}
      aria-hidden
    >
      <div
        className="relative grid place-items-center rounded-full text-center select-none"
        style={{
          width: "32%",
          // The badge needs to scale with the pack — using percentage
          // of the parent's intrinsic width keeps it consistent across
          // hero / card sizes. We pin a min/max via the consumer's
          // tailwind width class on the pack itself.
          aspectRatio: "1 / 1",
          minWidth: "3.25rem",
          maxWidth: "5.5rem",
          background:
            "radial-gradient(circle at 30% 25%, #fde68a 0%, #f59e0b 55%, #b45309 100%)",
          boxShadow:
            "0 1px 0 rgba(255,255,255,0.45) inset, 0 -2px 6px rgba(124,45,18,0.45) inset, 0 6px 14px rgba(0,0,0,0.35), 0 0 0 2px #92400e",
          transform: "rotate(-12deg)",
        }}
      >
        <div className="leading-none px-1">
          <div
            className="mono uppercase font-semibold tracking-[0.10em] text-amber-950"
            style={{ fontSize: "clamp(7px, 1.6vw, 10px)" }}
          >
            {sourceLabel}
          </div>
          <div
            className="mono uppercase font-bold tracking-[0.06em] text-amber-950 mt-0.5"
            style={{ fontSize: "clamp(8px, 2vw, 12px)" }}
          >
            {tierBadgeLabel}
          </div>
        </div>
      </div>
    </div>
  )
}

// ---- CTA + success state --------------------------------------------

function ClaimButton({
  hero, onClaim,
}: {
  hero: boolean
  onClaim: () => void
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
        onClaim()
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
        "bg-amber-400 text-black tf-shadow-offset-sm hover:bg-amber-300",
      )}
      aria-label="Hold to claim and seal in wallet"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 bg-black/10"
        style={{ width: `${progress * 100}%`, transition: progress === 0 ? "width 120ms ease" : "none" }}
      />
      <span className="relative">
        {progress > 0 ? "Hold to seal" : "Claim & seal in wallet"}
      </span>
    </button>
  )
}

function SealedBanner({ unlockLabel, hero }: { unlockLabel: string; hero: boolean }) {
  return (
    <div
      className={cn(
        "relative flex items-center justify-center gap-2 rounded-md border border-amber-400/40 bg-amber-400/10",
        hero ? "py-4" : "py-3",
      )}
    >
      <SealIcon />
      <span className="mono uppercase tracking-[0.14em] font-semibold text-amber-200 text-[11px]">
        Sealed · {unlockLabel}
      </span>
    </div>
  )
}

function SealIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="9" r="6" stroke="currentColor" strokeWidth="2" className="text-amber-300" />
      <path d="M9 14l-2 7 5-3 5 3-2-7" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" className="text-amber-300" />
    </svg>
  )
}

// ---- helpers --------------------------------------------------------

function contentsChips(reward: UiReward): string[] {
  const tier = TIER_DEFS[reward.tier]
  const chips: string[] = [`${tier.cardCount} card${tier.cardCount === 1 ? "" : "s"}`]
  if (tier.eliteCount > 0) chips.push(`${tier.eliteCount} Elite${tier.eliteCount === 1 ? "" : "s"}`)
  if (tier.worldClassCount > 0) chips.push(`${tier.worldClassCount} World-Class`)
  chips.push("Sealed until S26/27")
  return chips
}
