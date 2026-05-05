"use client"

// RightRail — desktop-only fixed right context panel.
//
// Shape:
//   ┌──────────────────────┐
//   │ ● LIVE FEED          │  ← header
//   ├──────────────────────┤
//   │ 38'  MBAPPÉ ⚽       │
//   │      +6 PTS          │  ← scrollable feed
//   │      CRISTIANO'S     │
//   │ 41'  SAKA 🅰         │
//   │      +4 PTS          │
//   │      LIONEL'S        │
//   │ ...                  │
//   ├──────────────────────┤
//   │ ▸ ONE THING          │  ← pinned footer
//   │  SET A CAPTAIN       │
//   │  LOCKS 2D 14H →      │
//   └──────────────────────┘
//
// Renders only on lg+ breakpoints (≥1024px). Mounted as a sibling of
// <main> in the app layout, so it's available across every authed
// route. Pre-tournament the live feed shows an empty state; once
// match data is wired, the feed is the user's per-comp live event
// stream.

import Link from "next/link"
import { useMemo } from "react"
import { useAppStore } from "@/lib/store"
import { useNowMs } from "@/lib/use-now"
import { WORLD_CUP_START } from "@/lib/utils"
import { getStarterSlotKeys } from "@/lib/formations"

export function RightRail() {
  const { isAuthenticated } = useAppStore()
  if (!isAuthenticated) return null

  return (
    <aside
      // hidden lg:flex — only render on wide desktop. 320px fixed width
      // matches the v6 spec; main content gets the remaining space.
      className="hidden lg:flex flex-col w-[320px] shrink-0 bg-card border-l border-border-subtle"
      aria-label="Live activity and next action"
    >
      <RailHeader />
      <RailFeed />
      <RailOneThing />
    </aside>
  )
}

function RailHeader() {
  return (
    <div className="px-4 py-3 border-b border-border-subtle">
      <div className="flex items-center gap-2">
        <span
          className="tf-pulse w-1.5 h-1.5 rounded-full bg-state-danger"
          aria-hidden
        />
        <span className="mono uppercase text-[9px] tracking-[0.18em] font-bold text-state-danger">
          LIVE FEED
        </span>
      </div>
    </div>
  )
}

function RailFeed() {
  const nowMs = useNowMs()
  const isPre = nowMs < WORLD_CUP_START.getTime()

  if (isPre) {
    return (
      <div className="flex-1 overflow-y-auto px-4 py-8 text-center">
        <div
          aria-hidden
          className="mx-auto w-10 h-10 rounded-full border border-border-subtle flex items-center justify-center text-text-quaternary mb-3"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
        </div>
        <p className="text-text-secondary text-xs leading-relaxed max-w-[220px] mx-auto">
          Live event feed opens at kickoff.
        </p>
        <p className="text-muted text-[10px] tracking-wide mt-1.5">
          June 11, 2026
        </p>
      </div>
    )
  }

  // Tournament-active state: server-side derivation pending — for now,
  // render a placeholder. Wire to /api/live-events when the endpoint
  // lands; structure is ready for the hook-up.
  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 text-center">
      <p className="text-muted text-xs">No matches in play right now.</p>
    </div>
  )
}

interface Decision {
  label: string
  cta: string
  href: string
  countdown?: string
}

function RailOneThing() {
  const { hasClaimed, squad } = useAppStore()

  const decision = useMemo<Decision | null>(() => {
    const starterSlots = getStarterSlotKeys(squad.formationId || "1-3-3-1")
    const squadAny = squad as unknown as Record<string, string | null>
    const startersAssigned = starterSlots.filter((s) => squadAny[s] != null).length

    if (!hasClaimed) {
      return { label: "Claim your free pack", cta: "Claim →", href: "/profile" }
    }
    if (startersAssigned < starterSlots.length) {
      return {
        label: `Build your squad — ${startersAssigned}/${starterSlots.length}`,
        cta: "Open team →",
        href: "/team",
      }
    }
    if (squad.captainCardId == null) {
      return { label: "Pick a captain", cta: "Pick →", href: "/team" }
    }
    return null
  }, [hasClaimed, squad])

  if (!decision) {
    return (
      <div className="border-t border-border-subtle px-4 py-3">
        <div className="mono uppercase text-[8.5px] tracking-[0.18em] font-bold text-text-quaternary">
          ▸ ALL SET
        </div>
        <p className="text-muted text-xs mt-1.5">
          Squad locked, captain picked. Sit back.
        </p>
      </div>
    )
  }

  return (
    <Link
      href={decision.href}
      className="block border-t border-primary px-4 py-3.5 bg-primary/5 hover:bg-primary/10 transition-colors"
    >
      <div className="mono uppercase text-[8.5px] tracking-[0.18em] font-bold text-primary">
        ▸ ONE THING
      </div>
      <div className="font-display text-base leading-tight mt-1.5 text-foreground">
        {decision.label}
      </div>
      {decision.countdown && (
        <div className="mono uppercase text-[9px] tracking-[0.14em] text-state-warning mt-1.5">
          {decision.countdown}
        </div>
      )}
      <div className="font-display text-xs text-primary mt-2.5">
        {decision.cta}
      </div>
    </Link>
  )
}
