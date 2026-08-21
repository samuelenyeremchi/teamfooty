"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { normalizeSort, type SortKey } from "./sort-menu"
import { type PlayerBrowseStats } from "@/lib/player-browse-stats"
import { type Position, type PlayerRank } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { BottomSheet } from "@/components/ui/bottom-sheet"
import { CardDetailModal } from "@/components/ui/card-detail-modal"
import { usePrizePool } from "@/lib/use-prize-pool"
import { cn } from "@/lib/utils"
import { ALL_PLAYERS } from "@/data/players"
import { useAppStore } from "@/lib/store"
import {
  fetchListings, ListingData, getOpenOffers, refreshUserCards,
  getMyOutgoingOffers, getMyIncomingOffers,
  type OpenOffer, type OutgoingCardOffer, type OutgoingOpenOffer, type IncomingCardOffer, type IncomingOpenOffer,
} from "@/lib/marketplace"
import { useAuthFetch } from "@/lib/auth-fetch"
import { getPlayerById } from "@/data/players"
import { BarterNegotiate } from "./barter-negotiate"
import { ConfirmModal } from "@/components/ui/confirm-modal"
import { ActivityFeed } from "./activity-feed"
import { StatStripCell } from "./stat-strip-cell"
import { formatUsdg } from "@/lib/utils"
import { OfferDetailModal } from "./offer-detail-modal"
import { BarterCarousel, type BarterOffer } from "./barter-carousel"
import { MyCardsTab } from "./my-cards-tab"
import { OpenOffersTab } from "./open-offers-tab"
import { BarterTab } from "./barter-tab"
import { BrowseTab } from "./browse-tab"


// Sort axes — extended in design spec round 5 with comp-stat axes
// (Goals/Assists/Saves/etc.). Existing legacy keys (price-high/low,
// rating, recent) preserved for backward compat with bookmarked
// URLs; the SortMenu component prefers the new floor-* keys for
// fresh navigations.
// Sort axis is the canonical SortKey from sort-menu (axis-period or
// axis-direction). Legacy URL aliases (rating, last-round, goals, etc.)
// flow through normalizeSort() at the URL boundary.
type SortBy = SortKey

const VALID_POSITIONS = ["ALL", "GK", "DEF", "MID", "FWD"] as const
const VALID_RANKS = ["ALL", "world-class", "elite", "first-team", "squad"] as const
// "open-offers" and "barter" are gone from the strip. Both moved cards
// between wallets with no on-chain settlement, and offers also ran on a
// faucet balance — see migration 079. The tabs are removed rather than
// disabled: a tab that opens onto a list of things you can't act on is
// worse than one that isn't there, and both come back when the market
// contract can settle a bid and a two-way swap.
//
// The values stay in the union so an old bookmark
// (/marketplace?tab=barter) resolves to Browse instead of crashing.
const VALID_TABS = ["browse", "my-cards", "activity"] as const

/**
 * Preview-only override. When supplied the component skips its
 * /api/listings + /api/player-stats fetches and renders against
 * the preloaded data directly. /dev/preview uses this to drive
 * the surface against deterministic mock data; production callers
 * omit it and the live fetch path runs unchanged.
 *
 * Scope is intentionally narrow: only Browse-tab data is mocked
 * here. Open-offers, barter, my-cards tabs continue to use their
 * live fetch paths (which return empty without a session, leaving
 * those tabs in their empty states). Adding mocks for the other
 * tabs is a follow-up.
 */
export interface MarketplacePreviewMode {
  listings: ListingData[]
  stats: { totalListings: number; totalVolume: number; totalTrades: number; prizePool: number }
}

export function Marketplace({ previewMode }: { previewMode?: MarketplacePreviewMode } = {}) {
  const searchParams = useSearchParams()
  const router = useRouter()

  // Initialize state from URL params
  const [search, setSearch] = useState(searchParams.get("q") || "")
  const [posFilter, setPosFilter] = useState<Position | "ALL">(() => {
    const p = searchParams.get("pos") as Position | "ALL" | null
    return p && (VALID_POSITIONS as readonly (Position | "ALL")[]).includes(p) ? p : "ALL"
  })
  const [rarityFilter, setRarityFilter] = useState<PlayerRank | "ALL">(() => {
    const r = searchParams.get("rarity") as PlayerRank | "ALL" | null
    return r && (VALID_RANKS as readonly (PlayerRank | "ALL")[]).includes(r) ? r : "ALL"
  })
  const [sortBy, setSortBy] = useState<SortBy>(() => {
    // Legacy aliases are normalised here so old URLs / shared links
    // still land on a valid sort. Default = rating-high per spec.
    return normalizeSort(searchParams.get("sort")) ?? "rating-high"
  })
  const { balance: prizePoolBalance } = usePrizePool()
  const [selectedListing, setSelectedListing] = useState<ListingData | null>(null)
  const [listings, setListings] = useState<ListingData[]>(previewMode?.listings ?? [])
  const [stats, setStats] = useState(previewMode?.stats ?? { totalListings: 0, totalVolume: 0, totalTrades: 0, prizePool: 0 })
  // Loading is settled at mount when preview data is supplied —
  // the chrome should read as 'data ready' immediately.
  const [isLoading, setIsLoading] = useState(previewMode === undefined)
  // "Listed only" filter — when off, every WC player is shown (rows
  // with 0 listings render lower-opacity, route to a synthesised
  // CardDetailModal preview on tap). When on, rows hidden.
  const [listedOnly, setListedOnly] = useState<boolean>(searchParams.get("listed") === "1")
  // Synthesised preview card when user taps a no-listings row. Reuses
  // the dashboard.tsx:openPlayerFloor pattern (preview PlayerCard with
  // mintNumber=0, isListed=false, ownerId="").
  const [previewListing, setPreviewListing] = useState<ListingData | null>(null)
  // Per-player aggregated browse stats (goals, assists, tackles, etc.)
  // — powers the 3 sort/position-relevant cells on each row. Keyed by
  // player.id; period flips between "all" and "last-round" depending
  // on the active sort axis.
  const [playerStats, setPlayerStats] = useState<Record<string, PlayerBrowseStats>>({})
  const { cards, userId } = useAppStore()
  type TabValue = "browse" | "my-cards" | "open-offers" | "barter" | "activity"
  const [tab, setTab] = useState<TabValue>(() => {
    const t = searchParams.get("tab") as TabValue | null
    return t && (VALID_TABS as readonly TabValue[]).includes(t) ? t : "browse"
  })

  // Sync filters to URL params (replaces history entry, no navigation)
  const syncUrl = useCallback((overrides?: Record<string, string | null>) => {
    const params = new URLSearchParams()
    const vals: Record<string, string | null> = {
      q: search || null,
      pos: posFilter !== "ALL" ? posFilter : null,
      rarity: rarityFilter !== "ALL" ? rarityFilter : null,
      sort: sortBy !== "rating-high" ? sortBy : null,
      tab: tab !== "browse" ? tab : null,
      ...overrides,
    }
    for (const [k, v] of Object.entries(vals)) {
      if (v) params.set(k, v)
    }
    const qs = params.toString()
    router.replace(qs ? `?${qs}` : "/marketplace", { scroll: false })
  }, [search, posFilter, rarityFilter, sortBy, tab, router])

  useEffect(() => { syncUrl() }, [syncUrl])

  // Saves sort auto-switches the position filter to GK (the saves
  // axis is only meaningful for keepers); switching to any other sort
  // resets the filter to ALL. Tracked via a ref so the effect only
  // fires on transitions, not on every render — manual filter changes
  // while saves is active stay sticky.
  //
  // Ref is initialised to null (not to sortBy) so the FIRST run of
  // this effect treats the initial mount as a transition. Without
  // that, landing directly on `/marketplace?sort=saves-last-round`
  // would skip the auto-filter (ref already === sortBy on mount).
  const prevSortRef = useRef<SortBy | null>(null)
  useEffect(() => {
    const isSaves = sortBy === "saves-all" || sortBy === "saves-last-round"
    const wasSaves =
      prevSortRef.current === "saves-all" || prevSortRef.current === "saves-last-round"
    if (isSaves && !wasSaves) {
      setPosFilter("GK")
    } else if (!isSaves && wasSaves) {
      setPosFilter("ALL")
    }
    prevSortRef.current = sortBy
  }, [sortBy])

  // Fetch per-player browse stats for the row's 3-cell stat grid.
  // Period flips between "all" / "last-round" depending on the sort
  // axis. Batched once per period change — the API caps at 200 ids
  // and the WC roster sits well under that. Fire-and-forget; on
  // failure we fall back to EMPTY_BROWSE_STATS at the row level.
  useEffect(() => {
    if (previewMode) return  // preview omits per-row stats; rows fall back to EMPTY_BROWSE_STATS
    const period: "all" | "last-round" = sortBy.endsWith("-last-round") ? "last-round" : "all"
    let cancelled = false
    const ids = ALL_PLAYERS.map((p) => p.id).join(",")
    fetch(`/api/player-stats?ids=${ids}&period=${period}`)
      .then((r) => r.json())
      .then((d: { stats?: Record<string, PlayerBrowseStats> }) => {
        if (cancelled) return
        setPlayerStats(d?.stats ?? {})
      })
      .catch(() => { if (!cancelled) setPlayerStats({}) })
    return () => { cancelled = true }
  }, [sortBy, previewMode])

  // Load the Offers-tab data when the user lands on it (either via click or
  // direct URL like /marketplace?tab=open-offers). Without this, incoming/
  // outgoing lists come up empty the first render.
  useEffect(() => {
    if (tab !== "open-offers") return
    loadOpenOffers()
    loadMyIncomingOffers()
    loadMyOutgoingOffers()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, userId])
  const authFetch = useAuthFetch()
  // "on-mine" = offers received on my cards (card-specific + open offers for players I own)
  // "mine"    = offers I've made (card-specific + open)
  // "browse"  = public market of open offers + create a new one
  const [openOffers, setOpenOffers] = useState<OpenOffer[]>([])
  const [myOutgoingCardOffers, setMyOutgoingCardOffers] = useState<OutgoingCardOffer[]>([])
  const [myOutgoingOpenOffers, setMyOutgoingOpenOffers] = useState<OutgoingOpenOffer[]>([])
  const [myIncomingCardOffers, setMyIncomingCardOffers] = useState<IncomingCardOffer[]>([])
  const [myIncomingOpenOffers, setMyIncomingOpenOffers] = useState<IncomingOpenOffer[]>([])
  // Seed offerSearch/offerPlayer from URL so deep-links like
  // /marketplace?tab=barter&wantedPlayerId=p-fwd-mbappe pre-select the
  // target — used by the composite modal's barter CTA.
  const initialWantedPlayerId = searchParams.get("wantedPlayerId")
  const initialWantedPlayer = initialWantedPlayerId ? ALL_PLAYERS.find((p) => p.id === initialWantedPlayerId) : undefined
  const [offerSearch, setOfferSearch] = useState(initialWantedPlayer?.shortName || "")
  const [offerPlayer, setOfferPlayer] = useState<string | null>(initialWantedPlayerId)
  const [offerStatus, setOfferStatus] = useState<string | null>(null)
  const [barterDetailPlayer, setBarterDetailPlayer] = useState<string | null>(null) // player ID to show offers modal
  // Lifted from BarterTab so the marketplace-level barter detail
  // modal (rendered below) can also open the negotiate flow when
  // the user clicks "Negotiate" on a specific offer.
  const [negotiateOffer, setNegotiateOffer] = useState<BarterOffer | null>(null)
  const [confirmAction, setConfirmAction] = useState<{ title: string; message: string; action: () => void } | null>(null)
  const [offerDetailPlayer, setOfferDetailPlayer] = useState<string | null>(null)
  const [barterOffers, setBarterOffers] = useState<BarterOffer[]>([])
  const [barterLoadError, setBarterLoadError] = useState<string | null>(null)
  const [displayCount, setDisplayCount] = useState(36)
  // When the user wants to make a general offer on a player (not tied
  // to a specific listing), we open the modal on the offers tab using
  // the floor listing as a stand-in. Offers are player-scoped anyway.
  const [offerModalListing, setOfferModalListing] = useState<ListingData | null>(null)


  const loadBarterOffers = async (playerId?: string) => {
    setBarterLoadError(null)
    try {
      const res = await fetch("/api/barter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "get-open-barters", playerId }),
      })
      const data = await res.json()
      if (!res.ok) {
        setBarterLoadError(data.error || "Failed to load barter offers")
        setBarterOffers([])
      } else {
        setBarterOffers(data.offers || [])
      }
    } catch {
      setBarterLoadError("Network error — could not load barter offers")
      setBarterOffers([])
    }
  }

  const loadOpenOffers = async (playerId?: string) => {
    const offers = await getOpenOffers(authFetch, playerId, userId || undefined)
    setOpenOffers(offers)
  }

  const loadMyOutgoingOffers = async () => {
    if (!userId) return
    const data = await getMyOutgoingOffers(authFetch, userId)
    setMyOutgoingCardOffers(data.cardOffers)
    setMyOutgoingOpenOffers(data.openOffers)
  }

  const loadMyIncomingOffers = async () => {
    if (!userId) return
    const data = await getMyIncomingOffers(authFetch, userId)
    setMyIncomingCardOffers(data.cardOffers)
    setMyIncomingOpenOffers(data.openOffers)
  }

  // Load real listings from API
  useEffect(() => {
    if (previewMode) return  // preview seeds listings + stats from props at mount
    async function loadData() {
      try {
        const result = await fetchListings()
        setListings(result.listings)
        setStats(result.stats)
      } finally {
        setIsLoading(false)
      }
    }

    loadData()
    const interval = setInterval(() => {
      fetchListings().then((r) => { setListings(r.listings); setStats(r.stats) })
    }, 15000)
    return () => clearInterval(interval)
  }, [previewMode])

  // Reset display count when filters change
  const filterKey = `${search}|${posFilter}|${rarityFilter}|${sortBy}`
  const prevFilterKey = useRef(filterKey)
  if (prevFilterKey.current !== filterKey) {
    prevFilterKey.current = filterKey
    setDisplayCount(36)
  }


  const handleAction = () => {
    fetchListings().then((r) => { setListings(r.listings); setStats(r.stats) })
    if (userId) {
      refreshUserCards(userId).then((freshCards) => {
        if (freshCards.length > 0) useAppStore.setState({ cards: freshCards })
      })
      // After any offer/listing action (accept, buy, cancel, etc.), the
      // Offers tab state goes stale — a seller who just accepted an offer
      // would otherwise still see that offer in "On My Cards" until they
      // manually tab-flipped. Refresh both sides.
      loadMyIncomingOffers()
      loadMyOutgoingOffers()
      loadOpenOffers()
    }
  }

  const totalListings = stats.totalListings || listings.length
  const totalVolumeFormatted = stats.totalVolume > 0 ? `${formatUsdg(stats.totalVolume, { compact: true })}` : "$0"

  return (
    <>
      {/* Marketplace stats strip — Season Pool / 24h Vol / Sales.
          Replaces the pre-pivot "Open Market" PageHeader + barter/list
          shortcuts (per design spec round 1: marketplace is comp-
          agnostic; one inventory, one strip). HelpButton lives inside
          the strip's first cell so the page chrome stays clean. */}
      <div className="px-5 md:px-10 pt-5 max-w-[1600px] w-full mx-auto">
        <div className="grid grid-cols-3 gap-px bg-border-subtle border border-border-subtle rounded-lg overflow-hidden">
          <StatStripCell
            label="Season Pool"
            value={formatUsdg(
              stats.prizePool > 0 ? stats.prizePool : Number(prizePoolBalance) || 0,
              { compact: true },
            )}
            tone="brand"
          />
          <StatStripCell label="24hr Vol" value={totalVolumeFormatted} />
          <StatStripCell label="24hr Sales" value={stats.totalTrades.toLocaleString()} />
        </div>
        <div className="mt-2 flex justify-end">
        </div>
      </div>

      <div className="px-5 md:px-10 pt-6 pb-16 max-w-[1600px] w-full mx-auto">
        {/* Tabs — v2 uses an underline-style active indicator, not a pill.
            Reads quieter and lets the content below carry the weight. */}
        <div className="flex gap-1 mb-5 border-b border-border-subtle overflow-x-auto">
          {[
            { id: "browse" as const, label: "Browse", count: null as number | null },
            { id: "my-cards" as const, label: "My cards", count: cards.length || null },
            { id: "activity" as const, label: "Activity", count: null as number | null },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "px-4 py-2.5 text-[13px] font-medium transition-colors whitespace-nowrap -mb-px border-b-2",
                tab === t.id
                  ? "text-text-primary border-primary"
                  : "text-muted border-transparent hover:text-text-primary",
              )}
            >
              {t.label}
              {t.count !== null && t.count !== undefined && (
                <span className={cn(
                  "mono tab text-[10px] ml-1.5",
                  tab === t.id ? "text-primary" : "text-muted",
                )}>
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>

      {tab === "my-cards" ? (
        <MyCardsTab cards={cards} onCardClick={setSelectedListing} />
      ) : tab === "activity" ? (
        <ActivityFeed />
      ) : tab === "open-offers" ? (
        <OpenOffersTab
          myIncomingCardOffers={myIncomingCardOffers}
          myIncomingOpenOffers={myIncomingOpenOffers}
          myOutgoingCardOffers={myOutgoingCardOffers}
          myOutgoingOpenOffers={myOutgoingOpenOffers}
          openOffers={openOffers}
          cards={cards}
          userId={userId}
          loadMyIncomingOffers={loadMyIncomingOffers}
          loadMyOutgoingOffers={loadMyOutgoingOffers}
          loadOpenOffers={loadOpenOffers}
          setSelectedListing={setSelectedListing}
          setOfferDetailPlayer={setOfferDetailPlayer}
          setConfirmAction={setConfirmAction}
          initialOfferSearch={initialWantedPlayer?.shortName || ""}
          initialOfferPlayer={initialWantedPlayerId}
        />
      ) : tab === "barter" ? (
        <BarterTab
          barterOffers={barterOffers}
          barterLoadError={barterLoadError}
          cards={cards}
          userId={userId}
          loadBarterOffers={loadBarterOffers}
          setBarterDetailPlayer={setBarterDetailPlayer}
          setConfirmAction={setConfirmAction}
          setNegotiateOffer={setNegotiateOffer}
          offerSearch={offerSearch}
          setOfferSearch={setOfferSearch}
          offerPlayer={offerPlayer}
          setOfferPlayer={setOfferPlayer}
          offerStatus={offerStatus}
          setOfferStatus={setOfferStatus}
        />
      ) : (
        <BrowseTab
          listings={listings}
          isLoading={isLoading}
          totalListings={totalListings}
          search={search}
          setSearch={setSearch}
          posFilter={posFilter}
          setPosFilter={setPosFilter}
          rarityFilter={rarityFilter}
          setRarityFilter={setRarityFilter}
          sortBy={sortBy as SortKey}
          setSortBy={(s) => setSortBy(s as SortBy)}
          listedOnly={listedOnly}
          setListedOnly={setListedOnly}
          displayCount={displayCount}
          setDisplayCount={setDisplayCount}
          playerStats={playerStats}
          setSelectedListing={setSelectedListing}
          setPreviewListing={setPreviewListing}
          onSwitchToMyCards={() => setTab("my-cards")}
        />
      )}

      {selectedListing && (
        <CardDetailModal
          card={selectedListing.card}
          onClose={() => setSelectedListing(null)}
          isOwned={selectedListing.sellerId === userId || selectedListing.sellerName === "You"}
          listingPrice={selectedListing.sellerId !== userId && selectedListing.sellerName !== "You" ? selectedListing.price : undefined}
          sellerName={selectedListing.sellerId !== userId && selectedListing.sellerName !== "You" ? selectedListing.sellerName : undefined}
          topOffer={selectedListing.highestOffer ?? null}
          onAction={handleAction}
        />
      )}

      {/* Synthesised preview — fired when user taps a 0-listings row.
          Shows face / stats / bio normally; viewer can still make an
          open offer or barter proposal even though there's no listing. */}
      {previewListing && (
        <CardDetailModal
          card={previewListing.card}
          onClose={() => setPreviewListing(null)}
          isOwned={false}
        />
      )}

      {/* Player-level offer from the listing picker — opens modal on Offers tab. */}
      {offerModalListing && (
        <CardDetailModal
          card={offerModalListing.card}
          onClose={() => setOfferModalListing(null)}
          isOwned={false}
          listingPrice={offerModalListing.price}
          sellerName={offerModalListing.sellerName}
          topOffer={offerModalListing.highestOffer ?? null}
          initialTab="offers"
          onAction={handleAction}
        />
      )}

      {/* Offer detail modal — proper component so state is stable */}
      {offerDetailPlayer && (
        <OfferDetailModal
          playerId={offerDetailPlayer}
          onClose={() => setOfferDetailPlayer(null)}
          userId={userId}
          cards={cards}
          openOffers={openOffers}
          onRefresh={() => loadOpenOffers()}
          setConfirmAction={setConfirmAction}
        />
      )}

      <BottomSheet
        open={Boolean(barterDetailPlayer)}
        onClose={() => setBarterDetailPlayer(null)}
        ariaLabel="Barter offers"
      >
        {(() => {
          if (!barterDetailPlayer) return null
          const detailPlayer = getPlayerById(barterDetailPlayer)
          const playerOffers = barterOffers
            .filter((bo: BarterOffer) => bo.wanted_player_id === barterDetailPlayer)
            .sort((a: BarterOffer, b: BarterOffer) => (b.perceivedValue || 0) - (a.perceivedValue || 0))
          const iOwnThisCard = cards.some((c) => c.playerId === barterDetailPlayer)

          return (
            <>
              {/* Centered name section — same chrome as the card-detail
                  sheet so listings/offers + barter share one pattern. */}
              <div className="px-6 pt-1 pb-4 text-center border-b border-border-subtle">
                <h3 className="text-xl md:text-2xl font-bold text-foreground">
                  {detailPlayer?.name || barterDetailPlayer}
                </h3>
                {detailPlayer && (
                  <p className="text-muted text-xs md:text-sm mt-1">
                    {detailPlayer.subPosition ?? detailPlayer.position} · {detailPlayer.club ?? detailPlayer.nationality}
                  </p>
                )}
              </div>

              {/* Wanted player card centred (the "we want THIS"
                  visual anchor — no stat stack here since the surface
                  is about offers, not the player's tournament data). */}
              <div className="pt-4 pb-2 flex justify-center">
                {detailPlayer && <PlayerCardComponent player={detailPlayer} size="md" />}
              </div>

              {/* Swap arrows */}
              <div className="flex items-center justify-between px-12 py-2">
                <span className="text-2xl text-muted">&#8595;</span>
                <span className="text-muted text-xs font-bold uppercase tracking-wider">swap</span>
                <span className="text-2xl text-muted">&#8593;</span>
              </div>

              {/* Offers carousel */}
              {playerOffers.length === 0 ? (
                <div className="px-6 pb-6 text-center">
                  <p className="text-muted text-sm py-4">No barter offers yet for this player.</p>
                </div>
              ) : (
                <BarterCarousel
                  offers={playerOffers}
                  iOwnThisCard={iOwnThisCard}
                  userId={userId}
                  detailPlayer={detailPlayer}
                  onNegotiate={(bo) => { setBarterDetailPlayer(null); setNegotiateOffer(bo) }}
                  onAccept={(bo) => {
                    setConfirmAction({ title: "Accept Trade", message: `Accept this barter? You will trade your ${detailPlayer?.shortName} for ${bo.offeredCount} cards.`, action: async () => {
                      const myCard = cards.find((c) => c.playerId === barterDetailPlayer)
                      if (!myCard || !userId) return
                      const res = await authFetch("/api/barter", { method: "POST", body: JSON.stringify({ action: "accept-open-barter", userId, offerId: bo.id, cardId: myCard.id }) })
                      const data = await res.json().catch(() => ({}))
                      if (data?.success && data.onChain?.success === false) {
                        setConfirmAction({
                          title: "On-chain sync pending",
                          message: "The trade completed in-game but the NFT transfer didn't settle. Open the barter to retry on-chain.",
                          action: () => { setNegotiateOffer(bo) },
                        })
                      }
                      setBarterDetailPlayer(null)
                      loadBarterOffers()
                    }})
                  }}
                  onMakeOffer={() => { setBarterDetailPlayer(null); setOfferPlayer(barterDetailPlayer); setOfferSearch(detailPlayer?.shortName || "") }}
                  hasMyOffer={playerOffers.some((bo: BarterOffer) => bo.proposer_id === userId)}
                />
              )}
            </>
          )
        })()}
      </BottomSheet>

      {/* Barter negotiate flow — opens from BarterTab "Respond" /
          "View" buttons AND from the player-detail BarterCarousel
          "Negotiate" button. Shared at the marketplace level so a
          single modal serves both entry points. */}
      {negotiateOffer && (
        <BarterNegotiate
          offer={{ ...negotiateOffer, proposerName: negotiateOffer.proposerName || "Unknown" }}
          onClose={() => setNegotiateOffer(null)}
          onAction={() => { loadBarterOffers(offerPlayer || undefined) }}
        />
      )}

      {/* Custom confirmation modal */}
      {confirmAction && (
        <ConfirmModal
          title={confirmAction.title}
          message={confirmAction.message}
          onConfirm={async () => { const action = confirmAction.action; setConfirmAction(null); await action() }}
          onCancel={() => setConfirmAction(null)}
        />
      )}
      </div>
    </>
  )
}
