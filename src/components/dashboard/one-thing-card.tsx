"use client"

import Link from "next/link"
import { useMemo } from "react"
import { useAppStore } from "@/lib/store"
import { getStarterSlotKeys } from "@/lib/formations"

// Sprint-5 ONE-THING decision chip.
//
// Compact single-line chip surfacing the user's highest-priority
// pending action — claim pack → build squad → pick captain. Sits
// alongside TodoBar (which renders any remaining secondary actions)
// so the user sees label + button and can act in one tap, no
// scrolling past chrome.
//
// Hides entirely when nothing is outstanding (or when the viewer is
// signed out). TodoBar slices [0] off so this chip isn't duplicated
// below.

type Key = "claim" | "squad" | "captain"

interface Decision {
  key: Key
  label: string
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
      return { key: "claim", label: "Get your Starter Pack", cta: "Open shop", href: "/shop" }
    }
    if (startersAssigned < starterSlots.length) {
      return {
        key: "squad",
        label: `Build your squad — ${startersAssigned}/${starterSlots.length}`,
        cta: "Open team",
        href: "/team",
      }
    }
    if (squad.captainCardId == null) {
      return { key: "captain", label: "Pick a captain (×1.5 points)", cta: "Set captain", href: "/team" }
    }
    return null
  }, [hasClaimed, squad, isAuthenticated])

  if (!decision) return null

  return (
    <div className="px-4 md:px-6 pt-3">
      <div className="flex items-center gap-2 bg-card border border-card-border rounded-full pl-3 pr-1 py-1 text-xs">
        <span className="mono uppercase text-[10px] text-muted tracking-[0.18em] mr-1 shrink-0">
          Next up
        </span>
        <span className="flex-1 min-w-0 text-foreground/85 truncate">{decision.label}</span>
        <Link
          href={decision.href}
          className="shrink-0 px-2.5 py-0.5 rounded-full bg-primary text-primary-foreground text-[11px] font-semibold hover:bg-brand-emphasis transition-colors"
        >
          {decision.cta}
        </Link>
      </div>
    </div>
  )
}
