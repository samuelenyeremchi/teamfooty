"use client"

// Slot UI for the stat-comp picker.
//
//   SlotTile        — one slot in the lineup grid. Three states:
//                       (1) filled with a PlayerCard (with hover-x clear)
//                       (2) empty bench tile (dashed-border "Bench N")
//                       (3) empty lineup tile (jersey silhouette + plus
//                           crosshair, sized to the filled card footprint)
//                     Pre-filled (heuristic-picked) cards get a primary
//                     ring + "Pre-filled" eyebrow underneath.
//
//   SlotPickerModal — tap-to-fill overlay. Same UX as a select — the
//                     slot's eligible inventory rendered as a grid, tap
//                     a card to confirm. Cards already assigned to
//                     another slot get an "In {other-slot}" hint badge.

import { X } from "lucide-react"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { cn } from "@/lib/utils"
import type { PlayerCard } from "@/types"

// Jersey silhouette — same path as the Vicente's mobile pitch so the
// "kit on grass" empty-slot read is consistent across comps.
const JERSEY_PATH =
  "M 24 8 Q 18 8 13 10 Q 8 11 5 16 Q 3 22 4 26 Q 5 28 10 27 Q 14 26 14 22 L 14 54 Q 30 60 46 54 L 46 22 Q 46 26 50 27 Q 55 28 56 26 Q 57 22 55 16 Q 52 11 47 10 Q 42 8 36 8 Q 30 13 24 8 Z"

export function SlotTile({
  slot, index, card, disabled, isPreFilled, bench, onClick, onClear,
}: {
  slot: string
  index: number
  card: PlayerCard | null | undefined
  disabled: boolean
  isPreFilled: boolean
  bench?: boolean
  onClick: () => void
  onClear: () => void
}) {
  if (card) {
    return (
      <div className="relative group">
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          className={cn(
            "block w-full transition-transform",
            !disabled && "hover:scale-[1.02] cursor-pointer",
            isPreFilled && "ring-2 ring-primary/40 rounded-md",
          )}
          aria-label={`Slot ${slot} — ${card.player.shortName} (tap to swap)`}
        >
          <PlayerCardComponent player={card.player} card={card} size="sm" />
        </button>
        {!disabled && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onClear() }}
            className={cn(
              "absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full",
              "bg-state-danger text-white flex items-center justify-center",
              "opacity-0 group-hover:opacity-100 transition-opacity shadow-md",
            )}
            aria-label="Remove from slot"
          >
            <X className="w-3.5 h-3.5" strokeWidth={2.5} />
          </button>
        )}
        {isPreFilled && (
          <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2">
            <span className="mono uppercase text-[8px] tracking-[0.1em] font-semibold text-primary bg-card px-1.5 py-0.5 rounded">
              Pre-filled
            </span>
          </div>
        )}
      </div>
    )
  }
  // Bench empty tile — Vicente's style: dashed-border box with a
  // simple "Bench N" label. No shirt silhouette.
  if (bench) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={cn(
          "w-24 aspect-[63/88] rounded-lg border border-dashed flex items-center justify-center transition-colors",
          "border-border-subtle text-muted",
          !disabled && "hover:border-border-soft cursor-pointer",
          disabled && "opacity-50 cursor-not-allowed",
        )}
        aria-label={`Empty bench slot — tap to pick`}
      >
        <span className="text-muted text-[11px]">Bench {index}</span>
      </button>
    )
  }

  // Lineup empty tile — bare jersey silhouette sized to the filled
  // card footprint (w-24 aspect-[63/88]). No card-outline rectangle
  // around it; the shirt itself is the affordance.
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "w-24 aspect-[63/88] flex items-center justify-center transition-transform",
        !disabled && "hover:scale-[1.03] cursor-pointer",
        disabled && "opacity-50 cursor-not-allowed",
        "text-white/70",
      )}
      aria-label={`Empty pick ${index} — tap to fill`}
    >
      <svg viewBox="0 0 60 60" className="w-full h-full" aria-hidden>
        <path
          d={JERSEY_PATH}
          fill="rgba(11,11,12,0.45)"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="3 2"
          strokeLinejoin="round"
          opacity={0.85}
        />
        <g transform="translate(30 36)" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
          <line x1="-4" y1="0" x2="4" y2="0" />
          <line x1="0" y1="-4" x2="0" y2="4" />
        </g>
      </svg>
    </button>
  )
}

export function SlotPickerModal({
  slot, inventory, currentlyAssigned, onPick, onClose,
}: {
  slot: string
  inventory: PlayerCard[]
  currentlyAssigned: Record<string, string | null>
  onPick: (cardId: string) => void
  onClose: () => void
}) {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-end md:items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Choose card for ${slot}`}
        className="bg-card border border-card-border rounded-xl w-full max-w-2xl max-h-[80vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b border-card-border sticky top-0 bg-card">
          <div>
            <div className="eyebrow">Pick a card</div>
            <div className="text-xs text-muted mt-0.5">
              {slot.startsWith("bench") ? "Bench slot" : "Starter slot"} · tap a card
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-md text-muted hover:text-text-primary hover:bg-foreground/5 flex items-center justify-center"
            aria-label="Close picker"
          >
            <X className="w-4 h-4" strokeWidth={2.4} />
          </button>
        </div>
        <div className="p-4 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
          {inventory.map((card) => {
            const inUseSlot = Object.entries(currentlyAssigned).find(([s, cid]) => cid === card.id && s !== slot)?.[0]
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => onPick(card.id)}
                className="text-left hover:scale-105 transition-transform relative"
              >
                <PlayerCardComponent player={card.player} card={card} size="sm" />
                {inUseSlot && (
                  <div className="absolute inset-x-0 bottom-1 mx-1 bg-state-warning/90 text-black mono uppercase text-[8px] tracking-[0.1em] text-center py-0.5 rounded">
                    In {inUseSlot.replace("_", " ")}
                  </div>
                )}
              </button>
            )
          })}
          {inventory.length === 0 && (
            <div className="col-span-full text-center py-12 text-muted text-sm">
              No eligible cards in your inventory.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
