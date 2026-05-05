"use client"

// Bench section — three slots below the pitch. Each slot is either
// a filled mini-card (with a remove dot) or a dashed empty outline
// labelled Bench 1 / 2 / 3. Selected state lifts the active border
// to primary.
//
// Inline below the pitch on every breakpoint per design spec round
// 6 (was previously stuffed into a desktop right rail).

import { X as XIcon } from "lucide-react"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { cn } from "@/lib/utils"
import type { PlayerCard } from "@/types"

interface BenchSectionProps {
  bench: (PlayerCard | null)[]
  selectedSlot: string | null
  onCardSelect: (card: PlayerCard) => void
  onSlotClick: (slot: string) => void
  onRemoveCard: (slot: string) => void
}

export function BenchSection({
  bench, selectedSlot, onCardSelect, onSlotClick, onRemoveCard,
}: BenchSectionProps) {
  return (
    <section className="tf-card p-5">
      <h3 className="font-display text-[22px] mb-3.5">Bench</h3>
      <div className="flex gap-2.5">
        {bench.map((card, i) => {
          const benchSlot = `bench${i}`
          return card ? (
            <div key={i} className="relative">
              <PlayerCardComponent
                player={card.player}
                card={card}
                size="sm"
                onClick={() => onCardSelect(card)}
                selected={selectedSlot === benchSlot}
              />
              <button
                onClick={() => onRemoveCard(benchSlot)}
                className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-state-danger rounded-full text-white flex items-center justify-center"
                aria-label="Remove"
              >
                <XIcon className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <button
              key={i}
              onClick={() => onSlotClick(benchSlot)}
              className={cn(
                "w-24 aspect-[63/88] rounded-lg border border-dashed flex items-center justify-center transition-colors",
                selectedSlot === benchSlot
                  ? "border-primary bg-primary/10"
                  : "border-border-subtle hover:border-border-soft",
              )}
            >
              <span className="text-muted text-[11px]">Bench {i + 1}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
