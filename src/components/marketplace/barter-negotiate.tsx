"use client"

import { useState, useEffect } from "react"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useAuthFetch } from "@/lib/auth-fetch"
import { useAppStore } from "@/lib/store"
import { getPlayerById } from "@/data/players"
import { RANK_LABELS, type PlayerRank, type Player } from "@/types"

interface BarterOffer {
  id: string
  proposer_id: string
  proposerName: string
  wanted_player_id: string
  offered_card_ids: string[]
  offeredCount: number
  counter_status?: string
  counter_card_ids?: string[]
}

interface PublicCard {
  id: string
  playerId: string
  playerName: string
  position: string
  rank: string
  rating: number
  nationality: string
  nationalityCode: string
  isListed: boolean
}

interface Props {
  offer: BarterOffer
  onClose: () => void
  onAction: () => void
}

export function BarterNegotiate({ offer, onClose, onAction }: Props) {
  const authFetch = useAuthFetch()
  const { userId, cards } = useAppStore()
  const [proposerCards, setProposerCards] = useState<PublicCard[]>([])
  const [proposerName, setProposerName] = useState(offer.proposerName)
  const [loading, setLoading] = useState(true)
  const [selectedForCounter, setSelectedForCounter] = useState<Set<string>>(new Set())
  const [counterMessage, setCounterMessage] = useState("")
  const [status, setStatus] = useState<string | null>(null)
  const [processing, setProcessing] = useState(false)

  const wantedPlayer = getPlayerById(offer.wanted_player_id)
  const myCardOfWantedPlayer = cards.find((c) => c.playerId === offer.wanted_player_id)

  // Load proposer's collection
  useEffect(() => {
    async function loadCollection() {
      setLoading(true)
      try {
        const res = await fetch(`/api/collection?userId=${offer.proposer_id}`)
        const data = await res.json()
        setProposerCards(data.cards || [])
        if (data.user?.displayName) setProposerName(data.user.displayName)
      } catch {}
      setLoading(false)
    }
    loadCollection()
  }, [offer.proposer_id])

  // Accept the original offer (give my card, get their offered cards)
  const handleAccept = async () => {
    if (!userId || !myCardOfWantedPlayer) return
    setProcessing(true)
    try {
      const res = await authFetch("/api/barter", {
        method: "POST",
        body: JSON.stringify({ action: "accept-open-barter", userId, offerId: offer.id, cardId: myCardOfWantedPlayer.id }),
      })
      const data = await res.json()
      setStatus(data.success ? "Trade complete! Cards swapped." : (data.error || "Failed"))
      if (data.success) setTimeout(() => { onAction(); onClose() }, 1500)
    } catch { setStatus("Failed") }
    setProcessing(false)
  }

  // Send counter-offer (I want different cards from them)
  const handleCounter = async () => {
    if (!userId || selectedForCounter.size === 0) return
    setProcessing(true)
    try {
      const res = await authFetch("/api/barter", {
        method: "POST",
        body: JSON.stringify({
          action: "counter-offer", userId, offerId: offer.id,
          wantedCardIds: [...selectedForCounter],
          message: counterMessage || undefined,
        }),
      })
      const data = await res.json()
      setStatus(data.success ? "Counter-offer sent! Waiting for response." : (data.error || "Failed"))
      if (data.success) setTimeout(() => { onAction(); onClose() }, 2000)
    } catch { setStatus("Failed") }
    setProcessing(false)
  }

  const toggleCounter = (cardId: string) => {
    const next = new Set(selectedForCounter)
    next.has(cardId) ? next.delete(cardId) : next.add(cardId)
    setSelectedForCounter(next)
  }

  // Get the offered cards (the ones proposer is giving away)
  const offeredCards = proposerCards.filter((c) => offer.offered_card_ids.includes(c.id))
  // Get the rest of proposer's collection (for counter-offer selection)
  const otherCards = proposerCards.filter((c) => !offer.offered_card_ids.includes(c.id))

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-card-border rounded-3xl max-w-3xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="p-6 border-b border-card-border">
          <h3 className="text-xl font-bold text-white">Barter Negotiation</h3>
          <p className="text-muted text-sm">{proposerName} wants your {wantedPlayer?.shortName || "card"}</p>
        </div>

        <div className="p-6">
          {/* Status */}
          {status && (
            <div className={cn("rounded-xl p-3 mb-4 text-center", status.includes("complete") || status.includes("sent") ? "bg-primary/10 text-primary" : "bg-red-500/10 text-red-400")}>
              <p className="text-sm font-medium">{status}</p>
            </div>
          )}

          {/* What they want */}
          <div className="mb-6">
            <h4 className="text-white font-bold text-sm mb-2">They want:</h4>
            {wantedPlayer && (
              <div className="flex items-center gap-3 bg-background rounded-xl p-3">
                <PlayerCardComponent player={wantedPlayer} size="sm" />
                <div>
                  <p className="text-white font-bold">{wantedPlayer.name}</p>
                  <p className="text-muted text-xs">{wantedPlayer.position} / {RANK_LABELS[wantedPlayer.rank]}</p>
                </div>
                {myCardOfWantedPlayer ? (
                  <span className="ml-auto text-primary text-xs font-bold bg-primary/10 px-2 py-1 rounded">You own this</span>
                ) : (
                  <span className="ml-auto text-red-400 text-xs font-bold bg-red-500/10 px-2 py-1 rounded">You don&apos;t own this</span>
                )}
              </div>
            )}
          </div>

          {/* What they're offering */}
          <div className="mb-6">
            <h4 className="text-white font-bold text-sm mb-2">They&apos;re offering ({offeredCards.length} cards):</h4>
            <div className="flex flex-wrap gap-2">
              {loading ? <p className="text-muted text-sm">Loading...</p> : offeredCards.map((c) => {
                const player = getPlayerById(c.playerId)
                return player ? <PlayerCardComponent key={c.id} player={player} size="sm" /> : null
              })}
            </div>
          </div>

          {/* Accept or Counter */}
          {myCardOfWantedPlayer && (
            <div className="space-y-4">
              {/* Accept button */}
              <Button className="w-full" onClick={handleAccept} disabled={processing}>
                {processing ? "Processing..." : `Accept Trade (give ${wantedPlayer?.shortName}, get ${offeredCards.length} cards)`}
              </Button>

              {/* Or counter */}
              <div className="border-t border-card-border pt-4">
                <h4 className="text-white font-bold text-sm mb-2">Or counter-offer: pick different cards you want from them</h4>
                <p className="text-muted text-xs mb-3">Browse {proposerName}&apos;s other cards and select what you&apos;d prefer instead.</p>

                {loading ? <p className="text-muted text-sm">Loading collection...</p> : (
                  <div className="flex flex-wrap gap-2 mb-4">
                    {otherCards.map((c) => {
                      const player = getPlayerById(c.playerId)
                      if (!player) return null
                      return (
                        <div key={c.id} className={cn("cursor-pointer", selectedForCounter.has(c.id) && "ring-2 ring-primary rounded-xl")}
                          onClick={() => toggleCounter(c.id)}>
                          <PlayerCardComponent player={player} size="sm" selected={selectedForCounter.has(c.id)} />
                        </div>
                      )
                    })}
                    {otherCards.length === 0 && <p className="text-muted text-sm">No other cards available.</p>}
                  </div>
                )}

                {selectedForCounter.size > 0 && (
                  <div>
                    <input type="text" placeholder="Optional message (e.g. 'I'd prefer these instead')" value={counterMessage}
                      onChange={(e) => setCounterMessage(e.target.value)}
                      className="w-full bg-background border border-card-border rounded-xl px-4 py-2 text-white text-sm placeholder:text-muted focus:outline-none focus:border-primary mb-3" />
                    <Button variant="outline" className="w-full" onClick={handleCounter} disabled={processing}>
                      Send Counter ({selectedForCounter.size} cards)
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <button onClick={onClose} className="w-full py-3 text-muted text-sm hover:text-white transition-colors border-t border-card-border">
          Close
        </button>
      </div>
    </div>
  )
}
