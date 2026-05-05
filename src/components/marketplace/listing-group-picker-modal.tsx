"use client"

// Listing group picker — modal that opens when a Browse tile has
// multiple listings for the same player. Other sellers' listings are
// the primary buy list; if the viewer is also selling copies of this
// player we split those off into their own section with update /
// cancel entry points. The footer CTA flips between "Make Offer" and
// "Edit Offer ($X)" based on whether the viewer already has an open
// offer on this player.

import { cn } from "@/lib/utils"
import type { PlayerCard } from "@/types"
import type { ListingData, OfferData } from "@/lib/marketplace"

export type PickerSort = "price-asc" | "price-desc" | "mint-asc" | "mint-desc"

interface ListingGroupPickerModalProps {
  listings: ListingData[]
  userId: string | null
  cards: PlayerCard[]
  pickerSort: PickerSort
  onPickerSortChange: (s: PickerSort) => void
  myOffer: OfferData | null
  onClose: () => void
  onSelectListing: (l: ListingData) => void
  onMakeOffer: (floor: ListingData) => void
}

export function ListingGroupPickerModal({
  listings, userId, cards, pickerSort, onPickerSortChange, myOffer,
  onClose, onSelectListing, onMakeOffer,
}: ListingGroupPickerModalProps) {
  if (listings.length === 0) return null
  const mine = listings.filter((l) => l.sellerId === userId)
  const others = listings.filter((l) => l.sellerId !== userId)
  const sortFn = (a: ListingData, b: ListingData) => {
    switch (pickerSort) {
      case "price-asc": return a.price - b.price
      case "price-desc": return b.price - a.price
      case "mint-asc": return a.mintNumber - b.mintNumber
      case "mint-desc": return b.mintNumber - a.mintNumber
    }
  }
  const sortedOthers = [...others].sort(sortFn)
  const sortedMine = [...mine].sort(sortFn)
  const floor = [...others].sort((a, b) => a.price - b.price)[0] ?? listings[0]
  const playerName = listings[0].card.player.shortName
  // Row height is ~h-14 (56px) with an 8px space-y gap — show 4 rows.
  const visibleRowPx = 56
  const gapPx = 8
  const maxHeight = sortedOthers.length > 4 ? visibleRowPx * 4 + gapPx * 3 : undefined
  // A viewer who owns a copy of this player should see the CTA swap
  // to whatever action matches their offer state; otherwise show
  // Make Offer (but suppress the CTA entirely if they're only a
  // seller and have no offer — there's nothing to do on the player-
  // level side).
  const iOwnACopy = cards.some((c) => c.playerId === listings[0].playerId)
  const canMakeOffer = !iOwnACopy || !!myOffer

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="bg-card border border-card-border rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5">
          <div className="flex items-start justify-between mb-1 gap-3">
            <h3 className="text-foreground font-bold text-lg">{playerName}</h3>
            <select
              aria-label="Sort listings"
              value={pickerSort}
              onChange={(e) => onPickerSortChange(e.target.value as PickerSort)}
              className="bg-background border border-card-border rounded-lg text-[11px] text-muted px-2 py-1 focus:outline-none focus:border-primary"
            >
              <option value="price-asc">Price ↑</option>
              <option value="price-desc">Price ↓</option>
              <option value="mint-asc">Mint # ↑</option>
              <option value="mint-desc">Mint # ↓</option>
            </select>
          </div>
          <p className="text-muted text-xs mb-4">
            {listings.length} listing{listings.length === 1 ? "" : "s"}
            {sortedOthers.length > 0 && !iOwnACopy && " — pick one to buy, or make an offer on any copy"}
            {sortedOthers.length > 0 && iOwnACopy && " — pick one to buy"}
            {sortedOthers.length === 0 && mine.length > 0 && " — only your listings for this player"}
          </p>

          {sortedOthers.length > 0 && (
            <div className="space-y-2 overflow-y-auto pr-1" style={{ maxHeight }}>
              {sortedOthers.map((l) => (
                <button
                  key={l.cardId}
                  onClick={() => onSelectListing(l)}
                  className="w-full bg-background rounded-xl px-4 py-3 flex items-center justify-between hover:bg-foreground/5 transition-colors text-left"
                >
                  <div>
                    <p className="text-foreground text-sm font-bold">${l.price.toFixed(2)}</p>
                    <p className="text-muted text-xs">Mint #{l.mintNumber} · {l.sellerName}</p>
                  </div>
                  <div className="text-primary text-xs font-semibold">Buy →</div>
                </button>
              ))}
            </div>
          )}
          {sortedOthers.length > 4 && (
            <p className="text-muted text-[11px] text-center mt-2">Scroll to see all {sortedOthers.length} other listings</p>
          )}

          {/* The viewer's own listings, visually split off so they
              don't act like buyable rows. Clicking routes into the
              owner modal on the List tab for quick update/cancel. */}
          {sortedMine.length > 0 && (
            <div className={cn(sortedOthers.length > 0 && "mt-4 pt-4 border-t border-card-border/60")}>
              <p className="text-muted text-[11px] uppercase tracking-wide mb-2">Your listing{sortedMine.length === 1 ? "" : "s"}</p>
              <div className="space-y-2">
                {sortedMine.map((l) => (
                  <button
                    key={l.cardId}
                    onClick={() => onSelectListing(l)}
                    className="w-full bg-primary/5 border border-primary/20 rounded-xl px-4 py-3 flex items-center justify-between hover:bg-primary/10 transition-colors text-left"
                  >
                    <div>
                      <p className="text-foreground text-sm font-bold">${l.price.toFixed(2)}</p>
                      <p className="text-muted text-xs">Mint #{l.mintNumber} · You</p>
                    </div>
                    <div className="text-primary text-xs font-semibold">Update / Cancel →</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Player-level offer CTA — hidden when user owns a copy and
              hasn't made an offer (they can't buy their own stock and
              there's nothing to edit). */}
          {canMakeOffer && (
            <button
              onClick={() => onMakeOffer(floor)}
              className="w-full mt-4 bg-primary/10 border border-primary/20 rounded-xl py-2.5 text-primary text-sm font-semibold hover:bg-primary/20 transition-colors"
            >
              {myOffer
                ? `Edit Offer ($${myOffer.amount.toFixed(2)})`
                : `Make Offer on Any ${playerName}`}
            </button>
          )}
        </div>
        <button
          onClick={onClose}
          className="w-full py-3 text-muted text-sm hover:text-foreground transition-colors border-t border-card-border"
        >
          Close
        </button>
      </div>
    </div>
  )
}
