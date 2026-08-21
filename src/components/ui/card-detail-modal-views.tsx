// Tiny presentational pieces consumed by CardDetailModal.
//
//   SheetStatRow — vertical stat (label-then-value) rendered next to the
//                  card image in the sheet header. Same 3 stats the
//                  marketplace browse row surfaces by default for the
//                  player's position so the detail view continues the
//                  row's data story without re-introducing info.
//
//   DetailRow    — hairline-divided key/value row used by both
//                  Buyer/Seller details views. Falls back to "—" when
//                  the value is null so layout never shifts as async
//                  data lands.
//
//   BuyerDetails — buyer-side facts (Price / Top Offer / Expiry /
//                  Owner) + Buy Now and Make Offer buttons.
//
//   SellerDetails — seller-side flow that replaced the old standalone
//                   "List" tab. Two states: Listed (Floor / Top Offer /
//                   Your Price / Expiry + Update/Cancel) vs Unlisted
//                   (Floor + Top Offer + Set-to-floor shortcut, price
//                   input, expiry picker, List for Sale).

import type React from "react"
import { type PlayerCard } from "@/types"
import { Button } from "./button"
import { ExpiryPicker } from "./expiry-picker"
import { type StatCell } from "@/components/marketplace/relevant-stats"
import { cn, formatRelativeExpiry, MARKETPLACE_FEE_RATE, formatUsdg } from "@/lib/utils"

export function SheetStatRow({ cell }: { cell: StatCell }) {
  const value = cell.value ?? 0
  const display = cell.decimals != null
    ? value.toFixed(cell.decimals)
    : value.toLocaleString()
  return (
    <div className="min-w-0">
      <div className="mono uppercase text-[10px] tracking-[0.1em] text-muted">
        {cell.label}
      </div>
      <div className="serif tab text-2xl md:text-3xl text-text-primary leading-none mt-1">
        {display}
        {cell.suffix && <span className="text-[12px] text-muted ml-1">{cell.suffix}</span>}
      </div>
    </div>
  )
}

function DetailRow({ label, value, valueClassName }: { label: string; value: React.ReactNode; valueClassName?: string }) {
  return (
    <div className="flex items-center justify-between py-2.5 border-b border-card-border/40 last:border-b-0">
      <span className="text-muted text-xs uppercase tracking-wider">{label}</span>
      <span className={cn("text-foreground text-sm font-semibold", valueClassName)}>
        {value ?? <span className="text-muted/50">—</span>}
      </span>
    </div>
  )
}

export function BuyerDetails({
  listingPrice, topOffer, expiresAt, sellerName, processing, onBuy, onMakeOffer, myOfferPending,
}: {
  listingPrice: number | undefined
  topOffer: number | null
  expiresAt: string | null
  sellerName: string | undefined
  processing: boolean
  onBuy: () => void
  onMakeOffer: () => void
  myOfferPending: boolean
}) {
  return (
    <div className="space-y-4">
      <div className="bg-background rounded-xl px-4 py-1">
        <DetailRow
          label="Price"
          value={listingPrice != null ? `${formatUsdg(listingPrice)}` : null}
          valueClassName="text-foreground font-black text-lg"
        />
        <DetailRow
          label="Top Offer"
          value={topOffer != null && topOffer > 0 ? `${formatUsdg(topOffer)}` : null}
          valueClassName="text-primary font-bold"
        />
        <DetailRow
          label="Expiry"
          value={expiresAt ? formatRelativeExpiry(expiresAt) || "Active" : null}
        />
        <DetailRow label="Owner" value={sellerName || null} />
      </div>
      {listingPrice != null && (
        <div className="flex gap-3">
          <Button className="flex-1" onClick={onBuy} disabled={processing}>
            {processing ? "Processing..." : "Buy Now"}
          </Button>
          <Button variant="outline" className="flex-1" onClick={onMakeOffer}>
            {myOfferPending ? "Edit Offer" : "Make Offer"}
          </Button>
        </div>
      )}
    </div>
  )
}

export function SellerDetails({
  card, floorPrice, topOffer, listPrice, setListPrice,
  listDurationDays, setListDurationDays,
  processing, onList, onUpdate, onCancel,
}: {
  card: PlayerCard
  floorPrice: number | null
  topOffer: number | null
  listPrice: string
  setListPrice: (s: string) => void
  listDurationDays: number | null
  setListDurationDays: (d: number | null) => void
  processing: boolean
  onList: () => void
  onUpdate: () => void
  onCancel: () => void
}) {
  const isListed = card.isListed
  const youReceive = listPrice ? (parseFloat(listPrice) * (1 - MARKETPLACE_FEE_RATE)) : 0
  const feePct = Math.round(MARKETPLACE_FEE_RATE * 100)

  return (
    <div className="space-y-4">
      <div className="bg-background rounded-xl px-4 py-1">
        <DetailRow
          label="Floor Price"
          value={floorPrice != null ? `${formatUsdg(floorPrice)}` : null}
        />
        <DetailRow
          label="Top Offer"
          value={topOffer != null && topOffer > 0 ? `${formatUsdg(topOffer)}` : null}
          valueClassName="text-primary font-bold"
        />
        {isListed && (
          <DetailRow
            label="Your Price"
            value={card.listPrice != null ? `${formatUsdg(card.listPrice)}` : null}
            valueClassName="text-foreground font-black"
          />
        )}
        {isListed && (
          <DetailRow
            label="Expiry"
            value={card.listExpiresAt ? formatRelativeExpiry(card.listExpiresAt) || "Active" : null}
          />
        )}
      </div>

      {/* Set-to-floor shortcut for unlisted cards. Hidden on listed
          cards (the seller already has a price). */}
      {!isListed && floorPrice != null && (
        <button
          type="button"
          onClick={() => setListPrice(floorPrice.toFixed(2))}
          className="w-full text-xs font-semibold text-primary hover:text-brand-emphasis bg-primary/10 hover:bg-primary/20 border border-primary/20 rounded-lg px-3 py-2 transition-colors"
        >
          Set to Floor (${floorPrice.toFixed(2)})
        </button>
      )}

      <div>
        <label htmlFor="list-price-input" className="text-muted text-sm block mb-2">
          {isListed ? "New price (USD)" : "Set your price (USD)"}
        </label>
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted">$</span>
          <input
            id="list-price-input"
            type="number"
            step="0.01"
            min="0.01"
            value={listPrice}
            onChange={(e) => setListPrice(e.target.value)}
            placeholder="0.00"
            className="w-full bg-background border border-card-border rounded-xl pl-8 pr-4 py-3 text-foreground text-lg font-bold focus:outline-none focus:border-primary"
          />
        </div>
        <p className="text-muted text-xs mt-2">
          You receive: ${youReceive.toFixed(2)} ({feePct}% marketplace fee)
        </p>
      </div>

      <div>
        <p className="text-muted text-sm mb-2">
          {isListed ? "Extend listing" : "Listing expires in"}
        </p>
        <ExpiryPicker
          value={listDurationDays}
          onChange={setListDurationDays}
          allowKeep={isListed}
        />
      </div>

      {isListed ? (
        <div className="flex gap-3">
          <Button className="flex-1" onClick={onUpdate} disabled={processing || !listPrice}>
            {processing ? "Updating..." : "Update Price"}
          </Button>
          <Button variant="outline" className="flex-1" onClick={onCancel} disabled={processing}>
            {processing ? "..." : "Cancel Listing"}
          </Button>
        </div>
      ) : (
        <Button className="w-full" onClick={onList} disabled={processing || !listPrice}>
          {processing ? "Listing..." : "List for Sale"}
        </Button>
      )}
    </div>
  )
}
