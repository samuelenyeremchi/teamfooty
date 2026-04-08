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
  offer: { id: string; proposer_id: string; proposerName: string; wanted_player_id: string; offered_card_ids: string[]; counter_status?: string }
  onClose: () => void
  onAction: () => void
}

interface CardInfo { playerId: string; playerName: string; rank: string; position: string; rating: number }
interface ThreadMsg { id: string; sender_id: string; senderName: string; message_type: string; cards: CardInfo[]; message?: string; created_at: string }

export function BarterNegotiate({ offer, onClose, onAction }: Props) {
  const authFetch = useAuthFetch()
  const { userId, cards } = useAppStore()
  const [thread, setThread] = useState<ThreadMsg[]>([])
  const [currentOffer, setCurrentOffer] = useState<CardInfo[]>([])
  const [counterOffer, setCounterOffer] = useState<CardInfo[]>([])
  const [otherCards, setOtherCards] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedCards, setSelectedCards] = useState<Set<string>>(new Set())
  const [counterMessage, setCounterMessage] = useState("")
  const [status, setStatus] = useState<string | null>(null)
  const [processing, setProcessing] = useState(false)
  const [expandedMsg, setExpandedMsg] = useState<string | null>(null)
  const [showNegotiate, setShowNegotiate] = useState(false)

  const wantedPlayer = getPlayerById(offer.wanted_player_id)
  const myCardOfWantedPlayer = cards.find((c) => c.playerId === offer.wanted_player_id)
  const isProposer = offer.proposer_id === userId

  useEffect(() => {
    async function load() {
      setLoading(true)

      // Load thread with card details
      try {
        const res = await authFetch("/api/barter", {
          method: "POST",
          body: JSON.stringify({ action: "get-thread", userId: userId || "anon", offerId: offer.id }),
        })
        const data = await res.json()
        setThread(data.messages || [])
        setCurrentOffer(data.currentOffer || [])
        setCounterOffer(data.counterOffer || [])
      } catch {}

      // Load other party's collection for counter-offering
      const targetId = isProposer ? (offer as any).counter_by : offer.proposer_id
      if (targetId) {
        try {
          const res = await fetch(`/api/collection?userId=${targetId}`)
          const data = await res.json()
          setOtherCards(data.cards || [])
        } catch {}
      }

      setLoading(false)
    }
    load()
  }, [offer.id])

  const handleAccept = async () => {
    if (!userId) return
    setProcessing(true)
    let res
    if (!isProposer && myCardOfWantedPlayer) {
      res = await authFetch("/api/barter", { method: "POST", body: JSON.stringify({ action: "accept-open-barter", userId, offerId: offer.id, cardId: myCardOfWantedPlayer.id }) })
    } else if (isProposer) {
      res = await authFetch("/api/barter", { method: "POST", body: JSON.stringify({ action: "accept-counter", userId, offerId: offer.id }) })
    }
    if (res) {
      const data = await res.json()
      setStatus(data.success ? "Trade complete! Cards swapped." : (data.error || "Failed"))
      if (data.success) setTimeout(() => { onAction(); onClose() }, 1500)
    }
    setProcessing(false)
  }

  const handleNegotiate = async () => {
    if (!userId || selectedCards.size === 0) return
    setProcessing(true)
    const res = await authFetch("/api/barter", {
      method: "POST",
      body: JSON.stringify({ action: "negotiate", userId, offerId: offer.id, offeredCardIds: [...selectedCards], message: counterMessage || undefined }),
    })
    const data = await res.json()
    if (data.success) {
      setStatus("Counter-offer sent!")
      setSelectedCards(new Set())
      setCounterMessage("")
      setShowNegotiate(false)
      // Reload thread
      const threadRes = await authFetch("/api/barter", { method: "POST", body: JSON.stringify({ action: "get-thread", userId, offerId: offer.id }) })
      const threadData = await threadRes.json()
      setThread(threadData.messages || [])
      setCurrentOffer(threadData.currentOffer || [])
      setCounterOffer(threadData.counterOffer || [])
    } else { setStatus(data.error || "Failed") }
    setProcessing(false)
    setTimeout(() => setStatus(null), 3000)
  }

  const toggleCard = (id: string) => { const n = new Set(selectedCards); n.has(id) ? n.delete(id) : n.add(id); setSelectedCards(n) }

  // Render a mini card row
  const renderCards = (cardInfos: CardInfo[]) => (
    <div className="flex flex-wrap gap-2 mt-2">
      {cardInfos.map((c, i) => {
        const player = getPlayerById(c.playerId)
        return player ? <PlayerCardComponent key={i} player={player} size="sm" /> : (
          <div key={i} className="w-24 h-36 bg-background rounded-xl flex items-center justify-center text-muted text-xs">{c.playerName}</div>
        )
      })}
    </div>
  )

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-card-border rounded-3xl max-w-3xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="p-6 border-b border-card-border">
          <h3 className="text-xl font-bold text-white">Barter Negotiation</h3>
          <p className="text-muted text-sm">
            {isProposer ? `You want ${wantedPlayer?.shortName || "a card"}` : `${offer.proposerName} wants your ${wantedPlayer?.shortName || "card"}`}
          </p>
        </div>

        <div className="p-6 space-y-5">
          {status && (
            <div className={cn("rounded-xl p-3 text-center", status.includes("complete") || status.includes("sent") ? "bg-primary/10 text-primary" : "bg-red-500/10 text-red-400")}>
              <p className="text-sm font-medium">{status}</p>
            </div>
          )}

          {/* Negotiation History — clickable to reveal cards */}
          {thread.length > 0 && (
            <div>
              <h4 className="text-white font-bold text-sm mb-2">Negotiation History</h4>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {thread.map((msg) => (
                  <div key={msg.id}>
                    <button
                      onClick={() => setExpandedMsg(expandedMsg === msg.id ? null : msg.id)}
                      className={cn("w-full text-left rounded-lg px-3 py-2 text-sm hover:bg-white/5 transition-colors",
                        msg.sender_id === userId ? "bg-primary/10 ml-4" : "bg-background mr-4")}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white text-xs">{msg.senderName}</span>
                        <span className="text-muted text-[10px]">{new Date(msg.created_at).toLocaleString()}</span>
                      </div>
                      <p className="text-muted text-xs">
                        {msg.message_type === "initial" && `Posted barter offer (${msg.cards.length} cards) — tap to view`}
                        {msg.message_type === "counter" && `Counter-offer: ${msg.cards.length} cards${msg.message ? ` — "${msg.message}"` : ""} — tap to view`}
                        {msg.message_type === "accept" && "Accepted the trade!"}
                        {msg.message_type === "cancel" && "Cancelled the offer"}
                      </p>
                    </button>
                    {/* Expanded card view */}
                    {expandedMsg === msg.id && msg.cards.length > 0 && (
                      <div className="mt-1 ml-4 bg-background/50 rounded-lg p-3">
                        {renderCards(msg.cards)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Current state: Your Offer / Their Offer + Counter */}
          <div className="border-t border-card-border pt-4">
            {isProposer ? (
              <>
                {/* Proposer view */}
                <div className="mb-4">
                  <h4 className="text-white font-bold text-sm mb-1">Your Current Offer ({currentOffer.length} cards)</h4>
                  {renderCards(currentOffer)}
                </div>

                {counterOffer.length > 0 && (
                  <div className="mb-4 bg-amber-500/5 border border-amber-500/20 rounded-xl p-4">
                    <h4 className="text-amber-400 font-bold text-sm mb-1">Counter-Offer — they want these instead:</h4>
                    {renderCards(counterOffer)}
                    <div className="flex gap-3 mt-3">
                      <Button className="flex-1" onClick={handleAccept} disabled={processing}>
                        {processing ? "Processing..." : "Accept Counter"}
                      </Button>
                      <Button variant="outline" className="flex-1" onClick={() => setShowNegotiate(true)}>
                        Renegotiate
                      </Button>
                    </div>
                  </div>
                )}

                {counterOffer.length === 0 && thread.length > 1 && (
                  <div className="mb-4 bg-blue-500/5 border border-blue-500/20 rounded-xl p-4 text-center">
                    <p className="text-blue-400 text-sm">Waiting for their response to your updated offer...</p>
                  </div>
                )}

                {counterOffer.length === 0 && (
                  <div className="flex gap-3">
                    <Button variant="outline" onClick={() => setShowNegotiate(true)}>Edit Offer</Button>
                    <Button variant="outline" onClick={async () => {
                      if (!confirm("Are you sure you want to cancel this barter offer? This cannot be undone.")) return
                      await authFetch("/api/barter", { method: "POST", body: JSON.stringify({ action: "cancel-open-barter", userId, offerId: offer.id }) })
                      onAction(); onClose()
                    }}>Cancel Offer</Button>
                  </div>
                )}
              </>
            ) : (
              <>
                {/* Card owner view */}
                <div className="mb-4">
                  <h4 className="text-white font-bold text-sm mb-1">Their Offer ({currentOffer.length} cards)</h4>
                  {renderCards(currentOffer)}
                </div>

                {myCardOfWantedPlayer && (
                  <div className="flex gap-3 mb-4">
                    <Button className="flex-1" onClick={handleAccept} disabled={processing}>
                      {processing ? "Processing..." : `Accept (give ${wantedPlayer?.shortName}, get ${currentOffer.length} cards)`}
                    </Button>
                    <Button variant="outline" className="flex-1" onClick={() => setShowNegotiate(true)}>
                      Negotiate
                    </Button>
                  </div>
                )}

                {counterOffer.length > 0 && (
                  <div className="mb-4">
                    <h4 className="text-muted font-bold text-sm mb-1">Your Counter-Offer:</h4>
                    {renderCards(counterOffer)}
                    <div className="flex gap-2 mt-2">
                      <Button size="sm" variant="outline" onClick={() => setShowNegotiate(true)}>Edit</Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Negotiate section — select cards */}
          {showNegotiate && (
            <div className="border-t border-card-border pt-4">
              <h4 className="text-white font-bold text-sm mb-2">
                {isProposer ? "Update your offer" : `Pick cards you want from ${offer.proposerName}`}
              </h4>
              <p className="text-muted text-xs mb-3">
                {isProposer ? "Select cards from your collection to offer" : "Browse their collection and select what you'd prefer"}
              </p>

              <div className="flex flex-wrap gap-2 mb-4 max-h-60 overflow-y-auto">
                {isProposer ? (
                  cards.map((card) => {
                    const player = card.player
                    return (
                      <div key={card.id} className={cn("cursor-pointer", selectedCards.has(card.id) && "ring-2 ring-primary rounded-xl")}
                        onClick={() => toggleCard(card.id)}>
                        <PlayerCardComponent player={player} card={card} size="sm" selected={selectedCards.has(card.id)} />
                      </div>
                    )
                  })
                ) : (
                  otherCards.map((c: any) => {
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
                  <div className="flex gap-3">
                    <Button className="flex-1" onClick={handleNegotiate} disabled={processing}>
                      {processing ? "Sending..." : `Send ${isProposer ? "Updated Offer" : "Counter"} (${selectedCards.size} cards)`}
                    </Button>
                    <Button variant="outline" onClick={() => { setShowNegotiate(false); setSelectedCards(new Set()) }}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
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
