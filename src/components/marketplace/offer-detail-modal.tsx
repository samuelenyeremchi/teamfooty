"use client"

// Offer detail modal — opens when a user clicks an aggregated open-
// offer entry in the offers tab. Shows the full ladder of offers for
// the wanted player, lets the seller (if they hold the card) accept
// any row, and lets viewers create / edit their own offer inline
// without leaving the modal.
//
// Split into two pieces:
//   <OfferDetailModal>     — modal chrome + Player card header
//   <OfferRowsCarousel>    — paged list (5 per page) with inline
//                            edit / create forms

import { useEffect, useState } from "react"
import { useAuthFetch } from "@/lib/auth-fetch"
import { getPlayerById } from "@/data/players"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import {
  cancelOpenOffer,
  createOpenOffer,
  fillOpenOffer,
  type OpenOffer,
} from "@/lib/marketplace"
import type { PlayerCard } from "@/types"

interface OfferDetailModalProps {
  playerId: string
  onClose: () => void
  userId: string | null
  cards: PlayerCard[]
  openOffers: OpenOffer[]
  onRefresh: () => void
  setConfirmAction: (a: { title: string; message: string; action: () => void } | null) => void
}

export function OfferDetailModal({
  playerId, onClose, userId, cards, openOffers, onRefresh, setConfirmAction,
}: OfferDetailModalProps) {
  const detailPlayer = getPlayerById(playerId)
  const authFetch = useAuthFetch()
  const playerOffers = openOffers
    .filter((oo) => oo.player_id === playerId)
    .sort((a, b) => Number(b.price_per_card) - Number(a.price_per_card))
  const iOwnThisCard = cards.some((c) => c.playerId === playerId)
  const myOffer = playerOffers.find((oo) => oo.buyer_id === userId)

  // Escape closes the modal — matches the keyboard idiom every other
  // dialog in this app uses.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={detailPlayer ? `Open offers for ${detailPlayer.name}` : "Open offers"}
    >
      <div className="bg-card border border-card-border rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="pt-6 text-center">
          <h3 className="text-lg font-bold text-foreground mb-3">{detailPlayer?.name}</h3>
          <div className="flex justify-center">
            {detailPlayer && <PlayerCardComponent player={detailPlayer} size="md" />}
          </div>
        </div>
        <div className="flex items-center justify-between px-12 py-2">
          <span className="text-2xl text-primary">&#8595;</span>
          <span className="text-muted text-xs font-bold uppercase tracking-wider">offers</span>
          <span className="text-2xl text-primary">&#8593;</span>
        </div>
        <OfferRowsCarousel
          offers={playerOffers}
          iOwnThisCard={iOwnThisCard}
          userId={userId}
          myOffer={myOffer}
          playerId={playerId}
          onAccept={(oo) => {
            setConfirmAction({
              title: "Sell Card",
              message: `Sell your ${detailPlayer?.shortName} for $${Number(oo.price_per_card).toFixed(2)}?`,
              action: async () => {
                const myCard = cards.find((c) => c.playerId === playerId)
                if (!myCard || !userId) return
                const result = await fillOpenOffer(authFetch, oo.id, myCard.id, userId)
                if (result.success) { onRefresh(); onClose() }
              }
            })
          }}
          onRefresh={onRefresh}
        />
        <button onClick={onClose} className="w-full py-3 text-muted text-sm hover:text-foreground transition-colors border-t border-card-border">Close</button>
      </div>
    </div>
  )
}

// Offer rows carousel — shows monetary offers in pages of 5 with
// inline edit / create. Driven entirely by props plus its own
// pagination + edit-mode state.
function OfferRowsCarousel({
  offers, iOwnThisCard, userId, myOffer, onAccept, playerId, onRefresh,
}: {
  offers: OpenOffer[]
  iOwnThisCard: boolean
  userId: string | null
  myOffer: OpenOffer | undefined
  onAccept: (oo: OpenOffer) => void
  playerId: string
  onRefresh: () => void
}) {
  const [page, setPage] = useState(0)
  const [editingOffer, setEditingOffer] = useState<OpenOffer | null>(null)
  const [showMakeOffer, setShowMakeOffer] = useState(false)
  const [editPrice, setEditPrice] = useState("")
  const [editQty, setEditQty] = useState("1")
  const [saving, setSaving] = useState(false)
  const authFetch = useAuthFetch()
  const pageSize = 5
  const totalPages = Math.ceil(offers.length / pageSize) || 1
  const pageOffers = offers.slice(page * pageSize, (page + 1) * pageSize)

  const startEdit = (oo: OpenOffer) => {
    setEditingOffer(oo)
    setEditPrice(String(Number(oo.price_per_card)))
    setEditQty(String(oo.remaining || oo.quantity))
    setShowMakeOffer(false)
  }

  const startMakeOffer = () => {
    setShowMakeOffer(true)
    setEditingOffer(null)
    setEditPrice("")
    setEditQty("1")
  }

  return (
    <div className="px-6 pb-4">
      {/* Page navigation */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between mb-3">
          <button onClick={() => setPage(Math.max(0, page - 1))} disabled={page === 0}
            className={cn("text-2xl px-2", page === 0 ? "text-muted/30" : "text-foreground hover:text-primary")}>&#8249;</button>
          <div className="flex gap-1.5">
            {Array.from({ length: totalPages }, (_, i) => (
              <button key={i} onClick={() => setPage(i)}
                className={cn("w-2 h-2 rounded-full transition-all", i === page ? "bg-primary w-4" : "bg-muted/30")} />
            ))}
          </div>
          <button onClick={() => setPage(Math.min(totalPages - 1, page + 1))} disabled={page === totalPages - 1}
            className={cn("text-2xl px-2", page === totalPages - 1 ? "text-muted/30" : "text-foreground hover:text-primary")}>&#8250;</button>
        </div>
      )}

      {/* Offer rows */}
      <div className="bg-background rounded-xl overflow-hidden">
        {pageOffers.map((oo: OpenOffer) => {
          const isMyOffer = oo.buyer_id === userId
          return (
            <div key={oo.id} className={cn("flex items-center justify-between px-4 py-2.5 border-b border-card-border/50 last:border-0", isMyOffer && "bg-primary/5")}>
              <div className="flex-1">
                <span className="text-foreground text-sm font-medium">{isMyOffer ? "You" : oo.buyerName}</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-primary font-bold text-sm">${Number(oo.price_per_card).toFixed(2)}</span>
                <span className="text-muted text-xs">x{oo.remaining || oo.quantity}</span>
                {iOwnThisCard && !isMyOffer && (
                  <Button size="sm" onClick={() => onAccept(oo)}>Accept</Button>
                )}
                {isMyOffer && (
                  <Button size="sm" variant="outline" onClick={() => startEdit(oo)}>Edit</Button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* Inline edit form */}
      {editingOffer && (
        <div className="mt-3 bg-background rounded-xl p-4 border border-primary/20">
          <p className="text-foreground text-sm font-bold mb-2">Edit Your Offer</p>
          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <label htmlFor="edit-offer-price" className="text-muted text-[11px]">Price ($)</label>
              <input id="edit-offer-price" type="number" step="0.01" min="0.01" value={editPrice} onChange={(e) => setEditPrice(e.target.value)}
                className="w-full bg-card border border-card-border rounded-md px-3 py-1.5 text-foreground text-sm focus:outline-none focus:border-primary" />
            </div>
            <div className="w-16">
              <label htmlFor="edit-offer-qty" className="text-muted text-[11px]">Qty</label>
              <input id="edit-offer-qty" type="number" min="1" value={editQty} onChange={(e) => setEditQty(e.target.value)}
                className="w-full bg-card border border-card-border rounded-md px-3 py-1.5 text-foreground text-sm focus:outline-none focus:border-primary" />
            </div>
            <Button size="sm" disabled={saving || !editPrice} onClick={async () => {
              if (!userId) return
              setSaving(true)
              await cancelOpenOffer(authFetch, editingOffer.id, userId)
              await createOpenOffer(authFetch, editingOffer.player_id, parseFloat(editPrice), parseInt(editQty) || 1, userId)
              setEditingOffer(null)
              setSaving(false)
              onRefresh()
            }}>{saving ? "Saving..." : "Save"}</Button>
            <Button size="sm" variant="outline" onClick={() => setEditingOffer(null)}>Cancel</Button>
          </div>
        </div>
      )}

      {/* Inline make offer form */}
      {showMakeOffer && (
        <div className="mt-3 bg-background rounded-xl p-4 border border-primary/20">
          <p className="text-foreground text-sm font-bold mb-2">Make an Offer</p>
          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <label htmlFor="make-offer-price" className="text-muted text-[11px]">Price per card ($)</label>
              <input id="make-offer-price" type="number" step="0.01" min="0.01" value={editPrice} onChange={(e) => setEditPrice(e.target.value)} placeholder="5.00"
                className="w-full bg-card border border-card-border rounded-md px-3 py-1.5 text-foreground text-sm focus:outline-none focus:border-primary" />
            </div>
            <div className="w-16">
              <label htmlFor="make-offer-qty" className="text-muted text-[11px]">Qty</label>
              <input id="make-offer-qty" type="number" min="1" value={editQty} onChange={(e) => setEditQty(e.target.value)}
                className="w-full bg-card border border-card-border rounded-md px-3 py-1.5 text-foreground text-sm focus:outline-none focus:border-primary" />
            </div>
            <Button size="sm" disabled={saving || !editPrice} onClick={async () => {
              if (!userId) return
              setSaving(true)
              await createOpenOffer(authFetch, playerId, parseFloat(editPrice), parseInt(editQty) || 1, userId)
              setShowMakeOffer(false)
              setSaving(false)
              onRefresh()
            }}>{saving ? "Submitting..." : "Submit"}</Button>
            <Button size="sm" variant="outline" onClick={() => setShowMakeOffer(false)}>Cancel</Button>
          </div>
        </div>
      )}

      {/* Bottom action */}
      {!editingOffer && !showMakeOffer && (
        <div className="mt-4">
          {myOffer && !pageOffers.some((oo: OpenOffer) => oo.id === myOffer.id) ? (
            <Button variant="outline" className="w-full" onClick={() => startEdit(myOffer)}>
              Edit Your Offer (${Number(myOffer.price_per_card).toFixed(2)})
            </Button>
          ) : !myOffer && !iOwnThisCard ? (
            <Button variant="outline" className="w-full" onClick={startMakeOffer}>Make Offer</Button>
          ) : null}
        </div>
      )}

      {offers.length > pageSize && (
        <p className="text-center text-muted text-[11px] mt-2">Page {page + 1} of {totalPages} ({offers.length} total offers)</p>
      )}
    </div>
  )
}
