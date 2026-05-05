"use client"

// "My cards" marketplace tab — grid of the user's owned cards.
// Each card is clickable; tap opens the listing detail / list-for-
// sale flow via the parent's setSelectedListing handler.
//
// Renders an empty-state CTA when the user hasn't claimed their
// starter pack yet.

import { Package } from "lucide-react"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import type { PlayerCard } from "@/types"
import type { ListingData } from "@/lib/marketplace"

interface MyCardsTabProps {
  cards: PlayerCard[]
  onCardClick: (listing: ListingData) => void
}

export function MyCardsTab({ cards, onCardClick }: MyCardsTabProps) {
  if (cards.length === 0) {
    return (
      <EmptyState
        icon={<Package />}
        title="No cards yet"
        description="Claim your free pack to start trading. 11 players, one per account."
        action={<Button onClick={() => (window.location.href = "/profile")}>Claim your pack</Button>}
      />
    )
  }
  return (
    <div>
      <p className="text-muted text-sm mb-4">Click a card to list it for sale or view details</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
        {cards.map((card) => (
          <div key={card.id}>
            <PlayerCardComponent
              player={card.player}
              card={card}
              size="sm"
              showPrice={card.isListed && card.listPrice != null}
              price={card.listPrice ?? undefined}
              onClick={() => onCardClick({
                cardId: card.id,
                playerId: card.playerId,
                sellerId: card.ownerId,
                sellerName: "You",
                price: card.listPrice || 0,
                mintNumber: card.mintNumber,
                offerCount: 0,
                highestOffer: null,
                listExpiresAt: null,
                card,
              })}
            />
          </div>
        ))}
      </div>
    </div>
  )
}
