"use client"

import { useState, useEffect } from "react"
import { type PlayerCard, RANK_LABELS } from "@/types"
import { PlayerCardComponent } from "./player-card"
import { Button } from "./button"
import { BottomSheet } from "./bottom-sheet"
import { ExpiryPicker } from "./expiry-picker"
import { cn, formatRelativeExpiry } from "@/lib/utils"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { type PlayerBrowseStats, EMPTY_BROWSE_STATS } from "@/lib/player-browse-stats"
import { getRelevantStats, type StatCell } from "@/components/marketplace/relevant-stats"
import {
  listCard, buyCard, makeOffer, updateOffer, cancelOffer, getOffersForCard,
  getMyOfferForCard, acceptOffer, cancelListing, updateListingPrice, refreshUserCards,
  retryOnChainTrade, createOpenOffer,
  DEFAULT_DURATION_DAYS,
  type OfferData,
} from "@/lib/marketplace"

interface CardDetailModalProps {
  card: PlayerCard
  onClose: () => void
  isOwned?: boolean
  listingPrice?: number
  sellerName?: string
  /** Highest active offer on this card (for display under price). Optional. */
  topOffer?: number | null
  /** Force the modal to open on a specific tab — useful when a "Make Offer"
   *  button needs to bypass the Details view and land straight on Offers. */
  initialTab?: "details" | "offers"
  onAction?: () => void
}

export function CardDetailModal({ card, onClose, isOwned = false, listingPrice, sellerName, topOffer, initialTab, onAction }: CardDetailModalProps) {
  const { isAuthenticated, login } = useAuth()
  const { userId } = useAppStore()
  const authFetch = useAuthFetch()
  // Two-tab structure: Details and Offers. The previous "List" tab has
  // been collapsed into the seller's Details view (price input + expiry
  // picker show inline when isOwned).
  const [activeTab, setActiveTab] = useState<"details" | "offers">(initialTab ?? "details")
  // Lowest active listing across the market for this player. Used by
  // the seller view to show the floor and offer a "Set to floor"
  // shortcut when listing or repricing.
  const [floorPrice, setFloorPrice] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch(`/api/floor-stats?playerId=${card.playerId}`)
      .then((r) => r.json())
      .then((d: { floor: number | null }) => {
        if (!cancelled) setFloorPrice(d.floor ?? null)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [card.playerId])
  const [listPrice, setListPrice] = useState(() =>
    card.isListed && card.listPrice != null ? card.listPrice.toString() : ""
  )

  // When the seller's Details view mounts for an already-listed card,
  // pre-fill the price input so editing is one keystroke away.
  useEffect(() => {
    if (isOwned && activeTab === "details" && card.isListed && card.listPrice != null && !listPrice) {
      setListPrice(card.listPrice.toString())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwned, activeTab, card.isListed, card.listPrice])
  const [offerAmount, setOfferAmount] = useState("")
  // Duration (in days) used for both listings and offers. UI picker below.
  // `null` means "keep current expiry" — only shown when updating an existing
  // listing/offer so a price edit doesn't silently reset the expiry clock.
  const [listDurationDays, setListDurationDays] = useState<number | null>(
    card.isListed ? null : DEFAULT_DURATION_DAYS
  )
  const [offerDurationDays, setOfferDurationDays] = useState<number | null>(DEFAULT_DURATION_DAYS)
  const [processing, setProcessing] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [offers, setOffers] = useState<OfferData[]>([])
  const [loadingOffers, setLoadingOffers] = useState(false)
  // The caller's own pending offer on this card (null = none). Used to show
  // Update/Cancel instead of Make Offer when the buyer already bid.
  const [myOffer, setMyOffer] = useState<OfferData | null>(null)
  // Offer view/edit split: when the buyer already has an offer we land on a
  // read-only view (banner + Edit / Cancel buttons). The input + duration
  // picker only mount after they click Edit.
  const [offerEditMode, setOfferEditMode] = useState(false)
  // When a buy / accept / fill commits in DB but the on-chain half fails,
  // we stash the trade id so the UI can offer a one-click retry.
  const [tradeRetryId, setTradeRetryId] = useState<string | null>(null)

  // Per-player browse stats — populates the 6-cell stat grid in the
  // sheet header. Fetched on mount; falls back to EMPTY_BROWSE_STATS
  // (renders all "—") on failure or while loading.
  const [playerStats, setPlayerStats] = useState<PlayerBrowseStats>(EMPTY_BROWSE_STATS)
  useEffect(() => {
    let cancelled = false
    fetch(`/api/player-stats?ids=${card.player.id}&period=all`)
      .then((r) => r.json())
      .then((d: { stats?: Record<string, PlayerBrowseStats> }) => {
        if (cancelled) return
        const s = d?.stats?.[card.player.id]
        if (s) setPlayerStats(s)
      })
      .catch(() => { /* keep EMPTY_BROWSE_STATS */ })
    return () => { cancelled = true }
  }, [card.player.id])

  const player = card.player
  // Sheet header surfaces the same 3 position-relevant stats the
  // browse row surfaces by default — so what the buyer/seller sees
  // when they tap into the detail view matches what they were
  // looking at on the row.
  const sheetStats: StatCell[] = getRelevantStats("rating-high", player.position, player.subPosition, playerStats)

  const loadOffers = async () => {
    if (!userId) return
    setLoadingOffers(true)
    const data = await getOffersForCard(authFetch, card.id, userId)
    setOffers(data)
    setLoadingOffers(false)
  }

  // For non-owners, check whether we already have a pending offer on this
  // card so the button text can reflect Update / Cancel.
  useEffect(() => {
    if (!userId || isOwned) {
      setMyOffer(null)
      return
    }
    let cancelled = false
    getMyOfferForCard(authFetch, card.id, userId).then((o) => {
      if (!cancelled) {
        setMyOffer(o)
        if (o) {
          if (!offerAmount) setOfferAmount(o.amount.toString())
          // Existing offer → default to "keep current" so a price change
          // doesn't silently reset the offer expiry.
          setOfferDurationDays(null)
        }
      }
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.id, userId, isOwned])

  const refreshAndClose = async () => {
    // Refresh user's cards in store after any action
    if (userId) {
      const freshCards = await refreshUserCards(userId)
      if (freshCards.length > 0) {
        useAppStore.setState({ cards: freshCards })
      }
    }
    onAction?.()
    onClose()
  }

  const handleList = async () => {
    if (!listPrice || parseFloat(listPrice) < 0.01) return
    if (!isAuthenticated || !userId) { login(); return }

    setProcessing(true)
    setStatus("Listing your card...")

    const result = await listCard(authFetch, card.id, parseFloat(listPrice), userId, listDurationDays ?? DEFAULT_DURATION_DAYS)
    if (result.success) {
      setStatus(`Listed ${player.shortName} for $${listPrice}!`)
      setTimeout(refreshAndClose, 1500)
    } else {
      setStatus(result.error || "Failed to list. Try again.")
    }
    setProcessing(false)
  }

  const handleCancelListing = async () => {
    if (!userId) return
    setProcessing(true)
    const result = await cancelListing(authFetch, card.id, userId)
    if (result.success) {
      setStatus("Listing cancelled.")
      setTimeout(refreshAndClose, 1000)
    } else {
      setStatus(result.error || "Failed to cancel.")
    }
    setProcessing(false)
  }

  const handleUpdatePrice = async () => {
    if (!userId) return
    if (!listPrice) return
    const next = parseFloat(listPrice)
    if (!isFinite(next) || next < 0.01) {
      setStatus("Enter a valid price.")
      return
    }
    if (card.listPrice && Math.abs(next - card.listPrice) < 0.005) {
      setStatus("Price is the same as the current listing.")
      return
    }
    setProcessing(true)
    setStatus("Updating price...")
    // Omit durationDays when user chose "Keep" so the API leaves expiry alone.
    const result = await updateListingPrice(
      authFetch, card.id, next, userId,
      listDurationDays ?? undefined,
    )
    if (result.success) {
      setStatus(`Price updated to $${next.toFixed(2)}.`)
      setTimeout(refreshAndClose, 1000)
    } else {
      setStatus(result.error || "Failed to update price.")
    }
    setProcessing(false)
  }

  const handleBuy = async () => {
    if (!isAuthenticated || !userId) { login(); return }

    setProcessing(true)
    setStatus("Processing purchase...")

    const result = await buyCard(authFetch, card.id, card.ownerId, listingPrice!, userId)
    if (result.success) {
      // DB-level purchase landed. If the NFT/USDC leg failed, surface a
      // retry instead of the usual "Purchased!" green path.
      if (result.onChain && result.onChain.success === false && result.tradeId) {
        setStatus(`Purchased ${player.shortName} in-game. NFT sync is still pending — tap Retry to settle on-chain.`)
        setTradeRetryId(result.tradeId)
        onAction?.()
      } else {
        setStatus(`Purchased ${player.shortName}!`)
        setTimeout(refreshAndClose, 1500)
      }
    } else {
      setStatus(result.error || "Purchase failed. Try again.")
    }
    setProcessing(false)
  }

  const handleRetryOnChain = async () => {
    if (!tradeRetryId) return
    setProcessing(true)
    setStatus("Retrying on-chain settlement…")
    const r = await retryOnChainTrade(authFetch, tradeRetryId)
    if (r.success) {
      setStatus("On-chain sync complete!")
      setTradeRetryId(null)
      setTimeout(refreshAndClose, 1200)
    } else {
      setStatus(r.onChain?.errors?.[0] || r.error || "Retry failed — try again later.")
    }
    setProcessing(false)
  }

  const handleMakeOffer = async () => {
    if (!isAuthenticated || !userId) { login(); return }
    const amt = parseFloat(offerAmount)
    if (!offerAmount || !isFinite(amt) || amt < 0.01) return

    setProcessing(true)
    // Preview mode — the user opened the modal from a no-listings row.
    // The synthesised cardId (`preview:<playerId>`) doesn't exist in
    // the DB, so a card-specific makeOffer would 404. Route to the
    // open-offer endpoint instead, which targets ANY card of that
    // player. Matches the "Offers apply to any X card" copy.
    const isPreview = card.id.startsWith("preview:")
    if (isPreview) {
      const result = await createOpenOffer(authFetch, card.playerId, amt, 1, userId)
      if (result.success) {
        setStatus(`Open offer of $${amt.toFixed(2)} sent for any ${player.shortName} card.`)
        setOfferAmount("")
      } else {
        setStatus(result.error || "Failed to send open offer.")
      }
      setProcessing(false)
      setTimeout(() => setStatus(null), 3000)
      return
    }
    // If the user already has a pending offer, update it; otherwise create.
    // On update, omit durationDays when "Keep" is selected so expiry is preserved.
    // On create, default to the standard window if somehow null.
    const result = myOffer
      ? await updateOffer(authFetch, card.id, amt, userId, offerDurationDays ?? undefined)
      : await makeOffer(authFetch, card.id, card.playerId, amt, userId, offerDurationDays ?? DEFAULT_DURATION_DAYS)
    if (result.success) {
      setStatus(myOffer ? `Offer updated to $${amt.toFixed(2)}.` : `Offer of $${amt.toFixed(2)} sent!`)
      // Refresh our own offer state so button flips to Update/Cancel
      const refreshed = await getMyOfferForCard(authFetch, card.id, userId)
      setMyOffer(refreshed)
      setOfferEditMode(false)
      loadOffers()
    } else {
      setStatus(result.error || "Failed to send offer.")
    }
    setProcessing(false)
    setTimeout(() => setStatus(null), 3000)
  }

  const handleCancelMyOffer = async () => {
    if (!userId || !myOffer) return
    setProcessing(true)
    const result = await cancelOffer(authFetch, card.id, userId)
    if (result.success) {
      setStatus("Offer cancelled.")
      setMyOffer(null)
      setOfferAmount("")
      loadOffers()
    } else {
      setStatus(result.error || "Failed to cancel.")
    }
    setProcessing(false)
    setTimeout(() => setStatus(null), 3000)
  }

  const handleAcceptOffer = async (offer: OfferData) => {
    if (!userId) return
    setProcessing(true)
    setStatus("Accepting offer...")
    const result = await acceptOffer(authFetch, offer.id, card.id, userId)
    if (result.success) {
      if (result.onChain && result.onChain.success === false && result.tradeId) {
        setStatus(`Sold ${player.shortName} in-game. NFT sync is still pending — tap Retry to settle on-chain.`)
        setTradeRetryId(result.tradeId)
        onAction?.()
      } else {
        setStatus(`Sold ${player.shortName} for $${offer.amount}!`)
        setTimeout(refreshAndClose, 1500)
      }
    } else {
      setStatus(result.error || "Failed to accept offer.")
    }
    setProcessing(false)
  }

  return (
    <BottomSheet
      open
      onClose={onClose}
      ariaLabel={`${card.player.shortName} card details`}
    >
      {/* Name section — centered at the top, above everything. */}
      <div className="px-6 pt-1 pb-4 text-center border-b border-border-subtle">
        <h3 className="text-xl md:text-2xl font-bold text-foreground">{player.name}</h3>
        <p className="text-muted text-xs md:text-sm mt-1">
          {player.subPosition ?? player.position} · {player.nationality} · <span className={cn(
            player.rank === "world-class" ? "text-yellow-400" : player.rank === "elite" ? "text-purple-400" : player.rank === "first-team" ? "text-blue-400" : "text-slate-400"
          )}>{RANK_LABELS[player.rank] || player.rank}</span>
        </p>
      </div>

      {/* Card + position-relevant stats — card on the left, the 3
          browse-row stats stacked vertically on the right. Padding
          matches the tabs/details strip below so the card aligns
          with the start of the details cell. */}
      <div className="px-6 py-4 flex gap-4 md:gap-6 items-start border-b border-border-subtle">
        <div className="shrink-0">
          <PlayerCardComponent player={player} card={card} size="md" />
        </div>
        <div className="flex-1 min-w-0 space-y-3 md:space-y-4">
          {sheetStats.map((cell, i) => (
            <SheetStatRow key={`${cell.label}-${i}`} cell={cell} />
          ))}
        </div>
      </div>

        {/* Status message. Retry banner (amber) when the trade committed in
            DB but the on-chain leg failed — user can re-run settlement. */}
        {status && (
          <div className={cn(
            "mx-6 mb-4 border rounded-xl p-3 text-center",
            tradeRetryId
              ? "bg-amber-500/10 border-amber-500/30 text-amber-400"
              : status.includes("fail") || status.includes("error") || status.includes("can't")
                ? "bg-state-danger/10 border-state-danger/20 text-state-danger"
                : "bg-primary/10 border-primary/20 text-primary",
          )}>
            <p className="text-sm font-medium">{status}</p>
            {tradeRetryId && (
              <button
                onClick={handleRetryOnChain}
                disabled={processing}
                className="mt-2 text-xs font-semibold underline underline-offset-2 hover:text-amber-300 disabled:opacity-50"
              >
                {processing ? "Retrying…" : "Retry on-chain"}
              </button>
            )}
          </div>
        )}

        {/* Two-tab strip: Details + Offers. Sellers list/update/cancel
            from inside Details (no separate List tab). */}
        {userId && (
          <div className="flex gap-1 mx-6 mb-4 bg-background rounded-lg p-1">
            {(["details", "offers"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => { setActiveTab(tab); if (tab === "offers" && isOwned) loadOffers() }}
                className={cn(
                  "flex-1 py-2 rounded-md text-sm font-semibold capitalize transition-all",
                  activeTab === tab ? "bg-primary text-brand-foreground" : "text-muted hover:text-foreground"
                )}
              >
                {tab}
              </button>
            ))}
          </div>
        )}

        <div className="px-6 pb-6">
          {/* Details tab */}
          {activeTab === "details" && (
            isOwned && userId
              ? <SellerDetails
                  card={card}
                  floorPrice={floorPrice}
                  topOffer={topOffer ?? null}
                  listPrice={listPrice}
                  setListPrice={setListPrice}
                  listDurationDays={listDurationDays}
                  setListDurationDays={setListDurationDays}
                  processing={processing}
                  onList={handleList}
                  onUpdate={handleUpdatePrice}
                  onCancel={handleCancelListing}
                />
              : <BuyerDetails
                  listingPrice={listingPrice}
                  topOffer={topOffer ?? null}
                  expiresAt={card.listExpiresAt ?? null}
                  sellerName={sellerName}
                  processing={processing}
                  onBuy={handleBuy}
                  onMakeOffer={() => setActiveTab("offers")}
                  myOfferPending={!!myOffer}
                />
          )}

          {/* Offers tab */}
          {activeTab === "offers" && (
            <div>
              {isOwned && userId ? (
                <div>
                  {offers.length === 0 && !loadingOffers && (
                    <div className="text-center py-6">
                      <p className="text-muted text-sm mb-2">No offers yet</p>
                      <p className="text-muted text-xs">List your card to attract offers</p>
                    </div>
                  )}
                  {loadingOffers && <p className="text-muted text-sm text-center py-6">Loading offers...</p>}
                  {offers.length > 0 && (() => {
                    // Sort DESC by amount (defensive — backend already sorts).
                    // Show top 2 fully visible, scroll for the rest.
                    const sorted = [...offers].sort((a, b) => b.amount - a.amount)
                    const approxRowPx = 56 // h-14-ish row with padding
                    return (
                      <div
                        className="space-y-2 overflow-y-auto pr-1"
                        style={{ maxHeight: sorted.length > 2 ? approxRowPx * 2 + 12 : undefined }}
                      >
                        {sorted.map((offer) => (
                          <div key={offer.id} className="bg-background rounded-xl p-3 flex items-center justify-between">
                            <div>
                              <p className="text-foreground font-bold text-sm">${offer.amount.toFixed(2)}</p>
                              <p className="text-muted text-xs">{offer.buyerName || `Offer #${offer.id.slice(-4)}`}</p>
                            </div>
                            <Button size="sm" onClick={() => handleAcceptOffer(offer)} disabled={processing}>
                              Accept
                            </Button>
                          </div>
                        ))}
                      </div>
                    )
                  })()}
                  {offers.length > 2 && (
                    <p className="text-muted text-[10px] text-center mt-2">Scroll to see all {offers.length} offers</p>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {myOffer && (
                    <div className="bg-primary/10 border border-primary/20 rounded-xl p-3 text-center">
                      <p className="text-primary text-xs uppercase tracking-wide">Your current offer</p>
                      <p className="text-foreground font-black text-2xl">${myOffer.amount.toFixed(2)}</p>
                      {myOffer.expiresAt && (
                        <p className="text-muted text-[10px] mt-1">{formatRelativeExpiry(myOffer.expiresAt)}</p>
                      )}
                    </div>
                  )}
                  <p className="text-muted text-[11px] -mt-1">
                    Offers apply to any <span className="text-foreground">{player.shortName}</span> card — not just this listing.
                  </p>

                  {/* View mode: pending offer exists and user hasn't clicked Edit.
                      Keeps the modal tidy — no input or duration picker until
                      the user explicitly asks to edit. */}
                  {myOffer && !offerEditMode ? (
                    <div className="flex gap-3">
                      <Button className="flex-1" onClick={() => setOfferEditMode(true)} disabled={processing}>
                        Edit Offer
                      </Button>
                      <Button variant="outline" className="flex-1" onClick={handleCancelMyOffer} disabled={processing}>
                        {processing ? "..." : "Cancel Offer"}
                      </Button>
                    </div>
                  ) : (
                    <>
                      {/* Set-to-top-offer shortcut. Hidden when no live top offer
                          or when editing an existing offer (the edit flow already
                          pre-fills the amount with the user's current bid). */}
                      {!myOffer && topOffer != null && topOffer > 0 && (
                        <button
                          type="button"
                          onClick={() => setOfferAmount(topOffer.toFixed(2))}
                          className="w-full text-xs font-semibold text-primary hover:text-brand-emphasis bg-primary/10 hover:bg-primary/20 border border-primary/20 rounded-lg px-3 py-2 transition-colors"
                        >
                          Set to Top Offer (${topOffer.toFixed(2)})
                        </button>
                      )}
                      <div>
                        <label htmlFor="offer-amount-input" className="text-muted text-sm block mb-2">
                          {myOffer ? "New amount (USD)" : "Your offer (USD)"}
                        </label>
                        <div className="relative">
                          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted">$</span>
                          <input
                            id="offer-amount-input"
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={offerAmount}
                            onChange={(e) => setOfferAmount(e.target.value)}
                            placeholder="0.00"
                            className="w-full bg-background border border-card-border rounded-xl pl-8 pr-4 py-3 text-foreground text-lg font-bold focus:outline-none focus:border-primary"
                          />
                        </div>
                      </div>
                      <div>
                        <p className="text-muted text-sm mb-2">
                          {myOffer ? "Extend offer" : "Offer expires in"}
                        </p>
                        <ExpiryPicker
                          value={offerDurationDays}
                          onChange={setOfferDurationDays}
                          allowKeep={!!myOffer}
                        />
                      </div>
                      {myOffer ? (
                        <div className="flex gap-3">
                          <Button className="flex-1" onClick={handleMakeOffer} disabled={processing || !offerAmount}>
                            {processing ? "Updating..." : "Update Offer"}
                          </Button>
                          <Button variant="outline" className="flex-1" onClick={() => setOfferEditMode(false)} disabled={processing}>
                            Back
                          </Button>
                        </div>
                      ) : (
                        <Button className="w-full" onClick={handleMakeOffer} disabled={processing || !offerAmount}>
                          {processing ? "Sending..." : "Make Offer"}
                        </Button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

    </BottomSheet>
  )
}

// Vertical stat row — label-then-value-below stack alongside the
// card image in the sheet header. Same 3 stats the browse row
// surfaces by default for the player's position, so the detail
// view continues the row's data story without re-introducing
// information the user just left.
function SheetStatRow({ cell }: { cell: StatCell }) {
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

// Hairline-divided key/value row used by both Details views. Keeps the
// modal feeling like a tight ledger: label left, value right, one row
// per fact. Value defaults to "—" when null so layout never shifts as
// async data lands.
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

// Buyer's Details view. Four facts (Price / Top Offer / Expiry /
// Owner) and two buttons. No platform-fee row — that's a seller-side
// concern, surfaced on the seller's "You receive" line instead.
function BuyerDetails({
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
          value={listingPrice != null ? `$${listingPrice.toFixed(2)}` : null}
          valueClassName="text-foreground font-black text-lg"
        />
        <DetailRow
          label="Top Offer"
          value={topOffer != null && topOffer > 0 ? `$${topOffer.toFixed(2)}` : null}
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

// Seller's Details view. Replaces the old standalone "List" tab — the
// list/update/cancel flow lives here now. Two states:
//   * Listed   — Floor / Top Offer / Your Price (editable) / Expiry
//                (editable) + Update + Cancel buttons.
//   * Unlisted — Floor / Top Offer + Set-to-floor shortcut, price
//                input, "You receive" line, expiry picker, and List
//                for Sale.
function SellerDetails({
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
  const youReceive = listPrice ? (parseFloat(listPrice) * 0.95) : 0

  return (
    <div className="space-y-4">
      <div className="bg-background rounded-xl px-4 py-1">
        <DetailRow
          label="Floor Price"
          value={floorPrice != null ? `$${floorPrice.toFixed(2)}` : null}
        />
        <DetailRow
          label="Top Offer"
          value={topOffer != null && topOffer > 0 ? `$${topOffer.toFixed(2)}` : null}
          valueClassName="text-primary font-bold"
        />
        {isListed && (
          <DetailRow
            label="Your Price"
            value={card.listPrice != null ? `$${card.listPrice.toFixed(2)}` : null}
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
          You receive: ${youReceive.toFixed(2)} (5% platform fee)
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
