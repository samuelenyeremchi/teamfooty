"use client"

import { useState, useEffect } from "react"
import { type PlayerCard, type PlayerRank, RANK_LABELS, RANK_COLORS } from "@/types"
import { PlayerCardComponent } from "./player-card"
import { Button } from "./button"
import { Skeleton } from "./skeleton"
import { cn, formatRelativeExpiry } from "@/lib/utils"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import {
  listCard, buyCard, makeOffer, updateOffer, cancelOffer, getOffersForCard,
  getMyOfferForCard, acceptOffer, cancelListing, updateListingPrice, refreshUserCards,
  retryOnChainTrade,
  OFFER_DURATION_OPTIONS, DEFAULT_DURATION_DAYS,
  type OfferData,
} from "@/lib/marketplace"

/** Compact pill group for picking a duration. Used by both list and offer forms.
 *  When `allowKeep` is true, a "Keep current" pill is prepended — selected by
 *  default when updating an existing listing/offer so the expiry stays put
 *  unless the user explicitly picks a new duration. */
function DurationPicker({
  value,
  onChange,
  allowKeep = false,
}: {
  value: number | null
  onChange: (d: number | null) => void
  allowKeep?: boolean
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {allowKeep && (
        <button
          type="button"
          onClick={() => onChange(null)}
          className={cn(
            "px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors",
            value === null
              ? "bg-primary text-white border-primary"
              : "bg-background text-muted border-card-border hover:text-white"
          )}
        >
          Keep
        </button>
      )}
      {OFFER_DURATION_OPTIONS.map((opt) => (
        <button
          key={opt.days}
          type="button"
          onClick={() => onChange(opt.days)}
          className={cn(
            "px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors",
            value === opt.days
              ? "bg-primary text-white border-primary"
              : "bg-background text-muted border-card-border hover:text-white"
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}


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
  initialTab?: "details" | "list" | "offers"
  onAction?: () => void
}

export function CardDetailModal({ card, onClose, isOwned = false, listingPrice, sellerName, topOffer, initialTab, onAction }: CardDetailModalProps) {
  const { isAuthenticated, login } = useAuth()
  const { userId } = useAppStore()
  const authFetch = useAuthFetch()
  // If the owner is opening a card that's already listed, land them directly on
  // the list tab so editing/cancelling is one click away. An explicit
  // `initialTab` prop wins over this heuristic.
  const [activeTab, setActiveTab] = useState<"details" | "list" | "offers">(
    initialTab ?? (isOwned && card.isListed ? "list" : "details")
  )
  const [priceHistory, setPriceHistory] = useState<{ price: number; date: string }[]>([])
  const [priceStats, setPriceStats] = useState<{ current: number; low: number; high: number; avg: number; trades: number } | null>(null)
  const [priceLoading, setPriceLoading] = useState(true)

  // Load price history on mount
  useEffect(() => {
    setPriceLoading(true)
    fetch(`/api/price-history?playerId=${card.playerId}`)
      .then((r) => r.json())
      .then((d) => { setPriceHistory(d.history || []); setPriceStats(d.stats || null) })
      .catch(() => {})
      .finally(() => setPriceLoading(false))
  }, [card.playerId])
  const [listPrice, setListPrice] = useState(() =>
    card.isListed && card.listPrice != null ? card.listPrice.toString() : ""
  )

  // When the modal is opened for an already-listed card, surface the current
  // price as the starting value so the user can edit it rather than retype.
  useEffect(() => {
    if (activeTab === "list" && card.isListed && card.listPrice != null && !listPrice) {
      setListPrice(card.listPrice.toString())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, card.isListed, card.listPrice])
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

  const player = card.player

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
    <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`${card.player.shortName} card details`} className="bg-card border border-card-border rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        {/* Card visual */}
        <div className="flex justify-center pt-6 pb-4">
          <PlayerCardComponent player={player} card={card} size="lg" />
        </div>

        {/* Player info */}
        <div className="text-center px-6 pb-4">
          <h3 className="text-xl font-bold text-white">{player.name}</h3>
          <p className="text-muted text-sm">
            {player.position} / {player.nationality} / <span className={cn(
              player.rank === "world-class" ? "text-yellow-400" : player.rank === "elite" ? "text-purple-400" : player.rank === "first-team" ? "text-blue-400" : "text-slate-400"
            )}>{RANK_LABELS[player.rank] || player.rank}</span>
          </p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-6 gap-2 px-6 pb-4">
          {[
            { label: "PAC", val: player.stats.pace },
            { label: "SHO", val: player.stats.shooting },
            { label: "PAS", val: player.stats.passing },
            { label: "DRI", val: player.stats.dribbling },
            { label: "DEF", val: player.stats.defending },
            { label: "PHY", val: player.stats.physical },
          ].map((s) => (
            <div key={s.label} className="bg-background rounded-lg p-2 text-center">
              <p className="text-white font-bold text-sm">{s.val}</p>
              <p className="text-muted text-[9px]">{s.label}</p>
            </div>
          ))}
        </div>

        {/* Status message. Retry banner (amber) when the trade committed in
            DB but the on-chain leg failed — user can re-run settlement. */}
        {status && (
          <div className={cn(
            "mx-6 mb-4 border rounded-xl p-3 text-center",
            tradeRetryId
              ? "bg-amber-500/10 border-amber-500/30 text-amber-400"
              : status.includes("fail") || status.includes("error") || status.includes("can't")
                ? "bg-red-500/10 border-red-500/20 text-red-400"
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

        {/* Tabs. Owners get Details / List / Offers; non-owners get Details / Offers
            so they can navigate back from the offers view. */}
        {userId && (
          <div className="flex gap-1 mx-6 mb-4 bg-background rounded-lg p-1">
            {(isOwned
              ? (["details", "list", "offers"] as const)
              : (["details", "offers"] as const)
            ).map((tab) => (
              <button
                key={tab}
                onClick={() => { setActiveTab(tab); if (tab === "offers" && isOwned) loadOffers() }}
                className={cn(
                  "flex-1 py-2 rounded-md text-sm font-semibold capitalize transition-all",
                  activeTab === tab ? "bg-primary text-white" : "text-muted hover:text-white"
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
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-background rounded-xl p-3 text-center">
                  <p className="text-muted text-[10px] uppercase">Rating</p>
                  <p className="text-white font-bold">{player.rating}</p>
                </div>
                <div className="bg-background rounded-xl p-3 text-center">
                  <p className="text-muted text-[10px] uppercase">Rank</p>
                  <p className="text-white font-bold">{RANK_LABELS[player.rank] || player.rank}</p>
                </div>
                <div className="bg-background rounded-xl p-3 text-center">
                  <p className="text-muted text-[10px] uppercase">Status</p>
                  <p className={cn("font-bold", card.isListed ? "text-primary" : "text-muted")}>
                    {card.isListed ? `$${card.listPrice}` : "Not listed"}
                  </p>
                </div>
              </div>

              {/* Evolution History */}
              <div className="bg-background rounded-xl p-4">
                <p className="text-muted text-[10px] uppercase mb-2">Evolution History</p>
                <div className="space-y-1">
                  {card.rankHistory && card.rankHistory.length > 0 ? (
                    card.rankHistory.map((entry, i) => (
                      <div key={i} className="flex items-center justify-between text-xs">
                        <span className="text-muted">{entry.season}</span>
                        <span className={RANK_COLORS[entry.rank]?.text || "text-muted"}>{RANK_LABELS[entry.rank]}</span>
                      </div>
                    ))
                  ) : (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted">World Cup 2026</span>
                      <span className={RANK_COLORS[player.rank]?.text || "text-muted"}>{RANK_LABELS[player.rank]}</span>
                    </div>
                  )}
                </div>
                <p className="text-muted text-[9px] mt-2">Card opened: {card.acquiredAt ? new Date(card.acquiredAt).toLocaleDateString() : "Unknown"}</p>
              </div>

              {/* Price History */}
              {priceLoading && (
                <div className="bg-background rounded-xl p-4">
                  <Skeleton className="h-3 w-32 mb-3" />
                  <div className="grid grid-cols-4 gap-2">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="text-center space-y-1">
                        <Skeleton className="h-4 w-12 mx-auto" />
                        <Skeleton className="h-2 w-8 mx-auto" />
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {!priceLoading && priceStats && (
                <div className="bg-background rounded-xl p-4">
                  <p className="text-muted text-[10px] uppercase mb-2">Price History ({priceStats.trades} trades)</p>
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div><p className="text-white font-bold text-sm">${priceStats.current.toFixed(2)}</p><p className="text-muted text-[9px]">Last</p></div>
                    <div><p className="text-green-400 font-bold text-sm">${priceStats.high.toFixed(2)}</p><p className="text-muted text-[9px]">High</p></div>
                    <div><p className="text-red-400 font-bold text-sm">${priceStats.low.toFixed(2)}</p><p className="text-muted text-[9px]">Low</p></div>
                    <div><p className="text-muted font-bold text-sm">${priceStats.avg.toFixed(2)}</p><p className="text-muted text-[9px]">Avg</p></div>
                  </div>
                  {/* Mini sparkline */}
                  {priceHistory.length >= 2 && (
                    <div className="mt-3 h-8 flex items-end gap-px">
                      {priceHistory.slice(-20).map((p, i) => {
                        const min = Math.min(...priceHistory.map((h) => h.price))
                        const max = Math.max(...priceHistory.map((h) => h.price))
                        const range = max - min || 1
                        const height = ((p.price - min) / range) * 100
                        return <div key={i} className="flex-1 bg-primary/40 rounded-t-sm" style={{ height: `${Math.max(10, height)}%` }} />
                      })}
                    </div>
                  )}
                </div>
              )}

              {!isOwned && listingPrice && (
                <div>
                  <div className="bg-background rounded-xl p-4 mb-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-muted text-sm">Price</span>
                      <span className="text-white font-black text-2xl">${listingPrice.toFixed(2)}</span>
                    </div>
                    {/* Best offer visible to everyone — "bar to beat" signal */}
                    {topOffer != null && topOffer > 0 && (
                      <div className="flex items-center justify-between text-xs text-primary mb-1">
                        <span>Top offer</span>
                        <span className="font-semibold">${topOffer.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-xs text-muted">
                      <span>Platform fee (5%)</span>
                      <span>${(listingPrice * 0.05).toFixed(2)}</span>
                    </div>
                    {card.listExpiresAt && formatRelativeExpiry(card.listExpiresAt) && (
                      <p className="text-muted text-[10px] mt-1">Listing {formatRelativeExpiry(card.listExpiresAt)}</p>
                    )}
                    {sellerName && <p className="text-muted text-xs mt-2">Sold by {sellerName}</p>}
                  </div>
                  <div className="flex gap-3">
                    <Button className="flex-1" onClick={handleBuy} disabled={processing}>
                      {processing ? "Processing..." : "Buy Now"}
                    </Button>
                    <Button variant="outline" className="flex-1" onClick={() => setActiveTab("offers" as never)}>
                      {myOffer ? "Edit Offer" : "Make Offer"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* List tab */}
          {activeTab === "list" && isOwned && userId && (
            <div className="space-y-4">
              {card.isListed && (
                <div className="bg-primary/10 border border-primary/20 rounded-xl p-3 text-center">
                  <p className="text-primary text-xs uppercase tracking-wide">Currently listed</p>
                  <p className="text-white font-black text-2xl">${card.listPrice?.toFixed(2)}</p>
                  {card.listExpiresAt && (
                    <p className="text-muted text-[10px] mt-1">{formatRelativeExpiry(card.listExpiresAt)}</p>
                  )}
                </div>
              )}
              <div>
                <label htmlFor="list-price-input" className="text-muted text-sm block mb-2">
                  {card.isListed ? "New price (USD)" : "Set your price (USD)"}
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
                    className="w-full bg-background border border-card-border rounded-xl pl-8 pr-4 py-3 text-white text-lg font-bold focus:outline-none focus:border-primary"
                  />
                </div>
                <p className="text-muted text-xs mt-2">
                  You receive: ${listPrice ? (parseFloat(listPrice) * 0.95).toFixed(2) : "0.00"} (5% platform fee)
                </p>
              </div>
              <div>
                <p className="text-muted text-sm mb-2">
                  {card.isListed ? "Extend listing" : "Listing expires in"}
                </p>
                <DurationPicker
                  value={listDurationDays}
                  onChange={setListDurationDays}
                  allowKeep={card.isListed}
                />
              </div>
              {card.isListed ? (
                <div className="flex gap-3">
                  <Button className="flex-1" onClick={handleUpdatePrice} disabled={processing || !listPrice}>
                    {processing ? "Updating..." : "Update Price"}
                  </Button>
                  <Button variant="outline" className="flex-1" onClick={handleCancelListing} disabled={processing}>
                    {processing ? "..." : "Cancel Listing"}
                  </Button>
                </div>
              ) : (
                <Button className="w-full" onClick={handleList} disabled={processing || !listPrice}>
                  {processing ? "Listing..." : "List for Sale"}
                </Button>
              )}
            </div>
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
                              <p className="text-white font-bold text-sm">${offer.amount.toFixed(2)}</p>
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
                      <p className="text-white font-black text-2xl">${myOffer.amount.toFixed(2)}</p>
                      {myOffer.expiresAt && (
                        <p className="text-muted text-[10px] mt-1">{formatRelativeExpiry(myOffer.expiresAt)}</p>
                      )}
                    </div>
                  )}
                  <p className="text-muted text-[11px] italic -mt-1">
                    Offers apply to any <span className="text-white">{player.shortName}</span> card — not just this listing.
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
                            className="w-full bg-background border border-card-border rounded-xl pl-8 pr-4 py-3 text-white text-lg font-bold focus:outline-none focus:border-primary"
                          />
                        </div>
                      </div>
                      <div>
                        <p className="text-muted text-sm mb-2">
                          {myOffer ? "Extend offer" : "Offer expires in"}
                        </p>
                        <DurationPicker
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

        <button onClick={onClose} className="w-full py-3 text-muted text-sm hover:text-white transition-colors border-t border-card-border">
          Close
        </button>
      </div>
    </div>
  )
}
