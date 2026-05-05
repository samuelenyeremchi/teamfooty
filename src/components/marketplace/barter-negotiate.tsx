"use client"

import { useState, useEffect } from "react"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { BottomSheet } from "@/components/ui/bottom-sheet"
import { ConfirmModal } from "@/components/ui/confirm-modal"
import { cn } from "@/lib/utils"
import { useAuthFetch } from "@/lib/auth-fetch"
import { useAppStore } from "@/lib/store"
import { getPlayerById } from "@/data/players"

interface Props {
  offer: { id: string; proposer_id: string; proposerName: string; wanted_player_id: string; offered_card_ids: string[]; counter_status?: string | null }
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
  // /api/collection rows we render against the other party's
  // inventory. Only id + playerId are read; the rest of the row goes
  // unused so we keep the type minimal.
  const [otherCards, setOtherCards] = useState<{ id: string; playerId: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [selectedCards, setSelectedCards] = useState<Set<string>>(new Set())
  const [counterMessage, setCounterMessage] = useState("")
  const [status, setStatus] = useState<string | null>(null)
  const [processing, setProcessing] = useState(false)
  const [expandedMsg, setExpandedMsg] = useState<string | null>(null)
  const [showNegotiate, setShowNegotiate] = useState(false)
  // When a trade commits in DB but the NFT transfer fails, we stash the
  // barter id so the UI can offer a one-click retry.
  const [needsChainRetry, setNeedsChainRetry] = useState<string | null>(null)

  const wantedPlayer = getPlayerById(offer.wanted_player_id)
  const myCardOfWantedPlayer = cards.find((c) => c.playerId === offer.wanted_player_id)
  const isProposer = offer.proposer_id === userId

  const reload = async () => {
    try {
      const res = await authFetch("/api/barter", {
        method: "POST",
        body: JSON.stringify({ action: "get-thread", userId: userId || "anon", offerId: offer.id }),
      })
      const data = await res.json()
      setThread(data.messages || [])
      setCurrentOffer(data.currentOffer || [])
      setCounterOffer(data.counterOffer || [])
    } catch {
      setLoadError(true)
    }
  }

  useEffect(() => {
    async function load() {
      setLoading(true)
      await reload()

      // Load other party's collection for counter-offering. counter_by
      // isn't on the BarterOffer type yet (server-only field that the
      // negotiate flow sets) — narrow via a record cast.
      const targetId = isProposer
        ? (offer as unknown as Record<string, string | undefined>).counter_by
        : offer.proposer_id
      if (targetId) {
        try {
          const res = await fetch(`/api/collection?userId=${targetId}`)
          const data = await res.json()
          setOtherCards(data.cards || [])
        } catch {
          setLoadError(true)
        }
      }
      setLoading(false)
    }
    load()
    // Intentionally only depends on offer.id — `isProposer` is derived
    // from the same offer and `reload` is a fresh closure every render.
    // Re-running this effect on those churn-y deps would re-fetch the
    // whole collection every time the parent re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offer.id])

  const [pendingConfirm, setPendingConfirm] = useState<{ title: string; message: string; action: () => Promise<void> } | null>(null)

  const confirmAndExecute = (title: string, message: string, action: () => Promise<void>) => {
    setPendingConfirm({ title, message, action })
  }

  const handleAccept = () => {
    confirmAndExecute(
      "Accept Trade",
      isProposer
        ? "Accept the counter-offer? Your cards will be traded. This cannot be undone."
        : `Accept this trade? You will give your ${wantedPlayer?.shortName || "card"} and receive ${currentOffer.length} cards. This cannot be undone.`,
      async () => {
        setProcessing(true)
        let res
        if (!isProposer && myCardOfWantedPlayer) {
          res = await authFetch("/api/barter", { method: "POST", body: JSON.stringify({ action: "accept-open-barter", userId, offerId: offer.id, cardId: myCardOfWantedPlayer.id }) })
        } else if (isProposer) {
          res = await authFetch("/api/barter", { method: "POST", body: JSON.stringify({ action: "accept-counter", userId, offerId: offer.id }) })
        }
        if (res) {
          const data = await res.json()
          if (data.success) {
            // DB swap landed. If the on-chain half failed the cards are yours
            // in-game but the NFTs haven't moved — let the user trigger a
            // retry instead of silently leaving on-chain out of sync.
            const onChainOk = data.onChain?.success !== false
            if (onChainOk) {
              setStatus("Trade complete! Cards swapped.")
              setTimeout(() => { onAction(); onClose() }, 1500)
            } else {
              setStatus("Cards swapped in-game. NFT sync is still pending — tap Retry to settle on-chain.")
              setNeedsChainRetry(offer.id)
              onAction()
            }
          } else {
            setStatus(data.error || "Failed")
          }
        }
        setProcessing(false)
      }
    )
  }

  const handleRetryOnChain = async (offerId: string) => {
    setProcessing(true)
    setStatus("Retrying on-chain transfer…")
    const res = await authFetch("/api/barter", {
      method: "POST",
      body: JSON.stringify({ action: "retry-on-chain-barter", userId, offerId }),
    })
    const data = await res.json()
    if (data.success) {
      setStatus("On-chain sync complete!")
      setNeedsChainRetry(null)
      setTimeout(() => { onAction(); onClose() }, 1500)
    } else {
      setStatus(data.onChain?.errors?.[0] || data.error || "Retry failed — try again later.")
    }
    setProcessing(false)
  }

  const handleNegotiate = () => {
    if (!userId || selectedCards.size === 0) return
    confirmAndExecute(
      isProposer ? "Update Offer" : "Send Counter",
      isProposer
        ? `Update your offer to ${selectedCards.size} cards? This replaces your previous offer.`
        : `Send counter-offer requesting ${selectedCards.size} cards from their collection?`,
      async () => {
        setProcessing(true)
        const res = await authFetch("/api/barter", {
          method: "POST",
          body: JSON.stringify({ action: "negotiate", userId, offerId: offer.id, offeredCardIds: [...selectedCards], message: counterMessage || undefined }),
        })
        const data = await res.json()
        if (data.success) {
          setStatus(isProposer ? "Offer updated! Waiting for their response." : "Counter-offer sent!")
          setSelectedCards(new Set())
          setCounterMessage("")
          setShowNegotiate(false)
          await reload()
        } else { setStatus(data.error || "Failed") }
        setProcessing(false)
        setTimeout(() => setStatus(null), 3000)
      }
    )
  }

  const handleCancel = () => {
    confirmAndExecute(
      "Cancel Offer",
      "Cancel this barter offer? This cannot be undone.",
      async () => {
        await authFetch("/api/barter", { method: "POST", body: JSON.stringify({ action: "cancel-open-barter", userId, offerId: offer.id }) })
        onAction(); onClose()
      }
    )
  }

  const toggleCard = (id: string) => {
    const n = new Set(selectedCards)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    setSelectedCards(n)
  }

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

  const hasCounterPending = counterOffer.length > 0
  const isWaitingForResponse = !hasCounterPending && thread.length > 1

  return (
    <BottomSheet
      open
      onClose={onClose}
      ariaLabel={`Barter negotiation${wantedPlayer ? ` for ${wantedPlayer.shortName}` : ""}`}
    >
      <div className="not-italic">
        {/* Header — serif title, mono eyebrow for "Barter Negotiation" */}
        <div className="p-4 sm:p-6 border-b border-card-border">
          <div className="flex items-start gap-3 sm:gap-4 min-w-0">
            {wantedPlayer && (
              <div className="flex-shrink-0">
                <PlayerCardComponent player={wantedPlayer} size="sm" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="eyebrow">Barter negotiation</div>
              <h3 className="font-display text-[20px] sm:text-2xl mt-1 text-text-primary leading-snug break-words">
                {isProposer
                  ? `You want ${wantedPlayer?.shortName}`
                  : `${offer.proposerName} wants your ${wantedPlayer?.shortName}`}
              </h3>
            </div>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-5">
          {/* Status */}
          {status && (
            <div className={cn(
              "rounded-xl p-3 text-center",
              status.includes("complete") || status.includes("sent") || status.includes("updated")
                ? "bg-primary/10 text-primary"
                : needsChainRetry
                  ? "bg-amber-500/10 text-amber-400"
                  : "bg-state-danger/10 text-state-danger",
            )}>
              <p className="text-sm font-medium">{status}</p>
              {needsChainRetry && (
                <button
                  onClick={() => handleRetryOnChain(needsChainRetry)}
                  disabled={processing}
                  className="mt-2 text-xs font-semibold underline underline-offset-2 hover:text-amber-300 disabled:opacity-50"
                >
                  {processing ? "Retrying…" : "Retry on-chain"}
                </button>
              )}
            </div>
          )}

          {/* Negotiation History — scrollable, clickable entries */}
          {thread.length > 0 && (
            <div>
              <h4 className="text-foreground font-bold text-sm mb-2">Negotiation History</h4>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {thread.map((msg) => (
                  <div key={msg.id}>
                    <button
                      onClick={() => setExpandedMsg(expandedMsg === msg.id ? null : msg.id)}
                      className={cn("w-full text-left rounded-lg px-3 py-2 text-xs hover:bg-foreground/5 transition-colors",
                        msg.sender_id === userId ? "bg-primary/5 border-l-2 border-primary" : "bg-background border-l-2 border-muted")}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-foreground">{msg.sender_id === userId ? "You" : msg.senderName}</span>
                        <span className="text-muted text-[9px]">{new Date(msg.created_at).toLocaleString()}</span>
                      </div>
                      <p className="text-muted">
                        {msg.message_type === "initial" && `Offered ${msg.cards.length} cards`}
                        {msg.message_type === "counter" && `${msg.sender_id === userId ? "Updated offer" : "Counter-offered"}: ${msg.cards.length} cards${msg.message ? ` — "${msg.message}"` : ""}`}
                        {msg.message_type === "accept" && "Accepted!"}
                        {msg.message_type === "cancel" && "Cancelled"}
                        {msg.cards.length > 0 && " ▼"}
                      </p>
                    </button>
                    {expandedMsg === msg.id && msg.cards.length > 0 && (
                      <div className="ml-3 mt-1 bg-background/50 rounded-lg p-2">{renderCards(msg.cards)}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Current State */}
          <div className="border-t border-card-border pt-4 space-y-4">
            {isProposer ? (
              <>
                {/* PROPOSER VIEW */}
                <div>
                  <h4 className="text-foreground font-bold text-sm mb-1">Your Current Offer ({currentOffer.length} cards)</h4>
                  {renderCards(currentOffer)}
                </div>

                {hasCounterPending && (
                  <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-4">
                    <h4 className="text-amber-400 font-bold text-sm mb-1">Counter-Offer — they want these instead:</h4>
                    {renderCards(counterOffer)}
                    <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 mt-3">
                      <Button className="w-full sm:flex-1" onClick={handleAccept} disabled={processing}>
                        {processing ? "Processing..." : "Accept counter"}
                      </Button>
                      <Button variant="outline" className="w-full sm:flex-1" onClick={() => setShowNegotiate(true)}>
                        Renegotiate
                      </Button>
                    </div>
                  </div>
                )}

                {isWaitingForResponse && (
                  <div className="bg-blue-500/5 border border-blue-500/20 rounded-xl p-3 text-center">
                    <p className="text-blue-400 text-sm">Waiting for their response...</p>
                  </div>
                )}

                <div className="flex gap-3">
                  {!hasCounterPending && <Button variant="outline" size="sm" onClick={() => setShowNegotiate(true)}>Edit Offer</Button>}
                  <Button variant="outline" size="sm" onClick={handleCancel}>Cancel Offer</Button>
                </div>
              </>
            ) : (
              <>
                {/* CARD OWNER VIEW */}
                <div>
                  <h4 className="text-foreground font-bold text-sm mb-1">Their Offer ({currentOffer.length} cards)</h4>
                  {renderCards(currentOffer)}
                </div>

                {myCardOfWantedPlayer && (
                  <div className="flex flex-col sm:flex-row gap-2 sm:gap-3">
                    <Button className="w-full sm:flex-1" onClick={handleAccept} disabled={processing}>
                      {processing ? "Processing..." : `Accept · trade your ${wantedPlayer?.shortName}`}
                    </Button>
                    <Button variant="outline" className="w-full sm:flex-1" onClick={() => setShowNegotiate(true)}>
                      Negotiate
                    </Button>
                  </div>
                )}

                {!myCardOfWantedPlayer && (
                  <p className="text-muted text-sm text-center py-2">You don&apos;t own {wantedPlayer?.shortName}. You can make your own barter offer for this player from the Barter tab.</p>
                )}

                {counterOffer.length > 0 && (
                  <div className="bg-background rounded-xl p-3">
                    <h4 className="text-muted font-bold text-sm mb-1">Your Counter-Offer:</h4>
                    {renderCards(counterOffer)}
                    <Button size="sm" variant="outline" className="mt-2" onClick={() => setShowNegotiate(true)}>Edit Counter</Button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Negotiate / Counter-offer section */}
          {showNegotiate && (
            <div className="border-t border-card-border pt-4">
              <h4 className="text-foreground font-bold text-sm mb-2">
                {isProposer ? "Update your offer" : `Pick cards you want from ${offer.proposerName}'s collection`}
              </h4>

              <div className="flex flex-wrap gap-2 mb-4 max-h-60 overflow-y-auto">
                {isProposer ? (
                  cards.map((card) => (
                    <div key={card.id} className={cn("cursor-pointer", selectedCards.has(card.id) && "ring-2 ring-primary rounded-xl")}
                      onClick={() => toggleCard(card.id)}>
                      <PlayerCardComponent player={card.player} card={card} size="sm" selected={selectedCards.has(card.id)} />
                    </div>
                  ))
                ) : loading ? (
                  <p className="text-muted text-sm">{loadError ? "Failed to load collection" : "Loading their collection..."}</p>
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
                    className="w-full bg-background border border-card-border rounded-md px-4 py-2 text-foreground text-sm placeholder:text-muted focus:outline-none focus:border-primary mb-3" />
                  <div className="flex gap-3">
                    <Button className="flex-1" onClick={handleNegotiate} disabled={processing}>
                      {processing ? "Sending..." : isProposer ? `Update Offer (${selectedCards.size} cards)` : `Send Counter (${selectedCards.size} cards)`}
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

        <button onClick={onClose} className="w-full py-3 text-muted text-sm hover:text-foreground transition-colors border-t border-card-border">
          Close
        </button>

        {/* Custom confirmation modal */}
        {pendingConfirm && (
          <ConfirmModal
            title={pendingConfirm.title}
            message={pendingConfirm.message}
            confirmText="Yes, proceed"
            onConfirm={async () => { setPendingConfirm(null); await pendingConfirm.action() }}
            onCancel={() => setPendingConfirm(null)}
          />
        )}
      </div>
    </BottomSheet>
  )
}
