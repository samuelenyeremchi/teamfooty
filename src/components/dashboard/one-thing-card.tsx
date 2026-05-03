"use client"

import Link from "next/link"
import { useMemo } from "react"
import { ArrowRight } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { getStarterSlotKeys } from "@/lib/formations"

// Sprint-5 ONE-THING decision card.
//
// Surfaces the single highest-priority outstanding action as a hero
// CTA above the comps scoreboard. The dashboard already had a thin
// chip-strip TodoBar covering the same onboarding states; promoting
// the top one to a hero decision card is the v5 move — it lets the
// user land on the page and see exactly what to do next without
// scrolling past chrome.
//
// Priority order: claim pack → build squad → pick captain. Hides
// entirely when nothing is outstanding (or when the viewer is
// signed out). TodoBar slices [0] off so the same chip doesn't
// also render below as a duplicate row.

type Key = "claim" | "squad" | "captain"

interface Decision {
  key: Key
  eyebrow: string
  headline: string
  subtext: string
  cta: string
  href: string
}

export function OneThingCard() {
  const { hasClaimed, squad, isAuthenticated } = useAppStore()

  const decision = useMemo<Decision | null>(() => {
    if (!isAuthenticated) return null
    const starterSlots = getStarterSlotKeys(squad.formationId || "1-3-3-1")
    const startersAssigned = starterSlots.filter(
      (s) => (squad as unknown as Record<string, string | null>)[s] != null,
    ).length

    if (!hasClaimed) {
      return {
        key: "claim",
        eyebrow: "Next move",
        headline: "Your free pack is waiting",
        subtext: "11 cards. Open it to start your World Cup.",
        cta: "Claim",
        href: "/profile",
      }
    }
    if (startersAssigned < starterSlots.length) {
      return {
        key: "squad",
        eyebrow: "Next move",
        headline: `Build your squad — ${startersAssigned}/${starterSlots.length} set`,
        subtext: "Pick 8 starters in 1-3-3-1. Lock 1h before kickoff.",
        cta: "Open team",
        href: "/team",
      }
    }
    if (squad.captainCardId == null) {
      return {
        key: "captain",
        eyebrow: "Last step",
        headline: "Pick your captain",
        subtext: "Captain scores 1.5×. Tap any starter to crown them.",
        cta: "Set captain",
        href: "/team",
      }
    }
    return null
  }, [hasClaimed, squad, isAuthenticated])

  if (!decision) return null

  // ONE-THING uses brand acid throughout — the hero card represents
  // "your next move" generally, not a specific competition. The comps
  // carousel below carries per-comp accents.
  const accent = "var(--brand)"

  return (
    <div className="px-5 md:px-10 pt-4 md:pt-5">
      <Link
        href={decision.href}
        className="group block relative overflow-hidden bg-surface-elevated border border-border-subtle transition-colors hover:bg-foreground/5"
      >
        {/* Accent stripe — same chrome language as the comps
            scoreboard slide so the two surfaces read as siblings. */}
        <div
          aria-hidden
          className="absolute left-0 top-0 bottom-0"
          style={{ width: 4, background: accent }}
        />
        <div className="pl-6 md:pl-7 pr-3 md:pr-5 py-4 md:py-5 flex items-center gap-3 md:gap-4">
          <div className="flex-1 min-w-0">
            <div
              className="mono uppercase text-[10px] tracking-[0.18em] mb-1.5 flex items-center gap-1.5"
              style={{ color: accent }}
            >
              <span
                aria-hidden
                className="tf-pulse inline-block"
                style={{ width: 6, height: 6, borderRadius: "50%", background: accent }}
              />
              {decision.eyebrow}
            </div>
            <div className="font-display uppercase text-lg md:text-2xl leading-tight text-foreground tracking-tight mb-1">
              {decision.headline}
            </div>
            <div className="text-muted text-xs md:text-sm">
              {decision.subtext}
            </div>
          </div>
          <div
            className="shrink-0 flex items-center gap-1.5 px-3 md:px-4 py-2 md:py-2.5 mono uppercase text-xs md:text-sm font-bold tracking-wider group-hover:opacity-90 transition-opacity"
            style={{ background: accent, color: "var(--ink)" }}
          >
            {decision.cta}
            <ArrowRight className="w-3.5 h-3.5 md:w-4 md:h-4" strokeWidth={2.5} />
          </div>
        </div>
      </Link>
    </div>
  )
}
