"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { motion, AnimatePresence, type PanInfo } from "framer-motion"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { type Player, type PlayerCard, RANK_LABELS, RANK_COLORS, getStatDisplay } from "@/types"
import { PlayerCardComponent } from "./player-card"
import { Button } from "./button"
import { DurationPicker } from "./duration-picker"
import { cn, formatRelativeExpiry } from "@/lib/utils"
import { getPlayerMeta } from "@/data/player-meta"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { getPlayerById } from "@/data/players"
import { getBio, isBioCurated } from "@/data/player-bios"
import { BarterBuilder } from "./barter-builder"
import {
  listCard, cancelListing, updateListingPrice, buyCard,
  createOpenOffer, cancelOpenOffer, fillOpenOffer,
  fetchListings, getOpenOffers, refreshUserCards,
  DEFAULT_DURATION_DAYS,
  type OpenOffer, type ListingData,
} from "@/lib/marketplace"

/**
 * Swipable 4-slide composite modal for card interactions outside the
 * marketplace (Profile collection, Dashboard, Home/Trending, notifications).
 *
 * Slides:
 *   0 Face   — the full card, bio meta (age/height/foot/kit), story + fun fact
 *   1 Stats  — header band, position-aware key-stats summary, total / last round, "this card" stamps
 *   2 Market — header band, editorial floor + top offer, offer list, list/buy/offer actions
 *   3 Barter — header band, YOURS↔offered trade equation, balance meter, accept/propose
 *   4 Log    — drill-down per-match table (MD · opp · G · A · rating · pts) — last because
 *              it's the deepest detail and Stats already gives the at-a-glance summary
 *
 * The full PlayerCard renders only on slide 0; slides 1-4 use a compact
 * HeaderBand (rating · name · pos/rank) so the identity stays visible
 * without repeating the full artwork.
 *
 * Marketplace keeps its focused tab-specific modals — this component is the
 * "do-everything-inline" entry point for any card click elsewhere in the app.
 */
const SLIDES = ["face", "stats", "market", "barter", "log"] as const

// Barter weight formula. Each card's contribution scales with both its
// rating AND its rank — a 92 World Class is categorically heavier than
// a 79 Squad Player, not just 92/79 heavier. The multipliers reflect
// rarity (pull rates: WC 2%, Elite 8%, First Team 25%, Squad 65%).
// The meter is a guide only — card owners still negotiate the actual
// trade — but the guide stops casuals from offering three Squad cards
// for a World Class and wondering why the owner never replies.
const RANK_WEIGHT_MULT: Record<PlayerCard["player"]["rank"], number> = {
  "world-class": 1.4,
  "elite": 1.1,
  "first-team": 0.9,
  "squad-player": 0.7,
}
function cardWeight(rating: number, rank: PlayerCard["player"]["rank"]): number {
  return rating * (RANK_WEIGHT_MULT[rank] ?? 1) * 12
}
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

export function CompositeCardModal({ card, onClose, onAction, initialSlide = "face" }: CompositeCardModalProps) {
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

  // --- status banner (declared above the data fetch so refreshData
  // can surface non-fatal errors via showStatus without hitting a TDZ). ---
  const [status, setStatus] = useState<string | null>(null)
  const [processing, setProcessing] = useState(false)
  const showStatus = useCallback((msg: string, ttl = 2500) => {
    setStatus(msg)
    if (ttl > 0) setTimeout(() => setStatus(null), ttl)
  }, [])

  // --- confirm dialog (accept offer, cancel listing, accept barter, etc.) ---
  // We wrap destructive / high-intent actions with a confirmation step so
  // users can't double-tap into a sale or a cancel by mistake. The dialog
  // is overlaid on the slide, not a separate modal.
  const [confirm, setConfirm] = useState<{
    title: string
    message: string
    confirmLabel: string
    destructive?: boolean
    onConfirm: () => void | Promise<void>
  } | null>(null)
  const askConfirm = useCallback(
    (opts: NonNullable<typeof confirm>) => setConfirm(opts),
    [],
  )

  // --- shared data fetch ---
  const [floorPrice, setFloorPrice] = useState<number | null>(null)
  const [playerListings, setPlayerListings] = useState<ListingData[]>([])
  const [openOffers, setOpenOffers] = useState<OpenOffer[]>([])
  const [barterOffers, setBarterOffers] = useState<BarterOffer[]>([])
  const [matchLog, setMatchLog] = useState<MatchLogEvent[]>([])
  const [loadingData, setLoadingData] = useState(true)

  const refreshData = useCallback(async () => {
    // Barter fetch is the only one that used to silently swallow errors.
    // Surface non-OK responses + network failures so a broken barter tab
    // becomes debuggable instead of just showing "no offers".
    const bartersPromise = fetch("/api/barter", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "get-open-barters", playerId: card.playerId }),
    }).then(async (r) => {
      const data = await r.json().catch(() => ({}))
      if (!r.ok) {
        console.warn("[CompositeCardModal] barter fetch failed", { status: r.status, data, playerId: card.playerId })
        return { offers: [], _error: data?.error || `HTTP ${r.status}` }
      }
      return data
    }).catch((err) => {
      console.warn("[CompositeCardModal] barter fetch network error", err)
      return { offers: [], _error: "Network error" }
    })

    // Match-log fetch — empty array pre-tournament, real fixtures once
    // scoring runs. Cheap GET, public read-only.
    const matchLogPromise = fetch(`/api/match-log?playerId=${encodeURIComponent(card.playerId)}`)
      .then((r) => r.json())
      .then((d: { matches?: MatchLogEvent[] }) => Array.isArray(d?.matches) ? d.matches : [])
      .catch(() => [] as MatchLogEvent[])

    const [listingsRes, offers, bartersRes, log] = await Promise.all([
      fetchListings(),
      getOpenOffers(authFetch, card.playerId, userId || undefined),
      bartersPromise,
      matchLogPromise,
    ])
    const forPlayer = listingsRes.listings.filter((l) => l.playerId === card.playerId)
    setPlayerListings(forPlayer)
    setFloorPrice(forPlayer.length ? Math.min(...forPlayer.map((l) => l.price)) : null)
    setOpenOffers(offers)
    setBarterOffers(bartersRes.offers || [])
    setMatchLog(log)
    if (bartersRes._error) {
      // Non-blocking — modal still shows other tabs.
      showStatus(`Barter: ${bartersRes._error}`, 4000)
    }
    setLoadingData(false)
  }, [authFetch, card.playerId, userId, showStatus])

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

  const handleCancelListing = () => {
    if (!userId) return
    askConfirm({
      title: "Cancel listing?",
      message: `This removes ${player.shortName} from the marketplace. You can list again anytime.`,
      confirmLabel: "Cancel listing",
      destructive: true,
      onConfirm: async () => {
        setProcessing(true)
        const r = await cancelListing(authFetch, card.id, userId)
        setProcessing(false)
        if (r.success) { showStatus("Listing cancelled"); afterAction() }
        else showStatus(r.error || "Failed to cancel")
      },
    })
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
      afterAction()
    } else showStatus(r.error || "Failed to send offer")
  }

  const handleCancelMyOffer = () => {
    if (!userId || !myOffer) return
    askConfirm({
      title: "Cancel offer?",
      message: `Withdraw your $${Number(myOffer.price_per_card).toFixed(2)} offer on ${player.shortName}.`,
      confirmLabel: "Cancel offer",
      destructive: true,
      onConfirm: async () => {
        setProcessing(true)
        const r = await cancelOpenOffer(authFetch, myOffer.id, userId)
        setProcessing(false)
        if (r.success) { showStatus("Offer cancelled"); afterAction() }
        else showStatus(r.error || "Failed to cancel offer")
      },
    })
  }

  const handleAcceptOffer = (oo: OpenOffer) => {
    if (!userId) return
    const price = Number(oo.price_per_card)
    askConfirm({
      title: "Accept offer?",
      message: `Sell ${player.shortName} to ${oo.buyerName || "buyer"} for $${price.toFixed(2)}. You receive $${(price * 0.95).toFixed(2)} after the 5% fee.`,
      confirmLabel: `Accept $${price.toFixed(2)}`,
      onConfirm: async () => {
        setProcessing(true)
        const r = await fillOpenOffer(authFetch, oo.id, card.id, userId)
        setProcessing(false)
        if (r.success) { showStatus(`Sold ${player.shortName} for $${price.toFixed(2)}!`); afterAction() }
        else showStatus(r.error || "Failed to accept offer")
      },
    })
  }

  // ---------------- Handlers: barter ----------------

  const handleAcceptBarter = (bo: BarterOffer) => {
    if (!userId) return
    const offeredCount = bo.offeredCount ?? bo.offered_card_ids.length
    askConfirm({
      title: "Accept barter?",
      message: `Trade ${player.shortName} for ${offeredCount} card${offeredCount === 1 ? "" : "s"} from ${bo.proposerName || "proposer"}. This swap is immediate and can't be undone.`,
      confirmLabel: "Accept barter",
      onConfirm: async () => {
        setProcessing(true)
        const res = await authFetch("/api/barter", {
          method: "POST",
          body: JSON.stringify({ action: "accept-open-barter", userId, offerId: bo.id, cardId: card.id }),
        })
        const data = await res.json().catch(() => ({}))
        setProcessing(false)
        if (data?.success) { showStatus("Trade complete!"); afterAction() }
        else showStatus(data?.error || "Swap failed")
      },
    })
  }

  // Counter / Negotiate flows still deep-link to marketplace — those
  // need the full barter thread UI. Kept separate from the inline
  // "create new barter" flow below.
  const handleOpenMarketplaceNegotiate = () => {
    onClose()
    window.location.href = `/marketplace?tab=barter&wantedPlayerId=${card.playerId}`
  }

  // Create a brand-new open barter for this player, inline. Replaces
  // the old deep-link so users stay in the modal.
  const handleCreateBarter = async (offeredCardIds: string[]) => {
    if (!isAuthenticated || !userId) { login(); return }
    if (offeredCardIds.length === 0) return
    setProcessing(true)
    const res = await authFetch("/api/barter", {
      method: "POST",
      body: JSON.stringify({
        action: "create-open-barter",
        userId,
        wantedPlayerId: card.playerId,
        offeredCardIds,
      }),
    })
    const data = await res.json().catch(() => ({}))
    setProcessing(false)
    if (data?.success) { showStatus("Barter posted!"); afterAction() }
    else showStatus(data?.error || "Failed to create barter")
  }

  // ---------------- Render ----------------

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${player.shortName} card`}
        // Fixed phone-ish dimensions — same width/height across every
        // slide so content changes don't reflow the dialog. Caps so the
        // modal never covers the full screen on mobile or looks oversized
        // on desktop. Individual slides scroll vertically when they
        // overflow this fixed canvas.
        style={{
          // Canvas sized to slide 1 (xl card + meta strip + cert strip
          // + chrome). Slides 2-4 share the exact same canvas; if their
          // content overflows (expanded market form, multi-card barter
          // builder) the body scrolls vertically inside.
          width: "min(420px, calc(100vw - 24px))",
          height: "min(620px, calc(100vh - 48px))",
        }}
        className="bg-card border border-card-border rounded-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Slide pager — just the N / 4 counter. The section name
            (FACE / STATS / etc) is self-evident from the slide content;
            the pill dots below carry navigation state. */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3 shrink-0">
          <span className="mono text-[10px] text-muted tracking-widest">
            {slideIdx + 1} / {SLIDES.length}
          </span>
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-7 h-7 rounded-full text-muted hover:text-foreground hover:bg-card-border/40 transition-colors flex items-center justify-center text-lg"
          >
            ×
          </button>
        </div>

        {/* Pill dot indicators (active = 32px, others = 6px round) */}
        <div className="flex gap-1.5 justify-center pb-3 shrink-0" role="tablist" aria-label="Card sections">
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

        {/* Slide container — each slide is a draggable motion.div.
            `drag="x"` captures horizontal gestures reliably on touch
            (more robust than onPanEnd on iOS Safari); the child wrapper
            handles vertical scroll when content overflows the fixed
            modal height. Pointer capture means swipes anywhere — over
            the PlayerCard, stats, buttons — flip the slide. Side-edge
            tap arrows sit above the swipe layer as a fallback for
            devices where horizontal drag doesn't register reliably
            (some Android browsers, accessibility tools). */}
        <div className="flex-1 overflow-hidden relative">
          {/* Prev / Next tap arrows. Disabled at slide bounds (faded
              + non-interactive); otherwise they're a quiet but
              discoverable affordance at the vertical midpoint of each
              edge. z-20 puts them above the dragging slide so the
              gesture can't eat the tap. */}
          <button
            type="button"
            onClick={() => paginate(-1)}
            disabled={slideIdx === 0}
            aria-label="Previous slide"
            className={cn(
              "absolute top-1/2 left-2 -translate-y-1/2 z-20 w-9 h-9 flex items-center justify-center rounded-full border border-border-soft bg-surface-base/80 backdrop-blur-sm transition-opacity",
              slideIdx === 0 ? "opacity-25 pointer-events-none" : "opacity-90 hover:opacity-100",
            )}
          >
            <ChevronLeft className="w-4 h-4 text-foreground" strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={() => paginate(1)}
            disabled={slideIdx === SLIDES.length - 1}
            aria-label="Next slide"
            className={cn(
              "absolute top-1/2 right-2 -translate-y-1/2 z-20 w-9 h-9 flex items-center justify-center rounded-full border border-border-soft bg-surface-base/80 backdrop-blur-sm transition-opacity",
              slideIdx === SLIDES.length - 1 ? "opacity-25 pointer-events-none" : "opacity-90 hover:opacity-100",
            )}
          >
            <ChevronRight className="w-4 h-4 text-foreground" strokeWidth={2} />
          </button>

          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={slideIdx}
              custom={direction}
              initial={{ x: direction === 0 ? 0 : direction * 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -direction * 40, opacity: 0 }}
              transition={{ duration: 0.18 }}
              drag="x"
              dragSnapToOrigin
              dragElastic={0.2}
              dragConstraints={{ left: 0, right: 0 }}
              onDragEnd={(_e, info: PanInfo) => {
                if (info.offset.x < -60 && slideIdx < SLIDES.length - 1) paginate(1)
                else if (info.offset.x > 60 && slideIdx > 0) paginate(-1)
              }}
              // touch-action: pan-y lets the browser handle vertical
              // scroll (on the overflow-y-auto child) while reserving
              // horizontal gestures for Framer's drag handler. Without
              // this, iOS Safari greedily consumes the horizontal
              // pointer events and drag="x" never fires on mobile.
              style={{ touchAction: "pan-y" }}
              className="h-full"
            >
              <div className="h-full overflow-y-auto px-6 pb-5 overscroll-contain">
              {SLIDES[slideIdx] === "face" && <FaceSlide card={card} />}
              {SLIDES[slideIdx] === "stats" && (
                <StatsSlide card={card} events={matchLog} />
              )}
              {SLIDES[slideIdx] === "log" && (
                <MatchLogSlide card={card} events={matchLog} loading={loadingData} />
              )}
              {SLIDES[slideIdx] === "market" && (
                <MarketSlide
                  card={card}
                  isOwned={isOwned}
                  floorPrice={floorPrice}
                  listingCount={playerListings.length}
                  topOffer={topOffer}
                  offers={openOffers}
                  myOffer={myOffer}
                  myListing={myListing}
                  listPrice={listPrice}
                  setListPrice={setListPrice}
                  listDuration={listDuration}
                  setListDuration={setListDuration}
                  offerAmount={offerAmount}
                  setOfferAmount={setOfferAmount}
                  offerDuration={offerDuration}
                  setOfferDuration={setOfferDuration}
                  processing={processing}
                  loadingData={loadingData}
                  onList={handleList}
                  onUpdatePrice={handleUpdatePrice}
                  onCancelListing={handleCancelListing}
                  onBuyFloor={handleBuyFloor}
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
                  userCards={cards}
                  barterOffers={barterOffers}
                  loadingData={loadingData}
                  processing={processing}
                  onAccept={handleAcceptBarter}
                  onNegotiateExternal={handleOpenMarketplaceNegotiate}
                  onCreateBarter={handleCreateBarter}
                />
              )}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Confirmation overlay — sits above the slide body when a
            destructive action is requested. Tap outside cancels. */}
        {confirm && (
          <div
            className="absolute inset-0 z-30 flex items-center justify-center bg-black/65 p-6"
            onClick={() => !processing && setConfirm(null)}
          >
            <div
              className="bg-card border border-card-border rounded-xl p-5 w-full max-w-[300px] space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-center space-y-2">
                <h4 className="text-foreground font-semibold text-base">{confirm.title}</h4>
                <p className="text-muted text-xs leading-relaxed">{confirm.message}</p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => setConfirm(null)}
                  disabled={processing}
                >
                  Back
                </Button>
                <Button
                  variant={confirm.destructive ? "destructive" : "primary"}
                  className="flex-1"
                  disabled={processing}
                  onClick={async () => {
                    const run = confirm.onConfirm
                    setConfirm(null)
                    await run()
                  }}
                >
                  {confirm.confirmLabel}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ---------------- Editorial primitives (ported from design v2) ----------------

// Position-aware season stats, aggregated from real per-fixture rows
// returned by /api/match-log. Pre-tournament (no events) we render a
// dash for each row rather than fabricating numbers — honest about
// the gap. Once a single fixture has been scored, the totals start
// counting up automatically.
//
// Key passes are folded into "chances created" totals (key_passes is a
// strict subset of chances_created in our scoring model — the API
// returns both for parity with future provider data, but only one
// number reads cleanly in the UI).
function getKeyStats(player: Player, events: MatchLogEvent[]): { label: string; value: string | number }[] {
  const played = events.filter((e) => e.minutesPlayed > 0)
  const hasData = played.length > 0
  const dash = "—" as const
  const sum = (pick: (e: MatchLogEvent) => number) => played.reduce((s, e) => s + pick(e), 0)
  const avg = (pick: (e: MatchLogEvent) => number | null) => {
    const vals = played.map(pick).filter((v): v is number => v != null)
    if (vals.length === 0) return null
    return vals.reduce((s, v) => s + v, 0) / vals.length
  }

  switch (player.position) {
    case "FWD":
      return [
        { label: "Goals",           value: hasData ? sum((e) => e.goals)           : dash },
        { label: "Assists",         value: hasData ? sum((e) => e.assists)         : dash },
        { label: "Chances created", value: hasData ? sum((e) => e.chancesCreated)  : dash },
      ]
    case "MID": {
      const passPct = avg((e) => e.passCompletionPct)
      return [
        { label: "Assists",         value: hasData ? sum((e) => e.assists)         : dash },
        { label: "Chances created", value: hasData ? sum((e) => e.chancesCreated)  : dash },
        { label: "Pass completion", value: passPct == null ? dash : `${Math.round(passPct)}%` },
      ]
    }
    case "DEF":
      return [
        { label: "Clean sheets",      value: hasData ? played.filter((e) => e.cleanSheet).length : dash },
        { label: "Defensive actions", value: hasData ? sum((e) => e.tacklesWon + e.interceptions + e.blocks + e.clearances) : dash },
        { label: "Goals + Assists",   value: hasData ? sum((e) => e.goals + e.assists) : dash },
      ]
    case "GK":
      return [
        { label: "Clean sheets",   value: hasData ? played.filter((e) => e.cleanSheet).length : dash },
        { label: "Saves",          value: hasData ? sum((e) => e.saves)         : dash },
        { label: "Goals conceded", value: hasData ? sum((e) => e.goalsConceded) : dash },
      ]
  }
}

// Per-match log — backs the dedicated Log slide. Sourced from the
// /api/match-log endpoint (which reads the `match_scores` table the
// scoring pipeline writes). Empty array pre-tournament; one row per
// fixture the player's team played, ordered newest-matchday first.
// `rating` is derived server-side from the real stat sheet
// (goals/assists/clean_sheet/MOTM/cards) until a paid provider with a
// real Opta/WhoScored rating lands.
interface MatchLogEvent {
  matchId: string
  matchday: number
  opponentTla: string | null
  opponentName: string | null
  goals: number
  assists: number
  minutesPlayed: number
  cleanSheet: boolean
  manOfTheMatch: boolean
  yellowCards: number
  redCards: number
  totalPoints: number
  chancesCreated: number
  keyPasses: number
  passCompletionPct: number | null
  saves: number
  goalsConceded: number
  tacklesWon: number
  interceptions: number
  blocks: number
  clearances: number
  rating: number
}

// Stage label per matchday number. Group: MD1-3. Knockouts: 4=R32,
// 5=R16, 6=QF, 7=SF, 8=F. Mirrors the scoring pipeline's mapping in
// `classifyMatchday` so the visual label tracks the underlying stage.
function matchdayLabel(md: number): string {
  switch (md) {
    case 4: return "R32"
    case 5: return "R16"
    case 6: return "QF"
    case 7: return "SF"
    case 8: return "F"
    default: return `MD${md}`
  }
}

// Rank accent as a CSS-var name. Lets inline styles opacity-blend
// without fighting Tailwind JIT's dynamic-class detection.
function rankVarName(rank: PlayerCard["player"]["rank"]): string {
  return ({
    "world-class": "--rank-worldclass",
    "elite": "--rank-elite",
    "first-team": "--rank-firstteam",
    "squad-player": "--rank-squad",
  } as const)[rank]
}

// Compact header band — rating · name · pos/rank. Renders on slides
// 2-4 so the viewer keeps player identity without repeating the full
// card artwork (which lives only on slide 1).
function HeaderBand({ card }: { card: PlayerCard }) {
  const { player } = card
  const rank = RANK_COLORS[player.rank]
  return (
    <div className="flex items-center gap-3 pb-3 border-b border-card-border/60">
      <div className={cn("serif tab text-3xl leading-none font-normal", rank.text)}>
        {player.rating}
      </div>
      <div className="w-px h-7 bg-card-border" />
      <div className="flex-1 min-w-0">
        <p className="text-foreground text-base font-semibold truncate">{player.name}</p>
        <p className="mono text-[10px] text-muted tracking-widest uppercase mt-0.5">
          {player.position} · <span className={rank.text}>{RANK_LABELS[player.rank]}</span>
        </p>
      </div>
    </div>
  )
}

// Age / Height / Foot (+ kit if known) editorial meta strip. Opt-in on
// player meta — absent entries render nothing.
function FaceMetaStrip({ card }: { card: PlayerCard }) {
  const meta = getPlayerMeta(card.player)
  const items = [
    { l: "AGE",    v: String(meta.age) },
    { l: "HEIGHT", v: meta.height },
    { l: "FOOT",   v: meta.foot },
    ...(meta.kit != null ? [{ l: "KIT", v: `#${meta.kit}` }] : []),
  ]
  return (
    <div className="bg-background rounded-xl px-4 py-3 flex justify-between">
      {items.map((m) => (
        <div key={m.l} className="text-center">
          <p className="mono text-[9px] text-muted tracking-widest">{m.l}</p>
          <p className="tab text-foreground font-semibold text-sm mt-0.5">{m.v}</p>
        </div>
      ))}
    </div>
  )
}


// Trade equation — YOURS card on the left, two-way swap arrow in the
// middle, offered cards stacked on the right, balance meter below. The
// balance formula is indicative (rating-based, with a diminishing-bulk
// discount); swap for real trade-value when scoring lands.
function BarterTradeEquation({
  card, offer, isMine,
}: {
  card: PlayerCard
  offer: {
    offeredCards?: { playerId: string; playerName?: string; rank?: string; position?: string; rating: number }[]
    offeredCount?: number
  }
  isMine: boolean
}) {
  const offered = offer.offeredCards ?? []
  const offeredCount = offered.length || offer.offeredCount || 0

  const yoursWeight = cardWeight(card.player.rating, card.player.rank)
  // Diminishing-bulk factor — N small cards shouldn't cleanly sum to
  // one big card's weight, so individual contributions taper as the
  // offered stack grows.
  const bulkFactor = offeredCount > 0 ? 1 / Math.pow(offeredCount, 0.25) : 0
  const offeredWeight = offered.reduce(
    (s, c) => s + cardWeight(c.rating, (c.rank as PlayerCard["player"]["rank"]) ?? "squad-player"),
    0,
  ) * bulkFactor
  const balance =
    offeredWeight > 0 && yoursWeight > 0
      ? Math.round((offeredWeight / yoursWeight - 1) * 100)
      : 0

  const rank = RANK_COLORS[card.player.rank]
  const rankVar = {
    "world-class": "--rank-worldclass",
    "elite": "--rank-elite",
    "first-team": "--rank-firstteam",
    "squad-player": "--rank-squad",
  }[card.player.rank]

  return (
    <div className="bg-background rounded-xl p-4">
      <div className="flex items-center justify-center gap-3 mb-4">
        {/* YOURS — the card being discussed */}
        <div className="relative shrink-0">
          <span className={cn(
            "mono absolute -top-2 left-1/2 -translate-x-1/2 z-10 text-[9px] tracking-widest font-bold px-1.5 py-0.5 rounded bg-card",
            rank.text,
          )}>
            {isMine ? "WANTED" : "YOURS"}
          </span>
          <PlayerCardComponent player={card.player} size="sm" />
        </div>

        {/* Swap arrows */}
        <div className="flex flex-col gap-1.5 shrink-0" style={{ color: `var(${rankVar})` }}>
          <svg width="20" height="10" viewBox="0 0 18 10" fill="none" aria-hidden>
            <path d="M1 5H17M17 5L13 1M17 5L13 9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <svg width="20" height="10" viewBox="0 0 18 10" fill="none" aria-hidden>
            <path d="M17 5H1M1 5L5 1M1 5L5 9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>

        {/* Offered cards — cap the visible stack at 2 so a 3+ card
            trade doesn't push the balance meter + action CTAs off the
            visible slide area. Overflow renders as a "+N more" chip. */}
        <div className="flex flex-col gap-1.5 items-center">
          {offered.length > 0 ? (
            <>
              {offered.slice(0, 2).map((c, i) => {
                const p = getPlayerById(c.playerId)
                return p ? <PlayerCardComponent key={i} player={p} size="sm" /> : null
              })}
              {offered.length > 2 && (
                <span className="mono text-[10px] text-muted tracking-widest bg-background/60 border border-card-border rounded-full px-2 py-0.5">
                  +{offered.length - 2} more
                </span>
              )}
            </>
          ) : offeredCount > 0 ? (
            <p className="text-muted text-sm">{offeredCount} card{offeredCount === 1 ? "" : "s"}</p>
          ) : null}
        </div>
      </div>

      {/* Balance meter */}
      <div>
        <div className="flex items-baseline justify-between mb-1.5">
          <span className="mono text-[9px] text-muted tracking-widest">BARTER WEIGHT</span>
          <span className={cn(
            "mono tab text-[11px] font-semibold",
            balance >= 0 ? "text-emerald-400" : "text-rose-400",
          )}>
            {balance >= 0 ? "+" : ""}{balance}%
          </span>
        </div>
        <div className="relative h-1.5 rounded-full bg-card-border/60 overflow-hidden">
          {/* centre tick */}
          <div className="absolute inset-y-0 left-1/2 w-px bg-muted/40" />
          <div
            className="absolute inset-y-0 rounded-full"
            style={{
              left: "50%",
              width: `${Math.min(Math.abs(balance), 50)}%`,
              transform: balance >= 0 ? "translateX(0)" : "translateX(-100%)",
              background: balance >= 0
                ? `linear-gradient(90deg, color-mix(in srgb, var(${rankVar}) 35%, transparent), var(${rankVar}))`
                : "linear-gradient(90deg, rgba(244,63,94,0.35), rgba(244,63,94,0.95))",
            }}
          />
        </div>
        <div className="flex justify-between mt-1.5">
          <span className="mono text-[9px] text-muted/60 tracking-wider">{Math.round(yoursWeight)}</span>
          <span className="mono text-[9px] text-muted/60 tracking-wider">{Math.round(offeredWeight)}</span>
        </div>
      </div>
    </div>
  )
}

// ---------------- Slide: Face ----------------
// Full card + Age/Height/Foot/Kit meta strip + cert strip + bio.
// Stats, market, barter, log all live on later slides.
//
// Bio sits below the cert strip — the slide body scrolls when content
// overflows the fixed-height modal canvas. Curated bios show as-is;
// uncurated players get a deterministic fallback from the bios module
// so every card has *something* to read (vs. blank space).

function FaceSlide({ card }: { card: PlayerCard }) {
  const { player } = card
  const rank = RANK_COLORS[player.rank]
  const rankVar = rankVarName(player.rank)
  // Rank in surviving population. For Season Zero we seed with the
  // static mint number; once burns can decrement earlier mints the
  // server will compute a real dynamic rank. UI label stays "RANK"
  // either way so the word doesn't have to change later.
  const rank_ = card.mintNumber > 0 ? card.mintNumber : null
  const bio = getBio(player)
  const curated = isBioCurated(player.id)
  // Slab cert label — graded-card-style outer frame around the card,
  // identity line, and series/rank cert strip. Trial-subtle: thin
  // rank-tinted border, low-opacity surface, no heavy chrome. Sets up
  // a future "PSA-style" treatment if collectors respond well; can be
  // dialed up by raising border opacity / contrast.
  return (
    <div className="space-y-3">
      <div
        className="rounded-xl overflow-hidden"
        style={{
          border: `1px solid color-mix(in srgb, var(${rankVar}) 28%, transparent)`,
          background: `color-mix(in srgb, var(${rankVar}) 4%, transparent)`,
          boxShadow: `0 12px 32px -12px color-mix(in srgb, var(${rankVar}) 60%, transparent)`,
        }}
      >
        {/* Slab header — TEAMFOOTY · CERTIFIED brand mark only. The
            mint cert lives on the card chrome top strip (every card
            renders it); the slab footer carries Series + Rank. We were
            getting three identical numbers showing up before this.   */}
        <div
          className="flex items-center justify-center px-4 py-2"
          style={{
            borderBottom: `1px solid color-mix(in srgb, var(${rankVar}) 22%, transparent)`,
            background: `color-mix(in srgb, var(${rankVar}) 7%, transparent)`,
          }}
        >
          <span
            className={cn("mono text-[9px] tracking-[0.22em] uppercase font-bold", rank.text)}
            title="Issued and registered by TeamFooty."
          >
            TeamFooty · Certified
          </span>
        </div>

        {/* Card itself + identity line. xl size dominates the slab
            interior. The tighter slab frame replaces the standalone
            box-shadow we used to render directly on the card div.
            tiltable enables the desktop mouse-tilt + foil-parallax
            effect — opt-in only on the Face slide so the catalogue
            cards (marketplace, dashboard, picker) stay static. */}
        <div className="flex flex-col items-center gap-2 px-3 pt-4 pb-3">
          <PlayerCardComponent player={player} card={card} size="xl" tiltable />
          <div className="text-center">
            <h3 className="text-foreground font-semibold text-base leading-tight">{player.name}</h3>
            <p className="mono text-[10px] text-muted tracking-widest uppercase mt-1">
              {player.position} · {player.nationality} · <span className={rank.text}>{RANK_LABELS[player.rank]}</span>
            </p>
          </div>
        </div>

        {/* Slab footer — Series + dynamic Rank. Mirrors the slab header
            with reversed weighting: rank reads as the editorial accent
            and series sits muted, since the rank is the live signal
            (shifts as earlier mints burn) while series is fixed. */}
        <div
          className="flex items-center justify-between px-4 py-2"
          style={{
            borderTop: `1px solid color-mix(in srgb, var(${rankVar}) 22%, transparent)`,
          }}
        >
          <span className="mono text-[10px] text-muted/80 tracking-widest uppercase">
            Series 1 · WC26
          </span>
          {rank_ != null && (
            <span
              className={cn("mono tab text-[10px] tracking-widest uppercase font-semibold", rank.text)}
              title="Your rank in the surviving population. Shifts as earlier cards are burned."
            >
              Rank #{rank_}
            </span>
          )}
        </div>
      </div>

      {/* Age / Height / Foot / Kit. Outside the slab — auxiliary meta
          rather than cert info. */}
      <FaceMetaStrip card={card} />

      {/* Pack-provenance chip — early-adopter flex for the first 100
          packs claimed platform-wide. Cosmetic only; doesn't gate any
          mechanic. Travels with the card across trades. */}
      {card.packOrdinal != null && card.packOrdinal <= 100 && (
        <div className="flex justify-center">
          <span
            className={cn(
              "mono text-[9px] tracking-widest uppercase font-semibold px-2 py-1 rounded",
              rank.text,
            )}
            style={{ background: "color-mix(in srgb, currentColor 10%, transparent)" }}
            title={`This card came from one of the first 100 packs ever opened on TeamFooty.`}
          >
            Opened pack #{card.packOrdinal}
          </span>
        </div>
      )}

      {/* Story — bio paragraph. Curated entries read editorial; the
          deterministic fallback for uncurated players is muted slightly
          so the visual signal of "human-written vs machine-generated"
          remains honest without dropping the block entirely. */}
      <div className="bg-background rounded-md p-4">
        <p className={cn("mono text-[10px] tracking-widest uppercase font-semibold opacity-80 mb-2", rank.text)}>
          About
        </p>
        <p className={cn("text-sm leading-relaxed", curated ? "text-foreground/90" : "text-foreground/65")}>
          {bio}
        </p>
      </div>
    </div>
  )
}

// ---------------- Slide: Stats ----------------
// Compact header band + position-aware dot-leader stats + Total
// Points / Last Round + LAST 6 sparkline. No full card here.

function StatsSlide({
  card, events,
}: {
  card: PlayerCard
  events: MatchLogEvent[]
}) {
  const { player } = card
  const rank = RANK_COLORS[player.rank]
  const rankVar = rankVarName(player.rank)
  const keyStats = getKeyStats(player, events)
  // Real totals from the match log (filtered to fixtures the player
  // actually played). Pre-tournament: both render as 0.
  const played = events.filter((e) => e.minutesPlayed > 0)
  const totalPoints = played.reduce((s, e) => s + e.totalPoints, 0)
  // Newest matchday first (API ordering); fall back to 0 if empty.
  const lastRound = played[0]?.totalPoints ?? 0
  // Captain projection — what the user would have earned by captaining
  // this card last round. Bonus is points * 0.5 (since the captain
  // multiplier is 1.5x = base + 50%). Hidden when there's no last
  // round to project from.
  const captainProjection = lastRound > 0 ? lastRound * 0.5 : null
  // Per-card-instance narrative stamps (TeamFooty signature) — captain
  // picks, MOTM awards, best single-round earned while this owner held
  // the card. See ROADMAP.md "card-as-ledger".
  const stamps = getCardStamps(card)

  return (
    <div className="space-y-3">
      <HeaderBand card={card} />

      {/* Attribute radar — visual companion to the FIFA-card bottom band,
          renders the 6 PAC/SHO/PAS/DRI/DEF/PHY values (or DIV/HAN/etc
          for GKs) as a hexagonal polygon so player profiles read as
          shapes at a glance. */}
      <AttributeRadar player={player} />

      <div className="bg-background rounded-md p-4 space-y-4">
        <p className={cn("mono text-[10px] tracking-widest uppercase font-semibold opacity-80", rank.text)}>
          Key stats · season
        </p>
        <div className="space-y-2.5">
          {keyStats.map((s) => (
            <div key={s.label} className="flex items-baseline gap-2">
              <span className="text-foreground/85 text-sm">{s.label}</span>
              <span className="flex-1 border-b border-dotted border-card-border -translate-y-[3px]" />
              <span className={cn("serif tab text-2xl leading-none", rank.text)}>{s.value}</span>
            </div>
          ))}
        </div>

        <div
          className="h-px"
          style={{
            background: `linear-gradient(90deg, transparent 0%, var(${rankVar}) 50%, transparent 100%)`,
            opacity: 0.35,
          }}
        />

        {/* Total / Last round — Anton tabular numerals via .serif. */}
        <div className="flex items-baseline justify-between">
          <div>
            <p className="mono text-[10px] text-muted tracking-widest uppercase">Total points</p>
            <p className="serif tab text-4xl leading-none text-foreground mt-1">{totalPoints}</p>
          </div>
          <div className="text-right">
            <p className="mono text-[10px] text-muted tracking-widest uppercase">Last round</p>
            <p className={cn("serif tab text-4xl leading-none mt-1", rank.text)}>+{lastRound}</p>
          </div>
        </div>

        {/* Captain projection — what would have been earned by captaining
            this card last round. Fantasy players obsess over this
            decision; making it explicit pre-empts the "what if" question.
            Hidden until there's a last round to project from. */}
        {captainProjection != null && (
          <p className="mono text-[10px] text-muted/80 tracking-widest uppercase text-center pt-1">
            If captained last round:
            <span className={cn("ml-1.5 tab text-foreground/90 font-semibold", rank.text)}>
              +{captainProjection.toFixed(1)} pts
            </span>
            <span className="text-muted/60 ml-1.5">(×1.5)</span>
          </p>
        )}
      </div>

      {/* This card — per-instance ledger (TeamFooty signature).
          Captain picks, MOTM awards, best single-round earned while
          this owner held the card. Empty pre-tournament; the
          scoring pipeline writes these columns starting Matchday 1
          (see migration 038). */}
      <div className="bg-background rounded-md p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <p className={cn("mono text-[10px] tracking-widest uppercase font-semibold opacity-80", rank.text)}>
            This card
          </p>
          {stamps.qualifiedToKnockouts && (
            <span
              className={cn("mono text-[9px] tracking-widest uppercase font-semibold px-1.5 py-0.5 rounded", rank.text)}
              style={{ background: "color-mix(in srgb, currentColor 12%, transparent)" }}
              title="This card was held when its team qualified for the knockouts."
            >
              Knockouts
            </span>
          )}
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-foreground/85 text-sm">Captained</span>
          <span className={cn("serif tab text-xl leading-none", stamps.captained > 0 ? rank.text : "text-muted/50")}>
            × {stamps.captained}
          </span>
        </div>
        {stamps.captainBonus > 0 && (
          <div className="flex items-baseline justify-between">
            <span className="text-foreground/65 text-xs">Captain bonus</span>
            <span className={cn("mono tab text-[12px] leading-none", rank.text)}>
              +{stamps.captainBonus.toFixed(1)} pts
            </span>
          </div>
        )}
        <div className="flex items-baseline justify-between">
          <span className="text-foreground/85 text-sm">Man of the Match</span>
          <span className={cn("serif tab text-xl leading-none", stamps.motm > 0 ? rank.text : "text-muted/50")}>
            × {stamps.motm}
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-foreground/85 text-sm">Best round</span>
          {stamps.bestRound != null ? (
            <span className={cn("serif tab text-xl leading-none", rank.text)}>
              +{stamps.bestRound}
              {stamps.bestRoundOpponent && (
                <span className="mono text-[10px] text-muted/70 tracking-widest uppercase ml-1.5">
                  vs {stamps.bestRoundOpponent}
                </span>
              )}
            </span>
          ) : (
            <span className="serif tab text-xl leading-none text-muted/50">—</span>
          )}
        </div>
      </div>
    </div>
  )
}

// Hexagonal radar for the 6 player attributes (PAC/SHO/PAS/DRI/DEF/PHY
// for outfield, DIV/HAN/KIC/REF/SPD/POS for GK). Hand-rolled SVG, no
// new dependency. Sits on the Stats slide so the FIFA-card bottom band
// gets a more visual companion.
//
// Concentric reference hexagons at 25/50/75/100 give a visual grid
// without needing axis labels for the value range. The filled
// polygon takes the rank tint at low alpha so it reads as "this
// player's shape" against the muted reference grid.
function AttributeRadar({ player }: { player: Player }) {
  const stats = getStatDisplay(player)
  const rank = RANK_COLORS[player.rank]
  const rankVar = rankVarName(player.rank)
  const cx = 90
  const cy = 86
  const maxR = 70
  const reference = [0.25, 0.5, 0.75, 1]

  // Vertex angles. Start at the top (12 o'clock) then go clockwise so
  // the order PAC, SHO, PAS, DRI, DEF, PHY reads naturally.
  function vertex(i: number, r: number): [number, number] {
    const angle = -Math.PI / 2 + (Math.PI * 2 * i) / 6
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]
  }

  function hexPoints(scale: number): string {
    return Array.from({ length: 6 }, (_, i) => vertex(i, maxR * scale).join(",")).join(" ")
  }

  const valuePoints = stats
    .map((s, i) => vertex(i, maxR * (s.value / 99)).join(","))
    .join(" ")

  return (
    <div className="bg-background rounded-md p-4">
      <p className={cn("mono text-[10px] tracking-widest uppercase font-semibold opacity-80 mb-3", rank.text)}>
        Attributes
      </p>
      <div className="flex justify-center">
        <svg width="180" height="180" viewBox="0 0 180 180" aria-hidden>
          {/* Reference hexagons. Outermost is the strongest stroke;
              inner ones fade so the grid recedes behind the value
              polygon. */}
          {reference.map((s, i) => (
            <polygon
              key={i}
              points={hexPoints(s)}
              fill="none"
              stroke="currentColor"
              strokeWidth={i === reference.length - 1 ? 1 : 0.5}
              className="text-muted/30"
            />
          ))}
          {/* Spokes — light radial lines from center to each vertex. */}
          {Array.from({ length: 6 }, (_, i) => {
            const [x, y] = vertex(i, maxR)
            return (
              <line
                key={i}
                x1={cx} y1={cy} x2={x} y2={y}
                stroke="currentColor" strokeWidth={0.4}
                className="text-muted/25"
              />
            )
          })}
          {/* Value polygon — rank-tinted fill + stroke. */}
          <polygon
            points={valuePoints}
            fill={`color-mix(in srgb, var(${rankVar}) 35%, transparent)`}
            stroke={`var(${rankVar})`}
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
          {/* Value dots at each vertex — anchor the polygon corners
              and make the per-stat value visible at a glance. */}
          {stats.map((s, i) => {
            const [x, y] = vertex(i, maxR * (s.value / 99))
            return (
              <circle
                key={i}
                cx={x} cy={y} r={2}
                fill={`var(${rankVar})`}
              />
            )
          })}
          {/* Axis labels — positioned just outside the outer hexagon. */}
          {stats.map((s, i) => {
            const [x, y] = vertex(i, maxR + 14)
            return (
              <text
                key={i}
                x={x} y={y}
                textAnchor="middle"
                dominantBaseline="middle"
                className="font-mono fill-muted"
                style={{ fontSize: 9, letterSpacing: "0.06em" }}
              >
                {s.label}
              </text>
            )
          })}
        </svg>
      </div>
      {/* Numeric readout under the chart — the radar gives shape, the
          numbers give precision. */}
      <div className="grid grid-cols-6 gap-1 mt-2">
        {stats.map((s) => (
          <div key={s.label} className="text-center" title={s.fullName}>
            <p className="mono text-[8px] text-muted/70 tracking-widest">{s.label}</p>
            <p className={cn("serif tab text-base leading-none mt-0.5", rank.text)}>{s.value}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

// Per-card narrative stamps, sourced from the persistent ledger columns
// on `player_cards` (migration 038). Empty pre-tournament; the scoring
// pipeline writes them as matches finish. We pull off the card row
// rather than recomputing — keeps the modal cheap to render and the
// numbers consistent with what the rest of the app would display.
interface CardStamps {
  captained: number
  captainBonus: number
  motm: number
  bestRound: number | null
  bestRoundOpponent: string | null
  qualifiedToKnockouts: boolean
}

function getCardStamps(card: PlayerCard): CardStamps {
  return {
    captained: card.captainedCount ?? 0,
    captainBonus: card.captainBonusPoints == null ? 0 : Number(card.captainBonusPoints),
    motm: card.motmCount ?? 0,
    bestRound: card.bestRoundPoints == null ? null : Number(card.bestRoundPoints),
    bestRoundOpponent: card.bestRoundOpponent ?? null,
    qualifiedToKnockouts: !!card.qualifiedToKnockoutsAt,
  }
}

// ---------------- Slide: Match Log (last — drill-down detail) ----------------
// HeaderBand → 3-cell season summary (matches / total pts / avg rating)
// → per-match table (matchday · opponent · G · A · rating · pts).
// All seven WC matches in one place; the per-event rating is what
// distinguishes a points-leader from a true performer.

function MatchLogSlide({
  card, events, loading,
}: {
  card: PlayerCard
  events: MatchLogEvent[]
  loading: boolean
}) {
  const { player } = card
  const rank = RANK_COLORS[player.rank]
  // Filter out matches the player didn't appear in — `match_scores` rows
  // are seeded for ~12 players per side, so backups have lots of
  // 0-minute / 0-point rows that would clutter the log. Stage label still
  // signals that knockout matches happened even if this player sat them
  // out; for that we surface the kept events as the canonical list.
  const played = events.filter((e) => e.minutesPlayed > 0)
  const totalPts = played.reduce((s, e) => s + e.totalPoints, 0)
  const avgRating = played.length > 0
    ? played.reduce((s, e) => s + e.rating, 0) / played.length
    : 0

  return (
    <div className="space-y-3">
      <HeaderBand card={card} />

      {/* Season summary trio. Total pts + avg rtg blank out at "—" until
          the player has at least one appearance. */}
      <div className="grid grid-cols-3 border border-card-border bg-background">
        {[
          { l: "Matches",   v: String(played.length),                                         accent: false },
          { l: "Total pts", v: played.length > 0 ? totalPts.toLocaleString() : "—",          accent: true  },
          { l: "Avg rtg",   v: played.length > 0 ? avgRating.toFixed(1) : "—",               accent: false },
        ].map((c, i) => (
          <div
            key={c.l}
            className="px-2 py-3 text-center"
            style={{ borderRight: i < 2 ? "1px solid var(--border-subtle)" : "none" }}
          >
            <div className="mono uppercase text-[9px] text-muted tracking-[0.14em]">{c.l}</div>
            <div className={cn("serif tab text-[22px] leading-none mt-1", c.accent ? rank.text : "text-foreground")}>
              {c.v}
            </div>
          </div>
        ))}
      </div>

      {/* Empty state — pre-tournament or player hasn't played yet.
          Honest about the gap rather than rendering a hash-seeded stand-in. */}
      {played.length === 0 ? (
        <div className="bg-background border border-card-border px-4 py-8 text-center">
          <p className="text-muted text-sm">
            {loading ? "Loading match log…" : "No matches played yet."}
          </p>
          <p className="mono text-[9px] text-muted/70 tracking-widest uppercase mt-2">
            Updates after each fixture
          </p>
        </div>
      ) : (
        <div className="bg-background border border-card-border">
          {/* Match log table. Newest matchday first. Header row sits on a
              slightly raised surface so the body rows read as data, not
              like a stack of equals. Rating column tints performances
              ≥ 8.0 with the rank colour so the "performer" matches stand
              out from the average ones. */}
          <div
            className="grid items-center px-3 py-2 gap-2 bg-surface-elevated border-b border-card-border"
            style={{ gridTemplateColumns: "44px 1fr 24px 24px 36px 36px" }}
          >
            {["MD", "Opp", "G", "A", "Rtg", "Pts"].map((h, i) => (
              <span
                key={h}
                className={cn("mono uppercase text-[9px] text-muted tracking-[0.14em] font-bold", i >= 2 && "text-right")}
                title={h === "Rtg" ? "Estimated rating — derived from goals, assists, clean sheets, MOTM and cards. Real provider rating lands when paid match-data API is wired." : undefined}
              >
                {h}
              </span>
            ))}
          </div>
          {played.map((e, i) => (
            <div
              key={e.matchId}
              className="grid items-center px-3 py-2.5 gap-2"
              style={{
                gridTemplateColumns: "44px 1fr 24px 24px 36px 36px",
                borderBottom: i < played.length - 1 ? "1px solid var(--border-subtle)" : "none",
              }}
            >
              <span className="mono text-[11px] text-text-secondary font-bold tracking-[0.06em]">
                {matchdayLabel(e.matchday)}
              </span>
              <span className="mono uppercase text-[10px] text-muted tracking-[0.1em] truncate">
                {e.opponentTla ? `vs ${e.opponentTla}` : "—"}
              </span>
              <span className="mono tab text-[11px] font-bold text-foreground text-right">{e.goals}</span>
              <span className="mono tab text-[11px] font-bold text-foreground text-right">{e.assists}</span>
              <span className={cn("serif tab text-[14px] text-right", e.rating >= 8 ? rank.text : "text-foreground")}>
                {e.rating.toFixed(1)}
              </span>
              <span className={cn("serif tab text-[14px] text-right", rank.text)}>
                {e.totalPoints}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------- Slide: Market ----------------
// Compact header band + editorial floor + top offer + offer list +
// list/buy/offer actions. Merges the old Details + Offers into one.

function MarketSlide({
  card, isOwned, floorPrice, listingCount, topOffer, offers, myOffer, myListing,
  listPrice, setListPrice, listDuration, setListDuration,
  offerAmount, setOfferAmount, offerDuration, setOfferDuration,
  processing, loadingData,
  onList, onUpdatePrice, onCancelListing, onBuyFloor,
  onMakeOrUpdate, onCancelMine, onAcceptOffer,
}: {
  card: PlayerCard
  isOwned: boolean
  floorPrice: number | null
  listingCount: number
  topOffer: number | null
  offers: OpenOffer[]
  myOffer: OpenOffer | undefined
  myListing: ListingData | undefined
  listPrice: string
  setListPrice: (s: string) => void
  listDuration: number | null
  setListDuration: (d: number | null) => void
  offerAmount: string
  setOfferAmount: (s: string) => void
  offerDuration: number | null
  setOfferDuration: (d: number | null) => void
  processing: boolean
  loadingData: boolean
  onList: () => void
  onUpdatePrice: () => void
  onCancelListing: () => void
  onBuyFloor: () => void
  onMakeOrUpdate: () => void
  onCancelMine: () => void
  onAcceptOffer: (oo: OpenOffer) => void
}) {
  const sortedOffers = [...offers].sort((a, b) => Number(b.price_per_card) - Number(a.price_per_card))
  const topOfferObj = sortedOffers[0]

  // Primary action form is collapsed by default. Tapping the action
  // button expands it inline; the slide body scrolls to reveal the
  // input + duration picker + submit row.
  // Non-owner's Make-offer form is collapsed by default; owners see
  // the listing form flat (see render below for why).
  const [expanded, setExpanded] = useState<null | "offer">(null)

  return (
    <div className="space-y-3">
      <HeaderBand card={card} />

      {/* Compact price summary — two rows, Floor / Top Offer.
          Top-offer row surfaces an inline Accept for owners so they
          can accept the best bid without expanding anything else. */}
      <div className="bg-background rounded-xl divide-y divide-card-border/60">
        <PriceRow
          label="Floor price"
          value={loadingData ? null : floorPrice}
          caption={floorPrice != null ? `${listingCount} active` : null}
        />
        <PriceRow
          label="Top offer"
          value={loadingData ? null : topOffer}
          tone="primary"
          caption={topOffer != null ? `${sortedOffers.length} standing` : null}
          action={
            isOwned && topOfferObj ? (
              <Button
                size="sm"
                onClick={() => onAcceptOffer(topOfferObj)}
                disabled={processing}
              >
                Accept
              </Button>
            ) : null
          }
        />
      </div>

      {/* Owner: unrealized P&L line. Sits above the listing chip so the
          owner sees their position before they decide to (re)list.
          Pack-sourced and barter-sourced cards have no acquisition
          price recorded, so we fall back to a neutral "sourced" tag.
          Cash purchases display delta vs current floor when available. */}
      {isOwned && (
        <PnLRow
          acquisitionPrice={card.acquisitionPrice ?? null}
          floorPrice={floorPrice}
        />
      )}

      {/* Owner: current listing chip (only when listed). */}
      {isOwned && myListing && (
        <div className="bg-primary/10 border border-primary/20 rounded-xl p-3 flex items-center justify-between">
          <div>
            <p className="mono text-[10px] text-primary tracking-widest uppercase">Currently listed</p>
            <div className="flex items-baseline gap-1 mt-0.5">
              <span className="serif text-base text-primary/70">$</span>
              <span className="serif tab text-2xl leading-none text-foreground font-normal">
                {myListing.price.toFixed(2)}
              </span>
            </div>
            {myListing.listExpiresAt && (
              <p className="mono text-[9px] text-muted tracking-wide mt-1">{formatRelativeExpiry(myListing.listExpiresAt)}</p>
            )}
          </div>
        </div>
      )}

      {/* Primary action — single collapsible button. Non-owners with
          an available floor also get a Buy-now primary above. */}
      {!isOwned && floorPrice != null && (
        <Button className="w-full" onClick={onBuyFloor} disabled={processing}>
          {processing ? "Processing…" : `Buy now · $${floorPrice.toFixed(2)}`}
        </Button>
      )}

      {/* Owner action: flat, always visible. They're here to manage
          the listing; hiding the form behind a toggle adds an extra
          tap and leaves slide 3 with awkward whitespace.
          Non-owner stays collapsed (browsing-first — don't push the
          offer form on someone who might just be checking the price). */}
      {isOwned ? (
        <div className="space-y-3">
          <p className="mono text-[10px] text-muted tracking-widest uppercase">
            {card.isListed ? "Edit listing" : "List for sale"}
          </p>
          <div>
            <label htmlFor="composite-list-price" className="text-muted text-xs block mb-1">
              {card.isListed ? "New price (USD)" : "Price (USD)"}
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
              <Button
                className="flex-1"
                onClick={onUpdatePrice}
                disabled={processing || !listPrice}
              >
                {processing ? "…" : "Update listing"}
              </Button>
              <Button
                variant="outline"
                className="flex-1"
                onClick={onCancelListing}
                disabled={processing}
              >
                Cancel listing
              </Button>
            </div>
          ) : (
            <Button
              className="w-full"
              onClick={onList}
              disabled={processing || !listPrice}
            >
              {processing ? "…" : "List for sale"}
            </Button>
          )}
        </div>
      ) : (
        <CollapsibleAction
          label={myOffer ? `Your offer: $${Number(myOffer.price_per_card).toFixed(2)} · Edit` : "Make offer"}
          open={expanded === "offer"}
          onToggle={() => setExpanded(expanded === "offer" ? null : "offer")}
        >
          <div className="space-y-3 pt-3">
            <div>
              <label htmlFor="composite-offer-amount" className="text-muted text-xs block mb-1">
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
                <Button
                  className="flex-1"
                  onClick={onMakeOrUpdate}
                  disabled={processing || !offerAmount}
                >
                  {processing ? "…" : "Update offer"}
                </Button>
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={onCancelMine}
                  disabled={processing}
                >
                  Cancel offer
                </Button>
              </div>
            ) : (
              <Button
                className="w-full"
                onClick={onMakeOrUpdate}
                disabled={processing || !offerAmount}
              >
                {processing ? "Sending…" : "Make offer"}
              </Button>
            )}
          </div>
        </CollapsibleAction>
      )}
    </div>
  )
}

// Compact Floor / Top Offer row — the market slide's centrepiece. The
// `action` slot lets the owner accept the top offer inline (the v2
// sketch — accept sits next to the top-offer value, not in a sheet). */
function PriceRow({
  label, value, caption, action, tone = "foreground",
}: {
  label: string
  value: number | null
  caption?: string | null
  action?: React.ReactNode
  tone?: "foreground" | "primary"
}) {
  const toneClass = tone === "primary" ? "text-primary" : "text-foreground"
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="mono text-[10px] text-muted tracking-widest uppercase">{label}</p>
        {value != null ? (
          <div className="flex items-baseline gap-1 mt-0.5">
            <span className="serif text-base text-muted">$</span>
            <span className={cn("serif tab text-3xl leading-none", toneClass)}>
              {value.toFixed(2)}
            </span>
          </div>
        ) : (
          <p className="serif tab text-2xl text-muted/50 mt-0.5">—</p>
        )}
        {caption && (
          <p className="mono text-[9px] text-muted/80 tracking-wider mt-1">{caption}</p>
        )}
      </div>
      {action}
    </div>
  )
}

// Unrealized-P&L line, owner-only. Pack-sourced and barter-sourced
// cards have no recorded buy price, so we render a neutral "sourced"
// tag rather than fabricating a delta. Cash purchases compute against
// the current player floor when one exists; absent a floor we hold
// back the comparison until liquidity shows up.
function PnLRow({
  acquisitionPrice, floorPrice,
}: {
  acquisitionPrice: number | null
  floorPrice: number | null
}) {
  const hasBuy = acquisitionPrice != null && acquisitionPrice > 0

  if (!hasBuy) {
    return (
      <div className="flex items-center justify-between bg-background rounded-lg px-4 py-2.5">
        <span className="mono text-[10px] text-muted tracking-widest uppercase">Sourced</span>
        <span className="mono text-[10px] text-muted/70 tracking-wider">
          {floorPrice != null ? `Floor $${floorPrice.toFixed(2)}` : "No floor yet"}
        </span>
      </div>
    )
  }

  const buy = acquisitionPrice as number
  if (floorPrice == null) {
    return (
      <div className="flex items-center justify-between bg-background rounded-lg px-4 py-2.5">
        <span className="mono text-[10px] text-muted tracking-widest uppercase">Bought</span>
        <span className="mono tab text-[12px] text-foreground">
          ${buy.toFixed(2)} <span className="text-muted/60 ml-1">· no floor yet</span>
        </span>
      </div>
    )
  }

  const delta = floorPrice - buy
  const pct = (delta / buy) * 100
  const positive = delta >= 0
  return (
    <div className="flex items-center justify-between bg-background rounded-lg px-4 py-2.5">
      <span className="mono text-[10px] text-muted tracking-widest uppercase">Bought · floor</span>
      <span className="mono tab text-[12px] text-foreground">
        ${buy.toFixed(2)} · ${floorPrice.toFixed(2)}
        <span className={cn("ml-2", positive ? "text-emerald-400" : "text-rose-400")}>
          {positive ? "+" : ""}${Math.abs(delta).toFixed(2)} ({positive ? "+" : ""}{pct.toFixed(0)}%)
        </span>
      </span>
    </div>
  )
}

// Collapsed action row — full-width pressable with a ▾ indicator that
// flips on expand. Children (the form) render directly below at the
// same indent when open.
function CollapsibleAction({
  label, open, onToggle, children,
}: {
  label: string
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={cn(
          "w-full flex items-center justify-between gap-2 px-4 py-3 rounded-xl border text-left transition-colors",
          open
            ? "bg-primary/10 border-primary/40 text-foreground"
            : "bg-background border-card-border text-foreground hover:border-primary/50",
        )}
      >
        <span className="text-sm font-semibold">{label}</span>
        <span
          className={cn(
            "text-muted transition-transform",
            open ? "rotate-180" : "rotate-0",
          )}
          aria-hidden
        >
          ▾
        </span>
      </button>
      {open && children}
    </div>
  )
}

// ---------------- Slide: Barter (nested mini-swipe) ----------------

function BarterSlide({
  card, isOwned, userId, userCards, barterOffers, loadingData, processing,
  onAccept, onNegotiateExternal, onCreateBarter,
}: {
  card: PlayerCard
  isOwned: boolean
  userId: string | null
  userCards: PlayerCard[]
  barterOffers: BarterOffer[]
  loadingData: boolean
  processing: boolean
  onAccept: (bo: BarterOffer) => void
  onNegotiateExternal: () => void
  onCreateBarter: (offeredCardIds: string[]) => void | Promise<void>
}) {
  const [idx, setIdx] = useState(0)
  // Non-owner toggles into "build" mode to propose a new barter inline.
  // Counter/Negotiate flows still open the full marketplace thread.
  const [mode, setMode] = useState<"view" | "build">("view")
  const containerRef = useRef<HTMLDivElement>(null)
  const safeIdx = barterOffers.length > 0 ? Math.min(idx, barterOffers.length - 1) : 0

  if (loadingData) {
    return (
      <div className="space-y-3">
        <HeaderBand card={card} />
        <p className="text-muted text-sm text-center py-6">Loading barters…</p>
      </div>
    )
  }

  // Builder mode — inline composer. Only non-owners ever enter this.
  if (mode === "build") {
    return (
      <div className="space-y-3">
        <HeaderBand card={card} />
        <BarterBuilder
          targetPlayer={card.player}
          userCards={userCards}
          processing={processing}
          submitLabel="Post barter"
          onCancel={() => setMode("view")}
          onSubmit={async (ids) => {
            await onCreateBarter(ids)
            setMode("view")
          }}
        />
      </div>
    )
  }

  if (barterOffers.length === 0) {
    // Empty panel fills the whole slide below the HeaderBand. Non-owners
    // get a Propose CTA pinned to the bottom; tapping enters builder mode.
    return (
      <div className="flex flex-col h-full space-y-3" ref={containerRef}>
        <HeaderBand card={card} />
        <div className="flex-1 bg-background rounded-xl p-5 flex flex-col">
          <div className="flex-1 flex items-center justify-center text-center">
            <p className="text-muted text-sm max-w-[22ch]">
              {isOwned
                ? "No barter offers on this player yet."
                : `No barter proposals for ${card.player.shortName}.`}
            </p>
          </div>
          {!isOwned && (
            <Button className="w-full" onClick={() => setMode("build")}>
              Propose a barter
            </Button>
          )}
        </div>
      </div>
    )
  }

  const offer = barterOffers[safeIdx]
  const isMine = offer.proposer_id === userId

  return (
    <div className="space-y-3" ref={containerRef}>
      <HeaderBand card={card} />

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
          <div className="mono text-[10px] text-muted tracking-widest">
            {safeIdx + 1} / {barterOffers.length} OFFERS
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

      {/* Trade equation — YOURS ↔ offered, balance meter below. */}
      <BarterTradeEquation card={card} offer={offer} isMine={isMine} />

      <div className="mono text-[10px] text-muted tracking-widest uppercase text-center">
        {isMine ? "Your offer" : `From ${offer.proposerName || "anon"}`}
        {offer.counter_status === "pending" && <span className="text-amber-400 ml-2">· counter pending</span>}
      </div>

      {/* Action row */}
      {isMine ? (
        <Button variant="outline" className="w-full" onClick={onNegotiateExternal}>
          View / Edit in Marketplace
        </Button>
      ) : isOwned ? (
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onNegotiateExternal}>
            Negotiate
          </Button>
          <Button className="flex-1" onClick={() => onAccept(offer)} disabled={processing}>
            Accept barter
          </Button>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onNegotiateExternal}>
            Counter
          </Button>
          <Button className="flex-1" onClick={() => setMode("build")}>
            Offer a barter
          </Button>
        </div>
      )}
    </div>
  )
}
