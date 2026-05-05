"use client"

// BarterCarousel — paged view of barter offers for a single wanted
// player. Used by the barter detail modal in the marketplace.
//
// Each page shows one offer's "give-up" cards and the action set
// changes by viewer:
//   - my own offer: View / Edit
//   - I own the wanted card: Accept | Negotiate
//   - I already have an outstanding offer: nothing (avoid duplicates)
//   - neutral viewer: Make Barter Offer

import { useState } from "react"
import { getPlayerById } from "@/data/players"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { Player } from "@/types"

export interface BarterOffer {
  id: string
  proposer_id: string
  proposerName?: string
  wanted_player_id: string
  offered_card_ids: string[]
  offeredCards?: { playerId: string; playerName: string; rank: string; position: string; rating: number }[]
  offeredCount?: number
  counter_by?: string | null
  counter_card_ids?: string[]
  counter_status?: string | null
  status: string
  perceivedValue?: number
}

interface BarterCarouselProps {
  offers: BarterOffer[]
  iOwnThisCard: boolean
  userId: string | null
  detailPlayer: Player | undefined
  onNegotiate: (bo: BarterOffer) => void
  onAccept: (bo: BarterOffer) => void
  onMakeOffer: () => void
  hasMyOffer: boolean
}

export function BarterCarousel({
  offers, iOwnThisCard, userId, detailPlayer, onNegotiate, onAccept, onMakeOffer, hasMyOffer,
}: BarterCarouselProps) {
  const [idx, setIdx] = useState(0)
  const offer = offers[idx]
  if (!offer) return null

  const isMyOffer = offer.proposer_id === userId

  return (
    <div className="px-6 pb-4">
      {/* Navigation dots + arrows */}
      {offers.length > 1 && (
        <div className="flex items-center justify-between mb-3">
          <button onClick={() => setIdx(Math.max(0, idx - 1))} disabled={idx === 0}
            className={cn("text-2xl px-2", idx === 0 ? "text-muted/30" : "text-foreground hover:text-primary")}>&#8249;</button>
          <div className="flex gap-1.5">
            {offers.map((_, i) => (
              <button key={i} onClick={() => setIdx(i)}
                className={cn("w-2 h-2 rounded-full transition-all", i === idx ? "bg-primary w-4" : "bg-muted/30")} />
            ))}
          </div>
          <button onClick={() => setIdx(Math.min(offers.length - 1, idx + 1))} disabled={idx === offers.length - 1}
            className={cn("text-2xl px-2", idx === offers.length - 1 ? "text-muted/30" : "text-foreground hover:text-primary")}>&#8250;</button>
        </div>
      )}

      {/* Offered cards */}
      <div className="bg-background rounded-xl p-4">
        <div className="flex flex-wrap gap-2 justify-center mb-3">
          {(offer.offeredCards || []).map((c, i) => {
            const player = getPlayerById(c.playerId)
            return player ? <PlayerCardComponent key={i} player={player} size="sm" /> : null
          })}
          {(!offer.offeredCards || offer.offeredCards.length === 0) && (
            <p className="text-muted text-sm">{offer.offeredCount} cards offered</p>
          )}
        </div>
        <p className="text-right text-muted text-xs">
          {isMyOffer ? "Your offer" : `by ${offer.proposerName}`}
          {offer.counter_status === "pending" && <span className="text-amber-400 ml-2">Counter pending</span>}
        </p>
      </div>

      {/* Action buttons */}
      <div className="mt-4">
        {isMyOffer ? (
          // My own offer — always show View / Edit
          <Button variant="outline" className="w-full" onClick={() => onNegotiate(offer)}>
            View / Edit
          </Button>
        ) : iOwnThisCard ? (
          // I own the wanted card — Accept or Negotiate this specific offer
          <div className="flex gap-3">
            <Button className="flex-1" onClick={() => onAccept(offer)}>Accept</Button>
            <Button variant="outline" className="flex-1" onClick={() => onNegotiate(offer)}>Negotiate</Button>
          </div>
        ) : hasMyOffer ? (
          // I already have my own offer for this player — show nothing
          null
        ) : (
          // Neutral viewer — can make their own offer
          <Button variant="outline" className="w-full" onClick={onMakeOffer}>
            Make Barter Offer for {detailPlayer?.shortName}
          </Button>
        )}
      </div>

      {/* Offer counter */}
      {offers.length > 1 && (
        <p className="text-center text-muted text-[11px] mt-3">Offer {idx + 1} of {offers.length} (sorted by value)</p>
      )}
    </div>
  )
}
