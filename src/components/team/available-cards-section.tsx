"use client"

// Available section — the user's owned cards that aren't currently
// in lineup or bench. When a pitch slot is selected the title
// changes to "Pick a <position>" and the list filters to that
// position only; when no slot is selected the user can still tap a
// card to set it as the next selection.
//
// Empty state offers a one-tap jump to the marketplace.

import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import type { PlayerCard, Position } from "@/types"

interface AvailableCardsSectionProps {
  cards: PlayerCard[]
  selectedSlot: string | null
  positionFilter: Position | null
  onCardSelect: (card: PlayerCard) => void
}

export function AvailableCardsSection({
  cards, selectedSlot, positionFilter, onCardSelect,
}: AvailableCardsSectionProps) {
  return (
    <section className="tf-card p-5">
      <div className="flex items-baseline justify-between mb-2">
        <h3 className="font-display text-[22px]">
          {selectedSlot
            ? `Pick a ${positionFilter || "card"}`
            : "Available"}
        </h3>
        <span className="mono text-[11px] text-primary">{cards.length} cards</span>
      </div>
      <p className="text-[11px] text-muted mb-3.5 leading-snug">
        {selectedSlot
          ? "Tap a card below to fill this slot."
          : "Tap a pitch slot to filter by position."}
      </p>

      {cards.length === 0 ? (
        <div className="text-center py-5">
          <p className="text-text-primary text-sm">No {positionFilter || ""} cards available</p>
          <p className="text-muted text-[12px] mt-1 mb-3">Head to the marketplace to trade for more.</p>
          <Button variant="outline" size="sm" onClick={() => window.location.href = "/marketplace"}>
            Go to Marketplace
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {cards.slice(0, 20).map((card) => (
            <PlayerCardComponent
              key={card.id}
              player={card.player}
              card={card}
              size="sm"
              onClick={() => onCardSelect(card)}
            />
          ))}
        </div>
      )}
    </section>
  )
}
