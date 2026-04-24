"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { motion, AnimatePresence, type PanInfo } from "framer-motion"
import { type Player, type PlayerCard, RANK_LABELS, RANK_COLORS } from "@/types"
import { PlayerCardComponent } from "./player-card"
import { Button } from "./button"
import { DurationPicker } from "./duration-picker"
import { cn, formatRelativeExpiry, MARKETPLACE_FEE_RATE } from "@/lib/utils"
import { getPlayerBio } from "@/data/player-bios"
import { getPlayerMeta } from "@/data/player-meta"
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
 * Swipable 4-slide composite modal for card interactions outside the
 * marketplace (Profile collection, Dashboard, Home/Trending, notifications).
 *
 * Slides (mirrors the v2 composite design):
 *   0 Face   — the full card, bio meta (age/height/foot/kit), story + fun fact
 *   1 Stats  — compact header band, position-aware dot-leader stats, last-6 sparkline
 *   2 Market — compact header band, editorial floor + top offer, offer list, list/buy/offer actions
 *   3 Barter — compact header band, YOURS↔offered trade equation, balance meter, accept/propose
 *
 * The full PlayerCard renders only on slide 0; slides 1-3 use a compact
 * HeaderBand (rating · name · pos/rank) so the identity stays visible
 * without repeating the full artwork.
 *
 * Marketplace keeps its focused tab-specific modals — this component is the
 * "do-everything-inline" entry point for any card click elsewhere in the app.
 */
const SLIDES = ["face", "stats", "market", "barter"] as const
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
          width: "min(420px, calc(100vw - 24px))",
          height: "min(720px, calc(100vh - 48px))",
        }}
        className="bg-card border border-card-border rounded-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Slide pager — 1 / 4 · SECTION in mono, matches the v2 design top strip. */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3 shrink-0">
          <span className="mono text-[10px] text-muted tracking-widest uppercase">
            {slideIdx + 1} / {SLIDES.length} · {SLIDES[slideIdx]}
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
            the PlayerCard, stats, buttons — flip the slide. */}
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
              dragSnapToOrigin
              dragElastic={0.2}
              dragConstraints={{ left: 0, right: 0 }}
              onDragEnd={(_e, info: PanInfo) => {
                if (info.offset.x < -60 && slideIdx < SLIDES.length - 1) paginate(1)
                else if (info.offset.x > 60 && slideIdx > 0) paginate(-1)
              }}
              className="h-full"
            >
              <div className="h-full overflow-y-auto px-6 pb-5 overscroll-contain">
              {SLIDES[slideIdx] === "face" && <FaceSlide card={card} />}
              {SLIDES[slideIdx] === "stats" && <StatsSlide card={card} />}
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
                  offerEditMode={offerEditMode}
                  setOfferEditMode={setOfferEditMode}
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
                  barterOffers={barterOffers}
                  loadingData={loadingData}
                  processing={processing}
                  onAccept={handleAcceptBarter}
                  onMakeOrNegotiate={handleOpenCreateBarter}
                />
              )}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}

// ---------------- Editorial primitives (ported from design v2) ----------------

// Position-aware season stats. Values are seeded pseudo-random for
// Season Zero; the API is the same once football-data.org feeds land,
// so the call-site doesn't change.
function getKeyStats(player: Player): { label: string; value: string | number }[] {
  const seed = (player.rating + player.name.length * 7) % 20
  switch (player.position) {
    case "FWD":
      return [
        { label: "Goals",           value: 10 + (seed % 9) },
        { label: "Assists",         value: 4 + (seed % 6) },
        { label: "Chances created", value: 22 + (seed % 14) },
      ]
    case "MID":
      return [
        { label: "Assists",         value: 7 + (seed % 7) },
        { label: "Chances created", value: 26 + (seed % 18) },
        { label: "Pass completion", value: `${80 + (seed % 14)}%` },
      ]
    case "DEF":
      return [
        { label: "Clean sheets",      value: 6 + (seed % 5) },
        { label: "Defensive actions", value: 42 + (seed % 20) },
        { label: "Goals + Assists",   value: 1 + (seed % 4) },
      ]
    case "GK":
      return [
        { label: "Clean sheets",   value: 7 + (seed % 6) },
        { label: "Saves",          value: 48 + (seed % 18) },
        { label: "Goals conceded", value: 8 + (seed % 7) },
      ]
  }
}

// 6-bar last-rounds sparkline. Values are seeded; last bar is the most
// recent round, painted in the rank accent.
function getSparkBars(player: Player): number[] {
  const seed = player.id.charCodeAt(player.id.length - 1) + player.rating
  const bars = []
  for (let i = 0; i < 6; i++) {
    const raw = Math.sin((seed + i * 13) * 0.37) * 0.5 + 0.5
    bars.push(0.28 + raw * 0.7)
  }
  return bars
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

// Story block — short bio only. Fun facts removed for launch; can be
// reintroduced later without touching this component (the data already
// lives in player-bios.ts).
function StoryBlock({ card }: { card: PlayerCard }) {
  const entry = getPlayerBio(card.player.id)
  if (!entry) return null
  return (
    <div className="bg-background rounded-xl p-4">
      <p className="mono text-[10px] text-muted tracking-widest uppercase mb-2">Story</p>
      <p className="text-foreground/90 text-[13px] leading-relaxed">{entry.bio}</p>
    </div>
  )
}

// Editorial price block — big italic serif numeral with a small "$",
// optional trend chip, and a muted caption line. Used for floor + top
// offer on the Details slide.
function EditorialPrice({
  label, value, caption, trend, tone = "foreground",
}: {
  label: string
  value: number | null
  caption?: string | null
  trend?: { delta: number } | null
  tone?: "foreground" | "primary"
}) {
  const toneClass = tone === "primary" ? "text-primary" : "text-foreground"
  return (
    <div>
      <p className="mono text-[10px] text-muted tracking-widest uppercase">{label}</p>
      {value != null ? (
        <div className="flex items-baseline gap-1 mt-0.5">
          <span className="serif text-lg text-muted">$</span>
          <span className={cn("serif tab text-4xl leading-none font-normal", toneClass)}>
            {value.toFixed(2)}
          </span>
          {trend && (
            <span
              className={cn(
                "mono text-[11px] font-semibold ml-2",
                trend.delta >= 0 ? "text-emerald-400" : "text-rose-400",
              )}
            >
              {trend.delta >= 0 ? "↑" : "↓"} {Math.abs(trend.delta).toFixed(1)}%
            </span>
          )}
        </div>
      ) : (
        <p className="serif tab text-3xl text-muted/60 italic mt-0.5">—</p>
      )}
      {caption && (
        <p className="mono text-[10px] text-muted/80 tracking-wider mt-1.5">{caption}</p>
      )}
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

  const yoursWeight = card.player.rating * 12
  // Diminishing-bulk factor — two 88-rated cards together weigh a bit
  // less per card than one 88 on its own.
  const factor = offeredCount > 0 ? 12 / Math.pow(offeredCount, 0.8) : 0
  const offeredWeight = offered.reduce((s, c) => s + c.rating, 0) * factor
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

// ---------------- Slide 1: Face ----------------
// Full card + Age/Height/Foot/Kit meta strip + Story/fun-fact.
// Nothing else — stats, market, barter all live on later slides.

function FaceSlide({ card }: { card: PlayerCard }) {
  const { player } = card
  const rank = RANK_COLORS[player.rank]
  return (
    <div className="space-y-3">
      {/* The card itself — keeps the existing PlayerCard surface with
          its placeholder silhouette + attribute bars. `md` sizing keeps
          it prominent without dominating the fixed modal height. */}
      <div className="flex flex-col items-center gap-3">
        <PlayerCardComponent player={player} card={card} size="md" />
        <div className="text-center">
          <h3 className="text-foreground font-semibold text-lg leading-tight">{player.name}</h3>
          <p className="mono text-[10px] text-muted tracking-widest uppercase mt-1">
            {player.position} · {player.nationality} · <span className={rank.text}>{RANK_LABELS[player.rank]}</span>
          </p>
        </div>
      </div>

      {/* Age / Height / Foot / Kit — before the bio, per spec. */}
      <FaceMetaStrip card={card} />

      {/* Bio + fun fact — only renders for seeded players; absent
          otherwise so the slide collapses cleanly. */}
      <StoryBlock card={card} />
    </div>
  )
}

// ---------------- Slide 2: Stats ----------------
// Compact header band + position-aware dot-leader stats + Total
// Points / Last Round + LAST 6 sparkline. No full card here.

function StatsSlide({ card }: { card: PlayerCard }) {
  const { player } = card
  const rank = RANK_COLORS[player.rank]
  const rankVar = rankVarName(player.rank)
  const keyStats = getKeyStats(player)
  const bars = getSparkBars(player)
  // Indicative totals — swap in real scoring once per-card matchday
  // points are wired through.
  const totalPoints = Math.max(0, Math.round(player.rating * 3 - 5))
  const lastRound = Math.max(0, Math.round(player.rating / 2.6))

  return (
    <div className="space-y-3">
      <HeaderBand card={card} />

      <div className="bg-background rounded-xl p-4 space-y-4">
        <p className={cn("mono text-[10px] tracking-widest uppercase font-semibold opacity-80", rank.text)}>
          Key stats · season
        </p>

        {/* Dot-leader rows — editorial scorecard layout */}
        <div className="space-y-2.5">
          {keyStats.map((s) => (
            <div key={s.label} className="flex items-baseline gap-2">
              <span className="text-foreground/85 text-sm">{s.label}</span>
              <span className="flex-1 border-b border-dotted border-card-border -translate-y-[3px]" />
              <span className={cn("serif tab text-2xl leading-none", rank.text)}>{s.value}</span>
            </div>
          ))}
        </div>

        {/* Gilt divider */}
        <div className="h-px" style={{
          background: `linear-gradient(90deg, transparent 0%, var(${rankVar}) 50%, transparent 100%)`,
          opacity: 0.35,
        }} />

        {/* Total / Last round — editorial numerals */}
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

        {/* Last 6 sparkline */}
        <div className="flex items-end gap-1 h-7">
          {bars.map((v, i) => (
            <div
              key={i}
              className="flex-1 rounded-sm"
              style={{
                height: `${v * 100}%`,
                background: `var(${rankVar})`,
                opacity: i === bars.length - 1 ? 0.95 : 0.35,
              }}
            />
          ))}
          <span className="mono text-[9px] text-muted tracking-widest ml-1.5 self-center">LAST 6</span>
        </div>
      </div>
    </div>
  )
}

// ---------------- Slide 3: Market ----------------
// Compact header band + editorial floor + top offer + offer list +
// list/buy/offer actions. Merges the old Details + Offers into one.

function MarketSlide({
  card, isOwned, floorPrice, listingCount, topOffer, offers, myOffer, myListing,
  listPrice, setListPrice, listDuration, setListDuration,
  offerAmount, setOfferAmount, offerDuration, setOfferDuration,
  offerEditMode, setOfferEditMode,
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
  offerEditMode: boolean
  setOfferEditMode: (b: boolean) => void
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
  const rankVar = rankVarName(card.player.rank)
  return (
    <div className="space-y-3">
      <HeaderBand card={card} />

      {/* Editorial price block — floor + spark divider + top offer. */}
      <div className="bg-background rounded-xl p-4 space-y-4">
        <p className="mono text-[10px] text-muted tracking-widest uppercase">Market · live</p>

        <EditorialPrice
          label="Floor price"
          value={loadingData ? null : floorPrice}
          caption={floorPrice != null ? `${listingCount} active listing${listingCount === 1 ? "" : "s"}` : null}
        />

        {/* Spark-divider — gives the two prices a broadcast feel. */}
        <div className="flex items-center gap-2 -my-1">
          <div className="flex-1 h-px" style={{ background: `var(${rankVar})`, opacity: 0.22 }} />
          <svg width="54" height="18" viewBox="0 0 54 18" aria-hidden style={{ color: `var(${rankVar})`, opacity: 0.8 }}>
            <polyline points="0,13 9,9 18,11 27,6 36,8 45,3 54,5"
              fill="none" stroke="currentColor" strokeWidth="1.2"
              strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div className="flex-1 h-px" style={{ background: `var(${rankVar})`, opacity: 0.22 }} />
        </div>

        <EditorialPrice
          label="Top offer"
          value={loadingData ? null : topOffer}
          tone="primary"
          caption={topOffer != null ? `${sortedOffers.length} standing` : null}
        />
      </div>

      {/* Offer list — compact, visible when any exist. */}
      {sortedOffers.length > 0 && (
        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
          {sortedOffers.map((oo) => {
            const mine = oo.buyer_id === myOffer?.buyer_id
            const price = Number(oo.price_per_card)
            const sellerNet = price * (1 - MARKETPLACE_FEE_RATE)
            return (
              <div
                key={oo.id}
                className={cn(
                  "bg-background rounded-lg px-3 py-2 flex items-center justify-between",
                  mine && "ring-1 ring-primary/40",
                )}
              >
                <div>
                  <p className="tab text-foreground font-semibold text-sm">${price.toFixed(2)}</p>
                  <p className="mono text-[10px] text-muted tracking-wide">
                    {mine ? "YOU" : oo.buyerName}
                    {isOwned && !mine && <> · NET ${sellerNet.toFixed(2)}</>}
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

      {/* Owner action block — list / update / cancel. */}
      {isOwned && (
        <div className="space-y-3">
          {myListing && (
            <div className="bg-primary/10 border border-primary/20 rounded-xl p-4 text-center">
              <p className="mono text-[10px] text-primary tracking-widest uppercase">Currently listed</p>
              <div className="flex items-baseline justify-center gap-1 mt-1">
                <span className="serif text-lg text-primary/70">$</span>
                <span className="serif tab text-4xl leading-none text-foreground font-normal">
                  {myListing.price.toFixed(2)}
                </span>
              </div>
              {myListing.listExpiresAt && (
                <p className="mono text-[10px] text-muted tracking-wide mt-2">{formatRelativeExpiry(myListing.listExpiresAt)}</p>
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
      )}

      {/* Non-owner action block — buy at floor + make/edit offer. */}
      {!isOwned && (
        <div className="space-y-3">
          {floorPrice != null ? (
            <Button className="w-full" onClick={onBuyFloor} disabled={processing}>
              {processing ? "Processing…" : `Buy now · $${floorPrice.toFixed(2)}`}
            </Button>
          ) : (
            <p className="text-muted text-xs text-center py-2">No active listings for this player.</p>
          )}

          {myOffer && !offerEditMode && (
            <>
              <div className="bg-primary/10 border border-primary/20 rounded-xl p-4 text-center">
                <p className="mono text-[10px] text-primary tracking-widest uppercase">Your current offer</p>
                <div className="flex items-baseline justify-center gap-1 mt-1">
                  <span className="serif text-lg text-primary/70">$</span>
                  <span className="serif tab text-4xl leading-none text-foreground font-normal">
                    {Number(myOffer.price_per_card).toFixed(2)}
                  </span>
                </div>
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
                <Button variant="outline" className="w-full" onClick={onMakeOrUpdate} disabled={processing || !offerAmount}>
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

  if (loadingData) {
    return (
      <div className="space-y-3">
        <HeaderBand card={card} />
        <p className="text-muted text-sm text-center py-6">Loading barters…</p>
      </div>
    )
  }

  if (barterOffers.length === 0) {
    return (
      <div className="space-y-3" ref={containerRef}>
        <HeaderBand card={card} />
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
        <Button variant="outline" className="w-full" onClick={onMakeOrNegotiate}>
          View / Edit in Marketplace
        </Button>
      ) : isOwned ? (
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onMakeOrNegotiate}>
            Negotiate
          </Button>
          <Button className="flex-1" onClick={() => onAccept(offer)} disabled={processing}>
            Accept barter
          </Button>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onMakeOrNegotiate}>
            Counter
          </Button>
          <Button className="flex-1" onClick={onMakeOrNegotiate}>
            Offer a barter
          </Button>
        </div>
      )}
    </div>
  )
}
