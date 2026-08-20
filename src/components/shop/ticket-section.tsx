"use client"

// Forge ticket SKU row on /shop — locked preview.
//
// Three tiers (Wood/Bronze/Silver) rendered side-by-side as a tile
// grid below the pack sections. Tickets act as virtual cards inside
// Forge combines, matching their tier's weight.
//
// NOT SHIPPING DAY ONE. The row stays visible so the slot reads as a
// coming attraction rather than vanishing from the shop, but it is
// presentational only: dimmed art under a Lock badge, no price, no
// Buy button, no inventory fetch.
//
// Pricing is deliberately absent. Tickets were priced in $TF, which
// is being removed in the S26/27 rebuild (see docs/REBUILD_S2627.md);
// what replaces it isn't decided. Showing a stale $TF figure would
// promise a currency that no longer exists, so the tiles show what a
// ticket *does* and say nothing about what it costs.
//
// This also decouples the component from `tf-display.ts` ahead of
// that module's deletion — forge weights are inlined below rather
// than imported. They mirror RANK_WEIGHT in /api/burn; if the combine
// weights change, change them in both places.

import { Flame, Lock } from "lucide-react"
import Link from "next/link"
import { TicketArt } from "./ticket-art"
import { cn } from "@/lib/utils"

type TicketTier = "wood" | "bronze" | "silver"

const TIER_META: Record<TicketTier, {
  label: string
  cardRank: string
  /** Forge combine weight — mirrors RANK_WEIGHT in /api/burn. */
  weight: number
}> = {
  wood:   { label: "Wood Ticket",   cardRank: "Squad-tier",      weight: 1 },
  bronze: { label: "Bronze Ticket", cardRank: "First-Team-tier", weight: 3 },
  silver: { label: "Silver Ticket", cardRank: "Elite-tier",      weight: 8 },
}

const TIERS: TicketTier[] = ["wood", "bronze", "silver"]

export function TicketSection() {
  return (
    <section
      className={cn(
        "relative overflow-hidden",
        "bg-surface-raised border border-border-subtle rounded-lg",
        "px-5 py-6 md:px-8 md:py-8",
        "opacity-90",
      )}
    >
      <div className="mb-5 md:mb-6">
        <p className="mono uppercase text-[10px] tracking-[0.18em] text-primary font-semibold mb-1.5 inline-flex items-center gap-1.5">
          <Flame className="w-3 h-3" strokeWidth={2.4} aria-hidden />
          Forge tickets
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-2xl md:text-3xl text-text-primary tracking-tight leading-tight">
            Coming later
          </h2>
          <span className="mono uppercase text-[10px] tracking-[0.14em] text-muted px-3 py-1.5 rounded-md border border-border-subtle bg-surface-elevated">
            Not available yet
          </span>
        </div>
        <p className="text-text-secondary text-sm leading-relaxed mt-2 max-w-xl">
          Tickets act as virtual cards inside Forge combines, matching their tier&rsquo;s weight. Use them as substitutes when you don&rsquo;t have enough cards of a given rank — combine outcome is still chance-based (
          <Link href="/cards?tab=forge" className="underline decoration-dotted underline-offset-2 hover:text-text-primary">
            see Forge
          </Link>
          ).
        </p>
      </div>

      {/* Mobile: horizontal scroll-snap carousel — each tile is a
          full-width snap target so swiping flicks between Wood /
          Bronze / Silver with crisp positioning. On desktop the
          same children render as a 3-column grid; the snap utilities
          are no-ops without overflow.

          The `-mx-5 md:mx-0 px-5 md:px-0` pair lets the mobile
          scroll-track bleed to the screen edge so users can grab
          either end during swipe, while the desktop grid stays
          contained inside the section padding. */}
      <div
        className={cn(
          "flex gap-4 md:gap-5 overflow-x-auto md:overflow-visible",
          "snap-x snap-mandatory md:snap-none",
          "-mx-5 md:mx-0 px-5 md:px-0 pb-2 md:pb-0",
          "md:grid md:grid-cols-3",
          "scrollbar-thin",
        )}
      >
        {TIERS.map((tier) => {
          const meta = TIER_META[tier]

          return (
            <div
              key={tier}
              className={cn(
                "flex flex-col items-center gap-3 p-4 rounded-md",
                "border border-border-subtle bg-surface-base",
                // Mobile: each tile is ~85vw of the viewport so the
                // next tier peeks in as an affordance, scroll-snap
                // locks position when the user releases.
                "shrink-0 w-[80vw] max-w-[320px] md:w-auto md:max-w-none",
                "snap-center md:snap-align-none",
              )}
            >
              {/* Dimmed art under a Lock badge — same locked-state
                  language as PackSection so the two rows read as one
                  system. */}
              <div className="relative">
                <TicketArt tier={tier} className="w-32 md:w-36 opacity-30 grayscale" />
                <div
                  className="absolute inset-0 flex items-center justify-center pointer-events-none"
                  aria-hidden
                >
                  <div className="flex flex-col items-center gap-2 bg-surface-base/85 backdrop-blur-sm border border-border-subtle rounded-md px-3.5 py-2.5">
                    <Lock className="w-4 h-4 text-muted" strokeWidth={1.75} />
                    <span className="mono uppercase text-[10px] tracking-[0.14em] text-muted">
                      Soon
                    </span>
                  </div>
                </div>
              </div>

              <div className="text-center w-full">
                <p className="font-display text-base md:text-lg text-text-primary tracking-tight">
                  {meta.label}
                </p>
                <p className="mono uppercase text-[10px] tracking-[0.14em] text-muted mt-0.5">
                  Weight {meta.weight} · {meta.cardRank}
                </p>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
