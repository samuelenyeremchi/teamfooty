"use client"

import { useState, useEffect } from "react"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useAuthFetch } from "@/lib/auth-fetch"
import { useAppStore } from "@/lib/store"
import { getPlayerById } from "@/data/players"
import { RANK_LABELS, type PlayerRank } from "@/types"

interface Props {
  offer: { id: string; proposer_id: string; proposerName: string; wanted_player_id: string; offered_card_ids: string[] }
  onClose: () => void
  onAction: () => void
}

interface ThreadMessage {
  id: string
  sender_id: string
  senderName: string
  message_type: string
  offered_card_ids?: string[]
  message?: string
  created_at: string
}

interface PublicCard {
  id: string; playerId: string; playerName: string; position: string; rank: string; rating: number; nationality: string; nationalityCode: string
}

export function BarterNegotiate({ offer, onClose, onAction }: Props) {
  const authFetch = useAuthFetch()
  const { userId, cards } = useAppStore()
  const [otherCards, setOtherCards] = useState<PublicCard[]>([])
  const [otherName, setOtherName] = useState(offer.proposerName)
  const [thread, setThread] = useState<ThreadMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedCards, setSelectedCards] = useState<Set<string>>(new Set())
  const [counterMessage, setCounterMessage] = useState("")
  const [status, setStatus] = useState<string | null>(null)
  const [processing, setProcessing] = useState(false)

  const wantedPlayer = getPlayerById(offer.wanted_player_id)
  const myCardOfWantedPlayer = cards.find((c) => c.playerId === offer.wanted_player_id)
  const isProposer = offer.proposer_id === userId
  const otherPartyId = isProposer ? null : offer.proposer_id // proposer views counter-party's cards

  useEffect(() => {
    async function load() {
      setLoading(true)

      // Load the other party's collection
      // Load the other party's collection
      // Card owner → load proposer's cards (to counter-offer)
      // Proposer → load counter-offerer's cards (if any counter exists)
      const targetUserId = isProposer ? (offer as any).counter_by : offer.proposer_id
      if (targetUserId) {
        const res = await fetch(`/api/collection?userId=${targetUserId}`)
        const data = await res.json()
        setOtherCards(data.cards || [])
        if (data.user?.displayName) setOtherName(data.user.displayName)
      }

      // Load negotiation thread
      try {
        const res = await authFetch("/api/barter", {
          method: "POST",
          body: JSON.stringify({ action: "get-thread", userId: userId || "anon", offerId: offer.id }),
        })
        const data = await res.json()
        setThread(data.messages || [])
      } catch {}

      setLoading(false)
    }
    load()
  }, [offer.id, offer.proposer_id, isProposer, authFetch, userId])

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

  const handleAcceptCounter = async () => {
    if (!userId) return
    setProcessing(true)
    try {
      const cardId = myCardOfWantedPlayer?.id
      const res = await authFetch("/api/barter", {
        method: "POST",
        body: JSON.stringify({ action: "accept-counter", userId, offerId: offer.id, cardId }),
      })
      const data = await res.json()
      setStatus(data.success ? "Trade complete!" : (data.error || "Failed"))
      if (data.success) setTimeout(() => { onAction(); onClose() }, 1500)
    } catch { setStatus("Failed") }
    setProcessing(false)
  }

  const handleNegotiate = async () => {
    if (!userId || selectedCards.size === 0) return
    setProcessing(true)
    try {
      const res = await authFetch("/api/barter", {
        method: "POST",
        body: JSON.stringify({ action: "negotiate", userId, offerId: offer.id, offeredCardIds: [...selectedCards], message: counterMessage || undefined }),
      })
      const data = await res.json()
      if (data.success) {
        setStatus("Counter-offer sent!")
        setSelectedCards(new Set())
        setCounterMessage("")
        // Reload thread
        const threadRes = await authFetch("/api/barter", { method: "POST", body: JSON.stringify({ action: "get-thread", userId, offerId: offer.id }) })
        const threadData = await threadRes.json()
        setThread(threadData.messages || [])
      } else { setStatus(data.error || "Failed") }
    } catch { setStatus("Failed") }
    setProcessing(false)
    setTimeout(() => setStatus(null), 3000)
  }

  const toggleCard = (id: string) => {
    const next = new Set(selectedCards)
    next.has(id) ? next.delete(id) : next.add(id)
    setSelectedCards(next)
  }

  // Cards available for counter: if I'm the card owner, browse proposer's collection
  // If I'm the proposer, offer my own cards
  const counterPool = isProposer ? cards : otherCards.map((c) => {
    const player = getPlayerById(c.playerId)
    return player ? { ...c, player } : null
  }).filter(Boolean)

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-card-border rounded-3xl max-w-3xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="p-6 border-b border-card-border">
          <h3 className="text-xl font-bold text-white">Barter Negotiation</h3>
          <p className="text-muted text-sm">
            {isProposer ? `You want ${wantedPlayer?.shortName || "a card"}` : `${otherName} wants your ${wantedPlayer?.shortName || "card"}`}
          </p>
        </div>

        <div className="p-6">
          {status && (
            <div className={cn("rounded-xl p-3 mb-4 text-center", status.includes("complete") || status.includes("sent") ? "bg-primary/10 text-primary" : "bg-red-500/10 text-red-400")}>
              <p className="text-sm font-medium">{status}</p>
            </div>
          )}

          {/* Negotiation thread */}
          {thread.length > 0 && (
            <div className="mb-6">
              <h4 className="text-white font-bold text-sm mb-2">Negotiation History</h4>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {thread.map((msg) => (
                  <div key={msg.id} className={cn("rounded-lg px-3 py-2 text-sm",
                    msg.sender_id === userId ? "bg-primary/10 ml-8" : "bg-background mr-8")}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-white text-xs">{msg.senderName}</span>
                      <span className="text-muted text-[10px]">{new Date(msg.created_at).toLocaleString()}</span>
                    </div>
                    {msg.message_type === "initial" && <p className="text-muted">Posted barter offer ({msg.offered_card_ids?.length || 0} cards)</p>}
                    {msg.message_type === "counter" && <p className="text-muted">Counter-offer: {msg.offered_card_ids?.length || 0} cards{msg.message ? ` — "${msg.message}"` : ""}</p>}
                    {msg.message_type === "accept" && <p className="text-primary font-bold">Accepted the trade!</p>}
                    {msg.message_type === "cancel" && <p className="text-red-400">Cancelled the offer</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* What's being offered */}
          <div className="mb-6">
            <h4 className="text-white font-bold text-sm mb-2">Currently Offered ({offer.offered_card_ids.length} cards):</h4>
            {loading ? <p className="text-muted text-sm">Loading...</p> : (
              <div className="flex flex-wrap gap-2">
                {offer.offered_card_ids.map((cardId) => {
                  const found = otherCards.find((c) => c.id === cardId)
                  const player = found ? getPlayerById(found.playerId) : null
                  return player ? <PlayerCardComponent key={cardId} player={player} size="sm" /> : (
                    <div key={cardId} className="w-24 h-36 bg-background rounded-xl flex items-center justify-center text-muted text-xs">Card</div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Action buttons */}
          {!isProposer && myCardOfWantedPlayer && (
            <div className="mb-4">
              <Button className="w-full mb-2" onClick={handleAccept} disabled={processing}>
                {processing ? "Processing..." : `Accept (give ${wantedPlayer?.shortName}, get ${offer.offered_card_ids.length} cards)`}
              </Button>
            </div>
          )}

          {isProposer && thread.some((m) => m.message_type === "counter" && m.sender_id !== userId) && (
            <div className="mb-4">
              <Button className="w-full mb-2" onClick={handleAcceptCounter} disabled={processing}>
                Accept Counter-Offer
              </Button>
            </div>
          )}

          {/* Counter-offer section */}
          <div className="border-t border-card-border pt-4">
            <h4 className="text-white font-bold text-sm mb-2">
              {isProposer ? "Update your offer (select different cards)" : "Counter-offer: pick cards you'd prefer"}
            </h4>
            <p className="text-muted text-xs mb-3">
              {isProposer
                ? "Select cards from your collection to offer instead"
                : `Browse ${otherName}'s collection and select what you'd prefer`}
            </p>

            <div className="flex flex-wrap gap-2 mb-4 max-h-60 overflow-y-auto">
              {isProposer ? (
                cards.map((card) => (
                  <div key={card.id} className={cn("cursor-pointer", selectedCards.has(card.id) && "ring-2 ring-primary rounded-xl")}
                    onClick={() => toggleCard(card.id)}>
                    <PlayerCardComponent player={card.player} card={card} size="sm" selected={selectedCards.has(card.id)} />
                  </div>
                ))
              ) : (
                otherCards.map((c) => {
                  const player = getPlayerById(c.playerId)
                  if (!player) return null
                  return (
                    <div key={c.id} className={cn("cursor-pointer", selectedCards.has(c.id) && "ring-2 ring-primary rounded-xl")}
                      onClick={() => toggleCard(c.id)}>
                      <PlayerCardComponent player={player} size="sm" selected={selectedCards.has(c.id)} />
                    </div>
                  )
                })
              )}
            </div>

            {selectedCards.size > 0 && (
              <div>
                <input type="text" placeholder="Optional message..." value={counterMessage}
                  onChange={(e) => setCounterMessage(e.target.value)}
                  className="w-full bg-background border border-card-border rounded-xl px-4 py-2 text-white text-sm placeholder:text-muted focus:outline-none focus:border-primary mb-3" />
                <Button variant="outline" className="w-full" onClick={handleNegotiate} disabled={processing}>
                  {processing ? "Sending..." : `Send Counter (${selectedCards.size} cards)`}
                </Button>
              </div>
            )}
          </div>
        </div>

        <button onClick={onClose} className="w-full py-3 text-muted text-sm hover:text-white transition-colors border-t border-card-border">
          Close
        </button>
      </div>
    </div>
  )
}
