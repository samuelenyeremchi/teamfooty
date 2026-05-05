"use client"

// Pitch views — the two pitch layouts the team builder swaps between
// at the md breakpoint:
//
//   <MobilePitch>     md-down. Portrait orientation, full-bleed,
//                     520px tall. Avatar-dot slots positioned by
//                     row/col percentages so the layout scales with
//                     device width.
//   <DesktopPitch>    md-up. Landscape, padded card surface with
//                     rounded corners and a 720px min-height. Slots
//                     live in row-stacks (FWD / MID / DEF / GK).
//
// Both share most props (slots, starters, captainId, selectedSlot,
// avgPoints, the four card handlers, accent + comp toggles) — the
// common base is captured in PitchProps below.

import { LineupFillToggle } from "./lineup-fill-toggle"
import { PitchMetricToggle, PitchSlot, MobilePitchSlot, type Slot } from "./pitch-slots"
import { cn } from "@/lib/utils"
import type { PlayerCard } from "@/types"

interface PitchProps {
  slots: Slot[]
  starters: Record<string, PlayerCard | null>
  bench?: (PlayerCard | null)[]  // unused by pitches today; kept for shape parity
  selectedSlot: string | null
  captainId: string | null
  /** Per-player avg-points map, used when pitchMetric === "avgPoints"
   *  to override the card's giant rating readout. */
  avgPoints: Record<string, number | null>
  pitchMetric: "rating" | "avgPoints"
  setPitchMetric: (m: "rating" | "avgPoints") => void
  /** Per-comp accent color for the top stripe + glow wash. */
  accent: string
  /** Vicente's comp id — wires the in-pitch Lineup Fill toggle. Undef
   *  hides the toggle. */
  compId?: string
  onSlotClick: (slot: string) => void
  onCardTap: (card: PlayerCard) => void
  onSetCaptain: (cardId: string) => void
  onRemoveCard: (slot: string) => void
}

interface DesktopPitchProps extends PitchProps {
  formationLabel: string
  filledCount: number
  totalStarters: number
}

// --------------------------------------------------------------------------
// MobilePitch — portrait pitch, full-bleed, 520px tall.
// --------------------------------------------------------------------------

export function MobilePitch({
  slots, starters, selectedSlot, captainId, avgPoints,
  pitchMetric, setPitchMetric, accent, compId,
  onSlotClick, onCardTap, onSetCaptain, onRemoveCard,
}: PitchProps) {
  return (
    <section
      className="md:hidden relative overflow-hidden"
      style={{
        height: 520,
        background: `
          radial-gradient(100% 70% at 50% 20%, var(--pitch-glow) 0%, transparent 60%),
          linear-gradient(180deg, var(--pitch-mobile-stadium) 0%, var(--pitch-mobile-stadium-end) 100%)
        `,
      }}
    >
      {/* Sprint-6 v5 chrome — per-comp accent stripe across the top
          of the pitch so the surface reads as part of the same
          stadium-scoreboard family as the dashboard carousel and
          ONE-THING chip. z-10 sits above the pitch background +
          stripes but below the page-level comp dropdown (z-30) so
          opening the dropdown doesn't get sliced by this strip. */}
      <div
        aria-hidden
        className="absolute top-0 left-0 right-0 z-10"
        style={{ height: 3, background: accent }}
      />
      {/* Soft accent glow tucked into the upper-centre of the pitch —
          adds the comp colour as a stadium-light wash without
          disturbing the green pitch identity. */}
      <div
        aria-hidden
        className="absolute pointer-events-none"
        style={{
          inset: 0,
          background: `radial-gradient(60% 28% at 50% 0%, color-mix(in srgb, ${accent} 22%, transparent) 0%, transparent 70%)`,
        }}
      />
      {/* Metric toggle — top-right of the pitch, above the forwards
          row. Switches the giant rating number on every lineup card
          from "rating" (FIFA card overall) to "avg pts" (sum /
          matches played). Pre-tournament avg renders as "—". */}
      <PitchMetricToggle metric={pitchMetric} onChange={setPitchMetric} className="absolute top-2 right-2 z-20" />
      {/* Lineup Fill — top-left, mirrored against the metric toggle. */}
      {compId && <LineupFillToggle compId={compId} className="absolute top-2 left-2 z-20" />}
      {/* Vertical stripes — mowed-turf for the portrait orientation. */}
      <div
        className="absolute inset-0"
        aria-hidden
        style={{
          background: `repeating-linear-gradient(180deg,
            var(--pitch-stripe-a) 0 52px,
            var(--pitch-stripe-b) 52px 104px)`,
        }}
      />

      {/* Pitch lines — portrait. Drawn in a viewport-stretched SVG so
          the markings scale proportionally regardless of device width. */}
      <svg
        viewBox="0 0 100 180"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden
      >
        <g stroke="var(--pitch-line)" strokeWidth="0.25" fill="none">
          <rect x="2" y="2" width="96" height="176" />
          <line x1="2" y1="90" x2="98" y2="90" />
          <circle cx="50" cy="90" r="10" />
          <rect x="25" y="2" width="50" height="22" />
          <rect x="25" y="156" width="50" height="22" />
          <rect x="38" y="2" width="24" height="10" />
          <rect x="38" y="168" width="24" height="10" />
        </g>
      </svg>

      {/* Avatar-dot slots, absolutely positioned by row/col
          percentages. Order top→bottom: FWD → MID → DEF → GK. */}
      {slots.map((slot) => {
        // Row → Y percentage mapping (portrait pitch).
        const yPct = slot.row === 1 ? 18 : slot.row === 2 ? 44 : slot.row === 3 ? 70 : 88
        // X% distributes evenly across the row's slots.
        const col = slot.col - 1
        const n = slot.totalInRow
        const xPct = n === 1 ? 50 : 18 + (col * (64 / Math.max(1, n - 1)))
        const card = starters[slot.key] || null
        return (
          <MobilePitchSlot
            key={slot.key}
            slot={slot}
            x={xPct}
            y={yPct}
            card={card}
            isCaptain={captainId === card?.id}
            isSelected={selectedSlot === slot.key}
            displayValue={
              pitchMetric === "avgPoints" && card
                ? avgPoints[card.playerId] ?? null
                : undefined
            }
            onSlotClick={() => onSlotClick(slot.key)}
            onCardTap={onCardTap}
            onSetCaptain={() => { if (card) onSetCaptain(card.id) }}
            onRemove={() => onRemoveCard(slot.key)}
          />
        )
      })}
    </section>
  )
}

// --------------------------------------------------------------------------
// DesktopPitch — landscape pitch with rounded corners + 720px min-height.
// --------------------------------------------------------------------------

export function DesktopPitch({
  slots, starters, selectedSlot, captainId, avgPoints,
  pitchMetric, setPitchMetric, accent, compId,
  onSlotClick, onCardTap, onSetCaptain, onRemoveCard,
  formationLabel, filledCount, totalStarters,
}: DesktopPitchProps) {
  return (
    <section
      className="hidden md:block relative rounded-2xl border border-border-subtle p-5 md:p-8 overflow-hidden"
      style={{
        background: "linear-gradient(180deg, var(--pitch-stadium) 0%, var(--pitch-stadium-end) 100%)",
        minHeight: 720,
      }}
    >
      {/* Sprint-6 v5 chrome — per-comp accent stripe + soft accent
          wash tucked into the upper edge. Same chrome language as
          the dashboard carousel slide and ONE-THING chip. z-10 stays
          under the page-level comp dropdown (z-30). */}
      <div
        aria-hidden
        className="absolute top-0 left-0 right-0 z-10"
        style={{ height: 4, background: accent }}
      />
      <div
        aria-hidden
        className="absolute pointer-events-none"
        style={{
          inset: 0,
          background: `radial-gradient(50% 22% at 50% 0%, color-mix(in srgb, ${accent} 18%, transparent) 0%, transparent 70%)`,
        }}
      />
      {/* Metric toggle (desktop). Same affordance as the mobile pitch
          header — sits flush in the top-right corner above the
          forwards row. */}
      <PitchMetricToggle metric={pitchMetric} onChange={setPitchMetric} className="absolute top-3 right-3 z-20" />
      {compId && <LineupFillToggle compId={compId} className="absolute top-3 left-3 z-20" />}

      {/* Broadcast layers: mowed-turf stripes + subtle grid overlay. */}
      <div className="pitch-stripes absolute inset-0 opacity-60" aria-hidden />
      <div className="pitch-grid absolute inset-0 opacity-25" aria-hidden />

      {/* Pitch markings — halfway line, center circle, both penalty boxes. */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden>
        <g stroke="var(--pitch-line)" strokeWidth="1.5" fill="none">
          <line x1="4%" y1="50%" x2="96%" y2="50%" />
          <circle cx="50%" cy="50%" r="70" />
          <circle cx="50%" cy="50%" r="3" fill="var(--pitch-line-strong)" stroke="none" />
          <rect x="22%" y="2%" width="56%" height="18%" />
          <rect x="32%" y="2%" width="36%" height="8%" />
          <rect x="22%" y="80%" width="56%" height="18%" />
          <rect x="32%" y="90%" width="36%" height="8%" />
        </g>
      </svg>

      {/* Broadcast labels — pushed below the toggles so the top edge
          of the pitch is clear (Lineup Fill on the left, rating /
          avg-pts on the right). */}
      <div className="absolute top-12 left-5 flex items-center gap-2.5 z-10">
        <span
          aria-hidden
          className="tf-pulse"
          style={{ width: 6, height: 6, borderRadius: "50%", background: accent, display: "inline-block" }}
        />
        <span className="eyebrow text-text-secondary">Formation · {formationLabel}</span>
      </div>
      <div className="absolute top-12 right-5 mono text-[10px] text-muted tracking-[0.1em] z-10">
        {filledCount} / {totalStarters} STARTERS
      </div>

      {/* Rows — FWD / MID / DEF / GK from top to bottom. */}
      <div className="relative h-full flex flex-col justify-around pt-10 pb-5 min-h-[640px]">
        {[1, 2, 3, 4].map((row) => {
          const rowSlots = slots.filter((s) => s.row === row)
          return (
            <div key={row} className={cn(
              "flex justify-around items-start",
              rowSlots.length === 1 && "justify-center",
              rowSlots.length > 1 && "px-[6%]",
            )}>
              {rowSlots.map((slot) => {
                const card = starters[slot.key] || null
                return (
                  <PitchSlot
                    key={slot.key}
                    slot={slot}
                    card={card}
                    isSelected={selectedSlot === slot.key}
                    isCaptain={captainId === card?.id}
                    displayValue={
                      pitchMetric === "avgPoints" && card
                        ? avgPoints[card.playerId] ?? null
                        : undefined
                    }
                    onSlotClick={() => onSlotClick(slot.key)}
                    onCardTap={onCardTap}
                    onSetCaptain={() => { if (card) onSetCaptain(card.id) }}
                    onRemove={() => onRemoveCard(slot.key)}
                  />
                )
              })}
            </div>
          )
        })}
      </div>
    </section>
  )
}
