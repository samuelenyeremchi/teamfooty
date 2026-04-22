"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { motion, AnimatePresence, type PanInfo } from "framer-motion"
import { type PlayerCard, RANK_LABELS, RANK_COLORS, getStatDisplay } from "@/types"
import { PlayerCardComponent } from "./player-card"
import { Button } from "./button"
import { DurationPicker } from "./duration-picker"
import { cn, formatRelativeExpiry, MARKETPLACE_FEE_RATE } from "@/lib/utils"
import { getPlayerBio, pickFunFact } from "@/data/player-bios"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { getPlayerById } from "@/data/players"
import {
  listCard, cancelListing, updateListingPrice, buyCard,
  createOpenOffer, cancelOpenOffer, fillOpenOffer,
  fetchListings, getOpenOffers, refreshUserCards,
  DEFAULT_DURATION_DAYS,
  type OpenOffer, type ListingData,
} from "@/lib/marketplace"

/**
 * Swipable 3-slide composite modal for card interactions outside the
 * marketplace (Profile collection, Dashboard, Home/Trending, notifications).
 *
 * Slides:
 *   0 Details — stats, evolution, price/floor, list/cancel (owner) or buy/offer (non-owner)
 *   1 Offers  — player-scoped open offers sorted desc; accept (owner) or make/edit (non-owner)
 *   2 Barter  — nested swipe through active barter proposals
 *
 * Marketplace keeps its focused tab-specific modals — this component is the
 * "do-everything-inline" entry point for any card click elsewhere in the app.
 */
const SLIDES = ["details", "offers", "barter"] as const
type SlideKey = (typeof SLIDES)[number]

interface CompositeCardModalProps {
  card: PlayerCard
  onClose: () => void
  onAction?: () => void
  initialSlide?: SlideKey
}

type BarterOffer = {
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

export function CompositeCardModal({ card, onClose, onAction, initialSlide = "details" }: CompositeCardModalProps) {
  const { userId, cards } = useAppStore()
  const authFetch = useAuthFetch()
  const { isAuthenticated, login } = useAuth()
  const isOwned = !!userId && card.ownerId === userId
  const player = card.player

  // --- slide navigation ---
  const [[slideIdx, direction], setSlide] = useState<[number, number]>([
    Math.max(0, SLIDES.indexOf(initialSlide)),
    0,
  ])
  const paginate = useCallback((delta: 1 | -1) => {
    setSlide(([i]) => {
      const next = Math.max(0, Math.min(SLIDES.length - 1, i + delta))
      return [next, next > i ? 1 : -1]
    })
  }, [])
  const goto = useCallback((i: number) => {
    setSlide(([prev]) => [i, i > prev ? 1 : -1])
  }, [])

  // Keyboard: Escape to close, arrows to navigate slides.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
      else if (e.key === "ArrowLeft") paginate(-1)
      else if (e.key === "ArrowRight") paginate(1)
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [onClose, paginate])

  // --- shared data fetch ---
  const [floorPrice, setFloorPrice] = useState<number | null>(null)
  const [playerListings, setPlayerListings] = useState<ListingData[]>([])
  const [openOffers, setOpenOffers] = useState<OpenOffer[]>([])
  const [barterOffers, setBarterOffers] = useState<BarterOffer[]>([])
  const [loadingData, setLoadingData] = useState(true)

  const refreshData = useCallback(async () => {
    const [listingsRes, offers, bartersRes] = await Promise.all([
      fetchListings(),
      getOpenOffers(authFetch, card.playerId, userId || undefined),
      fetch("/api/barter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "get-open-barters", playerId: card.playerId }),
      }).then((r) => r.json()).catch(() => ({ offers: [] })),
    ])
    const forPlayer = listingsRes.listings.filter((l) => l.playerId === card.playerId)
    setPlayerListings(forPlayer)
    setFloorPrice(forPlayer.length ? Math.min(...forPlayer.map((l) => l.price)) : null)
    setOpenOffers(offers)
    setBarterOffers(bartersRes.offers || [])
    setLoadingData(false)
  }, [authFetch, card.playerId, userId])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!cancelled) await refreshData()
    })()
    return () => { cancelled = true }
  }, [refreshData])

  const myOffer = openOffers.find((o) => o.buyer_id === userId)
  const topOffer = openOffers[0] ? Number(openOffers[0].price_per_card) : null
  // Listing belonging to this specific card (if owner has it listed)
  const myListing = playerListings.find((l) => l.cardId === card.id)

  // --- status banner ---
  const [status, setStatus] = useState<string | null>(null)
  const [processing, setProcessing] = useState(false)
  const showStatus = (msg: string, ttl = 2500) => {
    setStatus(msg)
    if (ttl > 0) setTimeout(() => setStatus(null), ttl)
  }

  const afterAction = useCallback(async () => {
    if (userId) {
      const fresh = await refreshUserCards(userId)
      if (fresh.length) useAppStore.setState({ cards: fresh })
    }
    await refreshData()
    onAction?.()
  }, [userId, onAction, refreshData])

  // --- shared detail/list state ---
  const [listPrice, setListPrice] = useState(() => (card.isListed && card.listPrice != null ? String(card.listPrice) : ""))
  const [listDuration, setListDuration] = useState<number | null>(card.isListed ? null : DEFAULT_DURATION_DAYS)
  const [offerAmount, setOfferAmount] = useState("")
  const [offerDuration, setOfferDuration] = useState<number | null>(DEFAULT_DURATION_DAYS)
  const [offerEditMode, setOfferEditMode] = useState(false)

  // Seed the edit form once when my offer first loads. useState as a
  // transition tracker + setState-during-render is the React-docs-
  // blessed "state derived from props you can also override" pattern
  // (https://react.dev/reference/react/useState#storing-information-from-previous-renders).
  // Bounded by the id-equality check so it can't loop.
  const [seededForOfferId, setSeededForOfferId] = useState<string | null>(null)
  if (myOffer && seededForOfferId !== myOffer.id) {
    setSeededForOfferId(myOffer.id)
    setOfferAmount(String(Number(myOffer.price_per_card)))
    setOfferDuration(null)
  }

  // ---------------- Handlers: listing (owner) ----------------

  const handleList = async () => {
    if (!userId || !isAuthenticated) { login(); return }
    const price = parseFloat(listPrice)
    if (!isFinite(price) || price < 0.01) { showStatus("Enter a valid price"); return }
    setProcessing(true)
    const r = await listCard(authFetch, card.id, price, userId, listDuration ?? DEFAULT_DURATION_DAYS)
    setProcessing(false)
    if (r.success) { showStatus(`Listed ${player.shortName} for $${price.toFixed(2)}!`); afterAction() }
    else showStatus(r.error || "Failed to list")
  }

  const handleUpdatePrice = async () => {
    if (!userId) return
    const price = parseFloat(listPrice)
    if (!isFinite(price) || price < 0.01) { showStatus("Enter a valid price"); return }
    setProcessing(true)
    const r = await updateListingPrice(authFetch, card.id, price, userId, listDuration ?? undefined)
    setProcessing(false)
    if (r.success) { showStatus(`Price updated to $${price.toFixed(2)}`); afterAction() }
    else showStatus(r.error || "Failed to update")
  }

  const handleCancelListing = async () => {
    if (!userId) return
    setProcessing(true)
    const r = await cancelListing(authFetch, card.id, userId)
    setProcessing(false)
    if (r.success) { showStatus("Listing cancelled"); afterAction() }
    else showStatus(r.error || "Failed to cancel")
  }

  // ---------------- Handlers: buying (non-owner) ----------------

  // Pick the cheapest listing by *another* seller as the buyable target.
  const floorListing = playerListings.find((l) => l.price === floorPrice && l.sellerId !== userId)

  const handleBuyFloor = async () => {
    if (!isAuthenticated || !userId) { login(); return }
    if (!floorListing) { showStatus("No listings available"); return }
    setProcessing(true)
    const r = await buyCard(authFetch, floorListing.cardId, floorListing.sellerId, floorListing.price, userId)
    setProcessing(false)
    if (r.success) {
      const onChainOk = r.onChain?.success !== false
      showStatus(onChainOk ? `Purchased ${player.shortName}!` : "Purchased — NFT sync pending", 3000)
      afterAction()
    } else showStatus(r.error || "Purchase failed")
  }

  // ---------------- Handlers: offers ----------------

  const handleMakeOrUpdateOffer = async () => {
    if (!isAuthenticated || !userId) { login(); return }
    const amt = parseFloat(offerAmount)
    if (!isFinite(amt) || amt < 0.01) { showStatus("Enter a valid amount"); return }
    setProcessing(true)
    // Update path: cancel + recreate keeps parity with the marketplace
    // open-offer editor which uses the same two-step shape.
    if (myOffer) {
      await cancelOpenOffer(authFetch, myOffer.id, userId)
    }
    const r = await createOpenOffer(authFetch, card.playerId, amt, 1, userId)
    setProcessing(false)
    if (r.success) {
      showStatus(myOffer ? `Offer updated to $${amt.toFixed(2)}` : `Offer of $${amt.toFixed(2)} sent!`)
      setOfferEditMode(false)
      afterAction()
    } else showStatus(r.error || "Failed to send offer")
  }

  const handleCancelMyOffer = async () => {
    if (!userId || !myOffer) return
    setProcessing(true)
    const r = await cancelOpenOffer(authFetch, myOffer.id, userId)
    setProcessing(false)
    if (r.success) { showStatus("Offer cancelled"); setOfferEditMode(false); afterAction() }
    else showStatus(r.error || "Failed to cancel offer")
  }

  const handleAcceptOffer = async (oo: OpenOffer) => {
    if (!userId) return
    setProcessing(true)
    const r = await fillOpenOffer(authFetch, oo.id, card.id, userId)
    setProcessing(false)
    if (r.success) { showStatus(`Sold ${player.shortName} for $${Number(oo.price_per_card).toFixed(2)}!`); afterAction() }
    else showStatus(r.error || "Failed to accept offer")
  }

  // ---------------- Handlers: barter ----------------

  const handleAcceptBarter = async (bo: BarterOffer) => {
    if (!userId) return
    setProcessing(true)
    const res = await authFetch("/api/barter", {
      method: "POST",
      body: JSON.stringify({ action: "accept-open-barter", userId, offerId: bo.id, cardId: card.id }),
    })
    const data = await res.json().catch(() => ({}))
    setProcessing(false)
    if (data?.success) { showStatus("Trade complete!"); afterAction() }
    else showStatus(data?.error || "Swap failed")
  }

  const handleOpenCreateBarter = () => {
    // Deep-link into the marketplace barter tab with this player pre-selected.
    onClose()
    window.location.href = `/marketplace?tab=barter&wantedPlayerId=${card.playerId}`
  }

  // ---------------- Render ----------------

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${player.shortName} card`}
        className="bg-card border border-card-border rounded-xl max-w-lg w-full max-h-[92vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Shared header */}
        <div className="flex justify-center pt-6 pb-2 shrink-0">
          <PlayerCardComponent player={player} card={card} size="lg" />
        </div>
        <div className="text-center px-6 pb-3 shrink-0">
          <h3 className="text-xl font-bold text-foreground">{player.name}</h3>
          <p className="text-muted text-xs">
            {player.position} / {player.nationality} /{" "}
            <span className={RANK_COLORS[player.rank]?.text || "text-muted"}>
              {RANK_LABELS[player.rank] || player.rank}
            </span>
          </p>
        </div>

        {/* Dot indicators (also work as jump buttons for a11y) */}
        <div className="flex gap-2 justify-center pb-3 shrink-0" role="tablist" aria-label="Card sections">
          {SLIDES.map((s, i) => (
            <button
              key={s}
              role="tab"
              aria-selected={i === slideIdx}
              aria-label={`${s} slide`}
              onClick={() => goto(i)}
              className={cn(
                "h-1.5 rounded-full transition-all",
                i === slideIdx ? "w-8 bg-primary" : "w-1.5 bg-muted/40 hover:bg-muted/60",
              )}
            />
          ))}
        </div>

        {/* Status banner (non-intrusive, over the slide) */}
        {status && (
          <div className="mx-6 mb-2 bg-primary/10 border border-primary/20 text-primary rounded-lg px-3 py-2 text-center text-xs font-medium shrink-0">
            {status}
          </div>
        )}

        {/* Slide container — Framer Motion drag + AnimatePresence */}
        <div className="flex-1 overflow-hidden relative">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={slideIdx}
              custom={direction}
              initial={{ x: direction === 0 ? 0 : direction * 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -direction * 40, opacity: 0 }}
              transition={{ duration: 0.18 }}
              drag="x"
              dragElastic={0.15}
              dragConstraints={{ left: 0, right: 0 }}
              onDragEnd={(_: unknown, info: PanInfo) => {
                if (info.offset.x < -60 && slideIdx < SLIDES.length - 1) paginate(1)
                else if (info.offset.x > 60 && slideIdx > 0) paginate(-1)
              }}
              className="h-full overflow-y-auto px-6 pb-4"
            >
              {SLIDES[slideIdx] === "details" && (
                <DetailsSlide
                  card={card}
                  isOwned={isOwned}
                  floorPrice={floorPrice}
                  topOffer={topOffer}
                  myListing={myListing}
                  listPrice={listPrice}
                  setListPrice={setListPrice}
                  listDuration={listDuration}
                  setListDuration={setListDuration}
                  processing={processing}
                  loadingData={loadingData}
                  onList={handleList}
                  onUpdatePrice={handleUpdatePrice}
                  onCancelListing={handleCancelListing}
                  onBuyFloor={handleBuyFloor}
                  onJumpToOffers={() => goto(1)}
                />
              )}
              {SLIDES[slideIdx] === "offers" && (
                <OffersSlide
                  card={card}
                  isOwned={isOwned}
                  offers={openOffers}
                  myOffer={myOffer}
                  offerAmount={offerAmount}
                  setOfferAmount={setOfferAmount}
                  offerDuration={offerDuration}
                  setOfferDuration={setOfferDuration}
                  offerEditMode={offerEditMode}
                  setOfferEditMode={setOfferEditMode}
                  processing={processing}
                  loadingData={loadingData}
                  onMakeOrUpdate={handleMakeOrUpdateOffer}
                  onCancelMine={handleCancelMyOffer}
                  onAcceptOffer={handleAcceptOffer}
                />
              )}
              {SLIDES[slideIdx] === "barter" && (
                <BarterSlide
                  card={card}
                  isOwned={isOwned}
                  userId={userId}
                  barterOffers={barterOffers}
                  loadingData={loadingData}
                  processing={processing}
                  onAccept={handleAcceptBarter}
                  onMakeOrNegotiate={handleOpenCreateBarter}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <button
          onClick={onClose}
          className="w-full py-3 text-muted text-sm hover:text-foreground transition-colors border-t border-card-border shrink-0"
        >
          Close
        </button>
      </div>
    </div>
  )
}

// ---------------- Slide: Details ----------------

function DetailsSlide({
  card, isOwned, floorPrice, topOffer, myListing,
  listPrice, setListPrice, listDuration, setListDuration,
  processing, loadingData,
  onList, onUpdatePrice, onCancelListing, onBuyFloor, onJumpToOffers,
}: {
  card: PlayerCard
  isOwned: boolean
  floorPrice: number | null
  topOffer: number | null
  myListing: ListingData | undefined
  listPrice: string
  setListPrice: (s: string) => void
  listDuration: number | null
  setListDuration: (d: number | null) => void
  processing: boolean
  loadingData: boolean
  onList: () => void
  onUpdatePrice: () => void
  onCancelListing: () => void
  onBuyFloor: () => void
  onJumpToOffers: () => void
}) {
  const { player } = card
  return (
    <div className="space-y-3">
      {/* Stats — relabeled for GK (DIV/HAN/KIC/REF/SPD/POS) */}
      <div className="grid grid-cols-6 gap-2">
        {getStatDisplay(player).map((s) => (
          <div key={s.label} className="bg-background rounded-lg p-2 text-center" title={s.fullName}>
            <p className="text-foreground font-bold text-sm">{s.value}</p>
            <p className="text-muted text-[9px]">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Story — promoted above market snapshot so mobile users see the
          narrative without scrolling. Only renders for seeded players;
          silently absent otherwise so the slide stays clean. Fun fact is
          deterministically picked from the card id (no flicker on reopen). */}
      {(() => {
        const entry = getPlayerBio(player.id)
        if (!entry) return null
        const fact = pickFunFact(player.id, card.id)
        return (
          <div className="bg-background rounded-xl p-3">
            <p className="text-muted text-[10px] uppercase mb-2">Story</p>
            <p className="text-foreground/90 text-xs leading-relaxed mb-2">{entry.bio}</p>
            {fact && (
              <p className="text-primary/80 text-[11px] italic leading-relaxed">
                <span className="not-italic mr-1">⚡</span>
                {fact}
              </p>
            )}
          </div>
        )
      })()}

      {/* Market snapshot — floor + top offer for everyone */}
      <div className="bg-background rounded-xl p-3 space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-muted text-xs">Floor price</span>
          <span className="text-foreground font-bold text-sm">
            {loadingData ? "…" : floorPrice != null ? `$${floorPrice.toFixed(2)}` : "—"}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-muted text-xs">Top offer</span>
          <button
            onClick={onJumpToOffers}
            className="text-primary font-semibold text-sm hover:underline disabled:text-muted disabled:no-underline"
            disabled={topOffer == null}
          >
            {loadingData ? "…" : topOffer != null ? `$${topOffer.toFixed(2)} →` : "—"}
          </button>
        </div>
      </div>

      {/* Evolution */}
      <div className="bg-background rounded-xl p-3">
        <p className="text-muted text-[10px] uppercase mb-2">Evolution</p>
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
            <span className={RANK_COLORS[player.rank]?.text || "text-muted"}>{RANK_LABELS[player.rank] || player.rank}</span>
          </div>
        )}
        <p className="text-muted text-[9px] mt-2">
          Card opened: {card.acquiredAt ? new Date(card.acquiredAt).toLocaleDateString() : "Unknown"}
        </p>
      </div>

      {/* Action block — owner vs non-owner */}
      {isOwned ? (
        <div className="space-y-3">
          {myListing && (
            <div className="bg-primary/10 border border-primary/20 rounded-xl p-3 text-center">
              <p className="text-primary text-xs uppercase tracking-wide">Currently listed</p>
              <p className="text-foreground font-black text-2xl">${myListing.price.toFixed(2)}</p>
              {myListing.listExpiresAt && (
                <p className="text-muted text-[10px] mt-1">{formatRelativeExpiry(myListing.listExpiresAt)}</p>
              )}
            </div>
          )}
          <div>
            <label htmlFor="composite-list-price" className="text-muted text-sm block mb-1">
              {card.isListed ? "New price (USD)" : "List for sale (USD)"}
            </label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted">$</span>
              <input
                id="composite-list-price"
                type="number"
                step="0.01"
                min="0.01"
                value={listPrice}
                onChange={(e) => setListPrice(e.target.value)}
                placeholder="0.00"
                className="w-full bg-background border border-card-border rounded-xl pl-8 pr-4 py-2.5 text-foreground text-base font-bold focus:outline-none focus:border-primary"
              />
            </div>
            <p className="text-muted text-xs mt-1.5">
              You receive: ${listPrice && isFinite(parseFloat(listPrice)) ? (parseFloat(listPrice) * 0.95).toFixed(2) : "0.00"} (5% fee)
            </p>
          </div>
          <div>
            <p className="text-muted text-xs mb-1.5">{card.isListed ? "Extend listing" : "Expires in"}</p>
            <DurationPicker value={listDuration} onChange={setListDuration} allowKeep={card.isListed} />
          </div>
          {card.isListed ? (
            <div className="flex gap-2">
              <Button className="flex-1" onClick={onUpdatePrice} disabled={processing || !listPrice}>
                {processing ? "…" : "Update"}
              </Button>
              <Button variant="outline" className="flex-1" onClick={onCancelListing} disabled={processing}>
                Cancel Listing
              </Button>
            </div>
          ) : (
            <Button className="w-full" onClick={onList} disabled={processing || !listPrice}>
              {processing ? "Listing…" : "List for Sale"}
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {floorPrice != null ? (
            <>
              <Button className="w-full" onClick={onBuyFloor} disabled={processing}>
                {processing ? "Processing…" : `Buy at floor ($${floorPrice.toFixed(2)})`}
              </Button>
              <p className="text-muted text-[11px] text-center leading-relaxed">
                You pay <span className="text-foreground">${floorPrice.toFixed(2)}</span>.
                Seller receives <span className="text-foreground">${(floorPrice * (1 - MARKETPLACE_FEE_RATE)).toFixed(2)}</span>
                {" "}after a {Math.round(MARKETPLACE_FEE_RATE * 100)}% platform fee that fuels Season Zero rewards.
              </p>
            </>
          ) : (
            <p className="text-muted text-xs text-center py-2">No active listings for this player.</p>
          )}
          <Button variant="outline" className="w-full" onClick={onJumpToOffers}>
            Make an Offer →
          </Button>
        </div>
      )}
    </div>
  )
}

// ---------------- Slide: Offers ----------------

function OffersSlide({
  card, isOwned, offers, myOffer,
  offerAmount, setOfferAmount, offerDuration, setOfferDuration,
  offerEditMode, setOfferEditMode,
  processing, loadingData,
  onMakeOrUpdate, onCancelMine, onAcceptOffer,
}: {
  card: PlayerCard
  isOwned: boolean
  offers: OpenOffer[]
  myOffer: OpenOffer | undefined
  offerAmount: string
  setOfferAmount: (s: string) => void
  offerDuration: number | null
  setOfferDuration: (d: number | null) => void
  offerEditMode: boolean
  setOfferEditMode: (b: boolean) => void
  processing: boolean
  loadingData: boolean
  onMakeOrUpdate: () => void
  onCancelMine: () => void
  onAcceptOffer: (oo: OpenOffer) => void
}) {
  const sorted = [...offers].sort((a, b) => Number(b.price_per_card) - Number(a.price_per_card))
  return (
    <div className="space-y-3">
      {loadingData && <p className="text-muted text-sm text-center py-6">Loading offers…</p>}

      {/* Empty state — mirrors the barter tab's pattern (darker box, CTA
          for non-owners) so the two slides feel consistent on mobile. */}
      {!loadingData && sorted.length === 0 && !myOffer && (
        <div className="bg-background rounded-xl p-5 text-center space-y-3">
          <p className="text-muted text-sm">
            {isOwned ? "No offers on this player yet." : `No offers on ${card.player.shortName} yet.`}
          </p>
          {!isOwned && (
            <p className="text-muted/70 text-xs">Be the first bidder using the form below.</p>
          )}
        </div>
      )}

      {/* Offer list (visible to everyone; top 4 with scroll) */}
      {sorted.length > 0 && (
        <div className="space-y-2 max-h-[232px] overflow-y-auto pr-1">
          {sorted.map((oo) => {
            const mine = oo.buyer_id === myOffer?.buyer_id
            const price = Number(oo.price_per_card)
            const sellerNet = price * (1 - MARKETPLACE_FEE_RATE)
            return (
              <div
                key={oo.id}
                className={cn(
                  "bg-background rounded-xl px-3 py-2 flex items-center justify-between",
                  mine && "ring-1 ring-primary/40",
                )}
              >
                <div>
                  <p className="text-foreground font-bold text-sm">${price.toFixed(2)}</p>
                  <p className="text-muted text-[11px]">
                    {mine ? "You" : oo.buyerName}
                    {isOwned && !mine && (
                      <> · you net ${sellerNet.toFixed(2)}</>
                    )}
                  </p>
                </div>
                {isOwned && !mine && (
                  <Button size="sm" onClick={() => onAcceptOffer(oo)} disabled={processing}>
                    Accept
                  </Button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Bottom action (non-owner only) */}
      {!isOwned && (
        <div className="pt-2 border-t border-card-border/60 space-y-3">
          {myOffer && !offerEditMode && (
            <>
              <div className="bg-primary/10 border border-primary/20 rounded-xl p-3 text-center">
                <p className="text-primary text-xs uppercase tracking-wide">Your current offer</p>
                <p className="text-foreground font-black text-xl">${Number(myOffer.price_per_card).toFixed(2)}</p>
              </div>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={() => setOfferEditMode(true)}>
                  Edit Offer
                </Button>
                <Button variant="outline" className="flex-1" onClick={onCancelMine} disabled={processing}>
                  Cancel Offer
                </Button>
              </div>
            </>
          )}

          {(offerEditMode || !myOffer) && (
            <>
              <div>
                <label htmlFor="composite-offer-amount" className="text-muted text-sm block mb-1">
                  {myOffer ? "New amount (USD)" : "Your offer (USD)"}
                </label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted">$</span>
                  <input
                    id="composite-offer-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={offerAmount}
                    onChange={(e) => setOfferAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-background border border-card-border rounded-xl pl-8 pr-4 py-2.5 text-foreground text-base font-bold focus:outline-none focus:border-primary"
                  />
                </div>
              </div>
              <div>
                <p className="text-muted text-xs mb-1.5">{myOffer ? "Extend offer" : "Expires in"}</p>
                <DurationPicker value={offerDuration} onChange={setOfferDuration} allowKeep={!!myOffer} />
              </div>
              {myOffer ? (
                <div className="flex gap-2">
                  <Button className="flex-1" onClick={onMakeOrUpdate} disabled={processing || !offerAmount}>
                    {processing ? "…" : "Update Offer"}
                  </Button>
                  <Button variant="outline" className="flex-1" onClick={() => setOfferEditMode(false)} disabled={processing}>
                    Back
                  </Button>
                </div>
              ) : (
                <Button className="w-full" onClick={onMakeOrUpdate} disabled={processing || !offerAmount}>
                  {processing ? "Sending…" : "Make Offer"}
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------- Slide: Barter (nested mini-swipe) ----------------

function BarterSlide({
  card, isOwned, userId, barterOffers, loadingData, processing,
  onAccept, onMakeOrNegotiate,
}: {
  card: PlayerCard
  isOwned: boolean
  userId: string | null
  barterOffers: BarterOffer[]
  loadingData: boolean
  processing: boolean
  onAccept: (bo: BarterOffer) => void
  onMakeOrNegotiate: () => void
}) {
  const [idx, setIdx] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  // Cap idx at render time instead of resetting via setState-in-effect.
  // When the barter list shrinks below the current index, this clamps it
  // down in the same render — no cascading re-render required.
  const safeIdx = barterOffers.length > 0 ? Math.min(idx, barterOffers.length - 1) : 0

  if (loadingData) return <p className="text-muted text-sm text-center py-6">Loading barters…</p>

  if (barterOffers.length === 0) {
    return (
      <div className="bg-background rounded-xl p-5 text-center space-y-3">
        <p className="text-muted text-sm">
          {isOwned ? "No barter offers on this player yet." : `No barter proposals for ${card.player.shortName}.`}
        </p>
        {!isOwned && (
          <Button variant="outline" className="w-full" onClick={onMakeOrNegotiate}>
            Propose a Barter
          </Button>
        )}
      </div>
    )
  }

  const offer = barterOffers[safeIdx]
  const isMine = offer.proposer_id === userId

  return (
    <div className="space-y-3" ref={containerRef}>
      {/* Nested navigation for multi-proposal lists */}
      {barterOffers.length > 1 && (
        <div className="flex items-center justify-between">
          <button
            onClick={() => setIdx((i) => Math.max(0, i - 1))}
            disabled={safeIdx === 0}
            className={cn("text-xl px-2", safeIdx === 0 ? "text-muted/30" : "text-foreground hover:text-primary")}
          >
            ‹
          </button>
          <div className="flex gap-1.5">
            {barterOffers.map((_, i) => (
              <button
                key={i}
                onClick={() => setIdx(i)}
                className={cn("w-1.5 h-1.5 rounded-full transition-all", i === safeIdx ? "bg-primary w-4" : "bg-muted/40")}
                aria-label={`Offer ${i + 1}`}
              />
            ))}
          </div>
          <button
            onClick={() => setIdx((i) => Math.min(barterOffers.length - 1, i + 1))}
            disabled={safeIdx === barterOffers.length - 1}
            className={cn("text-xl px-2", safeIdx === barterOffers.length - 1 ? "text-muted/30" : "text-foreground hover:text-primary")}
          >
            ›
          </button>
        </div>
      )}

      {/* Offered cards row */}
      <div className="bg-background rounded-xl p-3">
        <div className="flex flex-wrap gap-2 justify-center mb-2">
          {(offer.offeredCards || []).map((c, i) => {
            const p = getPlayerById(c.playerId)
            return p ? <PlayerCardComponent key={i} player={p} size="sm" /> : null
          })}
          {(!offer.offeredCards || offer.offeredCards.length === 0) && (
            <p className="text-muted text-sm">{offer.offeredCount} cards offered</p>
          )}
        </div>
        <p className="text-muted text-[11px] text-right">
          {isMine ? "Your offer" : `by ${offer.proposerName}`}
          {offer.counter_status === "pending" && <span className="text-amber-400 ml-2">Counter pending</span>}
        </p>
      </div>

      {/* Action row */}
      {isMine ? (
        <Button variant="outline" className="w-full" onClick={onMakeOrNegotiate}>
          View / Edit in Marketplace
        </Button>
      ) : isOwned ? (
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => onAccept(offer)} disabled={processing}>
            Accept
          </Button>
          <Button variant="outline" className="flex-1" onClick={onMakeOrNegotiate}>
            Negotiate
          </Button>
        </div>
      ) : (
        <Button variant="outline" className="w-full" onClick={onMakeOrNegotiate}>
          Propose Your Own Barter
        </Button>
      )}

      {barterOffers.length > 1 && (
        <p className="text-muted text-[10px] text-center">
          {safeIdx + 1} of {barterOffers.length}
        </p>
      )}
    </div>
  )
}
