"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { Store, Inbox, SendHorizontal, Handshake, Package, Search, Plus } from "lucide-react"
import { SortMenu, getSortLabel, normalizeSort, type SortKey } from "./sort-menu"
import { MarketPlayerRow } from "./player-row"
import type { PlayerBrowseStats } from "@/lib/player-browse-stats"
import { type Position, type PlayerRank, type PlayerCard, type Player, RANK_LABELS, getPlayerPositions } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { BarterBuilder } from "@/components/ui/barter-builder"
import { CardDetailModal } from "@/components/ui/card-detail-modal"
import { usePrizePool } from "@/lib/use-prize-pool"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { HelpButton } from "@/components/ui/help-button"
import { EmptyState } from "@/components/ui/empty-state"
import { PageHeader } from "@/components/ui/page-header"
import { cn, formatRelativeExpiry } from "@/lib/utils"
import { ALL_PLAYERS } from "@/data/players"
import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import {
  fetchListings, ListingData, createOpenOffer, getOpenOffers, fillOpenOffer, cancelOpenOffer, refreshUserCards,
  getMyOutgoingOffers, getMyIncomingOffers, cancelOffer, getMyOfferForCard,
  type OpenOffer, type OutgoingCardOffer, type OutgoingOpenOffer, type IncomingCardOffer, type IncomingOpenOffer,
  type OfferData,
} from "@/lib/marketplace"
import { useAuthFetch } from "@/lib/auth-fetch"
import { getPlayerById } from "@/data/players"
import { getNationGradient } from "@/lib/nation-colors"
import { BarterNegotiate } from "./barter-negotiate"
import { ConfirmModal } from "@/components/ui/confirm-modal"

// Shared types for barter/open-offer data returned by API
interface BarterOffer {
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
const VALID_TABS = ["browse", "my-cards", "open-offers", "barter", "activity"] as const

export function Marketplace() {
  const searchParams = useSearchParams()
  const router = useRouter()

  // Initialize state from URL params
  const [search, setSearch] = useState(searchParams.get("q") || "")
  const [posFilter, setPosFilter] = useState<Position | "ALL">(() => {
    const p = searchParams.get("pos")
    return VALID_POSITIONS.includes(p as any) ? (p as Position | "ALL") : "ALL"
  })
  const [rarityFilter, setRarityFilter] = useState<PlayerRank | "ALL">(() => {
    const r = searchParams.get("rarity")
    return VALID_RANKS.includes(r as any) ? (r as PlayerRank | "ALL") : "ALL"
  })
  const [sortBy, setSortBy] = useState<SortBy>(() => {
    // Legacy aliases are normalised here so old URLs / shared links
    // still land on a valid sort. Default = rating-high per spec.
    return normalizeSort(searchParams.get("sort")) ?? "rating-high"
  })
  const { balance: prizePoolBalance } = usePrizePool()
  const [selectedListing, setSelectedListing] = useState<ListingData | null>(null)
  const [listings, setListings] = useState<ListingData[]>([])
  const [stats, setStats] = useState({ totalListings: 0, totalVolume: 0, totalTrades: 0, prizePool: 0 })
  const [isLoading, setIsLoading] = useState(true)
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
  const { isAuthenticated } = useAuth()
  const { cards, userId } = useAppStore()
  type TabValue = "browse" | "my-cards" | "open-offers" | "barter" | "activity"
  const [tab, setTab] = useState<TabValue>(() => {
    const t = searchParams.get("tab")
    return VALID_TABS.includes(t as any) ? (t as TabValue) : "browse"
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
  const prevSortRef = useRef<SortBy>(sortBy)
  useEffect(() => {
    const isSaves = sortBy === "saves-all" || sortBy === "saves-last-round"
    const wasSaves = prevSortRef.current === "saves-all" || prevSortRef.current === "saves-last-round"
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
  }, [sortBy])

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
  const [offersSubTab, setOffersSubTab] = useState<"on-mine" | "mine" | "browse">("on-mine")
  const [barterSubTab, setBarterSubTab] = useState<"all" | "mine" | "on-mine">("on-mine")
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
  const [offerPrice, setOfferPrice] = useState("")
  const [offerQty, setOfferQty] = useState("1")
  const [offerStatus, setOfferStatus] = useState<string | null>(null)
  const [barterDetailPlayer, setBarterDetailPlayer] = useState<string | null>(null) // player ID to show offers modal
  const [confirmAction, setConfirmAction] = useState<{ title: string; message: string; action: () => void } | null>(null)
  const [offerDetailPlayer, setOfferDetailPlayer] = useState<string | null>(null)
  const [barterSelected, setBarterSelected] = useState<Set<string>>(new Set())
  const [barterOffers, setBarterOffers] = useState<BarterOffer[]>([])
  const [barterLoadError, setBarterLoadError] = useState<string | null>(null)
  const [negotiateOffer, setNegotiateOffer] = useState<BarterOffer | null>(null)
  const [displayCount, setDisplayCount] = useState(36)
  // When a user taps a player group in Browse that has >1 listing, we open
  // this mini-picker before committing to a specific listing's modal.
  const [listingGroupPicker, setListingGroupPicker] = useState<ListingData[] | null>(null)
  // Sort order inside the multi-listing picker (small, self-contained state).
  const [pickerSort, setPickerSort] = useState<"price-asc" | "price-desc" | "mint-asc" | "mint-desc">("price-asc")
  // When the user wants to make a general offer on a player from the picker
  // (not tied to a specific listing), we open the modal on the offers tab
  // using the floor listing as a stand-in. Offers are player-scoped anyway.
  const [offerModalListing, setOfferModalListing] = useState<ListingData | null>(null)
  // The viewer's own open offer on the player currently being browsed in the
  // picker, so we can flip the CTA to "Edit Offer ($X)" when it exists.
  const [pickerMyOffer, setPickerMyOffer] = useState<OfferData | null>(null)

  // Clear the barter "cards to offer" selection whenever the target player
  // changes (or is cleared). Without this, opening the barter form a second
  // time leaks the prior session's picks into the new proposal.
  useEffect(() => {
    setBarterSelected(new Set())
  }, [offerPlayer])

  // Fetch the viewer's open offer on the player whose picker is currently
  // open, so the footer CTA can show "Edit Offer ($X)" instead of "Make
  // Offer on …" when one already exists. Picker closed = clear.
  useEffect(() => {
    if (!listingGroupPicker || listingGroupPicker.length === 0 || !userId) {
      setPickerMyOffer(null)
      return
    }
    let cancelled = false
    getMyOfferForCard(authFetch, listingGroupPicker[0].cardId, userId).then((o) => {
      if (!cancelled) setPickerMyOffer(o)
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listingGroupPicker, userId])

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
    } catch (err) {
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
  }, [])

  // Reset display count when filters change
  const filterKey = `${search}|${posFilter}|${rarityFilter}|${sortBy}`
  const prevFilterKey = useRef(filterKey)
  if (prevFilterKey.current !== filterKey) {
    prevFilterKey.current = filterKey
    setDisplayCount(36)
  }

  // Apply client-side filters
  const filtered = listings.filter((l) => {
    if (search && !l.card.player.name.toLowerCase().includes(search.toLowerCase()) &&
        !l.card.player.nationality.toLowerCase().includes(search.toLowerCase())) return false
    if (posFilter !== "ALL" && !getPlayerPositions(l.card.player).includes(posFilter)) return false
    if (rarityFilter !== "ALL" && l.card.player.rank !== rarityFilter) return false
    return true
  })

  filtered.sort((a, b) => {
    switch (sortBy) {
      case "floor-high":
        return b.price - a.price
      case "floor-low":
        return a.price - b.price
      case "rating-high":
        return b.card.player.rating - a.card.player.rating
      case "rating-low":
        return a.card.player.rating - b.card.player.rating
      // points / goals / assists / etc. (all and last-round flavours)
      // need server-side comp-stat support; fall through to default
      // order until that wires up.
      default:
        return 0
    }
  })

  // Group listings by player so Browse shows "Mbappé — from $35 (×2)" instead
  // of flooding the grid with duplicates. The cheapest listing represents the
  // group; clicking the group opens a picker when there's more than one.
  type ListingGroup = { playerId: string; listings: ListingData[]; floor: ListingData; count: number }
  const groupedListings: ListingGroup[] = (() => {
    const byPlayer = new Map<string, ListingData[]>()
    for (const l of filtered) {
      const arr = byPlayer.get(l.playerId) || []
      arr.push(l); byPlayer.set(l.playerId, arr)
    }
    const groups: ListingGroup[] = []
    for (const [playerId, arr] of byPlayer) {
      const sorted = [...arr].sort((a, b) => a.price - b.price)
      groups.push({ playerId, listings: sorted, floor: sorted[0], count: sorted.length })
    }
    groups.sort((a, b) => {
      switch (sortBy) {
        case "floor-high":
          return b.floor.price - a.floor.price
        case "floor-low":
          return a.floor.price - b.floor.price
        case "rating-high":
          return b.floor.card.player.rating - a.floor.card.player.rating
        case "rating-low":
          return a.floor.card.player.rating - b.floor.card.player.rating
        default:
          return 0
      }
    })
    return groups
  })()

  const trending = listings
    .filter((l) => l.card.player.rank === "world-class")
    .slice(0, 6)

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
  const totalVolumeFormatted = stats.totalVolume > 0 ? `$${stats.totalVolume.toFixed(0)}` : "$0"
  const avgWcPrice = (() => {
    const wc = listings.filter((l) => l.card?.player?.rank === "world-class")
    if (wc.length === 0) return "—"
    const avg = wc.reduce((s, l) => s + l.price, 0) / wc.length
    return `$${avg.toFixed(2)}`
  })()

  return (
    <>
      {/* Marketplace stats strip — Season Pool / 24h Vol / Sales.
          Replaces the pre-pivot "Open Market" PageHeader + barter/list
          shortcuts (per design spec round 1: marketplace is comp-
          agnostic; one inventory, one strip). HelpButton lives inside
          the strip's first cell so the page chrome stays clean. */}
      <div className="px-5 md:px-10 pt-5">
        <div className="grid grid-cols-3 gap-px bg-border-subtle border border-border-subtle rounded-lg overflow-hidden">
          <StatStripCell
            label="Season Pool"
            value={`$${stats.prizePool > 0 ? stats.prizePool.toFixed(0) : prizePoolBalance}`}
            tone="brand"
          />
          <StatStripCell label="24hr Vol" value={totalVolumeFormatted} />
          <StatStripCell label="24hr Sales" value={stats.totalTrades.toLocaleString()} />
        </div>
      </div>

      <div className="px-5 md:px-10 pt-6 pb-16">
        {/* Tabs — v2 uses an underline-style active indicator, not a pill.
            Reads quieter and lets the content below carry the weight. */}
        <div className="flex gap-1 mb-5 border-b border-border-subtle overflow-x-auto">
          {[
            { id: "browse" as const, label: "Browse" },
            { id: "my-cards" as const, label: "My cards", count: cards.length || null },
            { id: "open-offers" as const, label: "Offers", onClick: () => { loadOpenOffers(); loadMyIncomingOffers(); loadMyOutgoingOffers() } },
            { id: "barter" as const, label: "Barter", onClick: () => loadBarterOffers() },
            { id: "activity" as const, label: "Activity" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => { setTab(t.id); t.onClick?.() }}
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
        <div>
          {cards.length === 0 ? (
            <EmptyState
              icon={<Package />}
              title="No cards yet"
              description="Claim your free pack to start trading. 11 players, one per account."
              action={<Button onClick={() => (window.location.href = "/profile")}>Claim your pack</Button>}
            />
          ) : (
            <div>
              <p className="text-muted text-sm mb-4">Click a card to list it for sale or view details</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                {cards.map((card) => (
                  <div key={card.id}>
                    <PlayerCardComponent
                      player={card.player}
                      card={card}
                      size="sm"
                      showPrice={card.isListed && card.listPrice != null}
                      price={card.listPrice ?? undefined}
                      onClick={() => setSelectedListing({
                        cardId: card.id, playerId: card.playerId, sellerId: card.ownerId,
                        sellerName: "You", price: card.listPrice || 0, mintNumber: card.mintNumber,
                        offerCount: 0, highestOffer: null, listExpiresAt: null, card,
                      })}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : tab === "activity" ? (
        <ActivityFeed />
      ) : tab === "open-offers" ? (
        <div>
          {/* Sub-tabs — Browse first since most users come here to look
              around; "On My Cards" / "My Offers" are secondary actions
              once they've participated. */}
          <div className="flex gap-1 bg-background rounded-lg p-1 mb-4">
            <button
              onClick={() => setOffersSubTab("browse")}
              className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold", offersSubTab === "browse" ? "bg-card text-foreground" : "text-muted")}
            >
              Browse
            </button>
            <button
              onClick={() => { setOffersSubTab("on-mine"); loadMyIncomingOffers() }}
              className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold", offersSubTab === "on-mine" ? "bg-card text-foreground" : "text-muted")}
            >
              On My Cards
            </button>
            <button
              onClick={() => { setOffersSubTab("mine"); loadMyOutgoingOffers() }}
              className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold", offersSubTab === "mine" ? "bg-card text-foreground" : "text-muted")}
            >
              My Offers
            </button>
          </div>

          {/* "On My Cards" — incoming offers (card-specific + open offers for players I own) */}
          {offersSubTab === "on-mine" ? (
            <div className="bg-card border border-card-border rounded-lg p-5 space-y-4">
              {myIncomingCardOffers.length === 0 && myIncomingOpenOffers.length === 0 ? (
                <EmptyState
                  icon={<Inbox />}
                  title="No offers on your cards yet"
                  description="When buyers bid on your cards — or on players you hold — they'll land here."
                  size="sm"
                />
              ) : (
                <>
                  {myIncomingCardOffers.length > 0 && (() => {
                    // Group by card so sellers see per-card offer stacks
                    const byCard = new Map<string, IncomingCardOffer[]>()
                    for (const o of myIncomingCardOffers) {
                      const arr = byCard.get(o.cardId) || []
                      arr.push(o); byCard.set(o.cardId, arr)
                    }
                    return (
                      <div>
                        <h3 className="text-foreground font-bold mb-2 text-sm">Offers on your cards</h3>
                        <div className="space-y-2">
                          {[...byCard.entries()].map(([cardId, offersForCard]) => {
                            const top = offersForCard.reduce((m, o) => (o.amount > m.amount ? o : m), offersForCard[0])
                            const player = getPlayerById(top.playerId)
                            return (
                              <button
                                key={cardId}
                                onClick={() => {
                                  const card = cards.find((c) => c.id === cardId)
                                  if (card) setSelectedListing({
                                    cardId, playerId: card.playerId, sellerId: userId!, sellerName: "You",
                                    price: card.listPrice ?? 0, mintNumber: card.mintNumber,
                                    offerCount: offersForCard.length, highestOffer: top.amount, listExpiresAt: null,
                                    card,
                                  } as ListingData)
                                }}
                                className="w-full bg-background rounded-xl px-4 py-3 flex items-center justify-between hover:bg-foreground/5 transition-colors text-left"
                              >
                                <div className="flex items-center gap-3">
                                  {player && <PlayerCardComponent player={player} size="sm" />}
                                  <div>
                                    <p className="text-foreground text-sm font-bold">{player?.shortName || top.playerId}</p>
                                    <p className="text-muted text-xs">
                                      {offersForCard.length} offer{offersForCard.length > 1 ? "s" : ""}
                                      {top.cardIsListed ? ` · listed $${top.cardListPrice?.toFixed(2)}` : " · not listed"}
                                    </p>
                                  </div>
                                </div>
                                <div className="text-right">
                                  <p className="text-primary font-bold text-sm">Top: ${top.amount.toFixed(2)}</p>
                                  <p className="text-muted text-[11px]">{top.buyerName}</p>
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })()}

                  {myIncomingOpenOffers.length > 0 && (() => {
                    const byPlayer = new Map<string, IncomingOpenOffer[]>()
                    for (const o of myIncomingOpenOffers) {
                      const arr = byPlayer.get(o.playerId) || []
                      arr.push(o); byPlayer.set(o.playerId, arr)
                    }
                    return (
                      <div>
                        <h3 className="text-foreground font-bold mb-2 text-sm">Open offers for players you own</h3>
                        <div className="space-y-2">
                          {[...byPlayer.entries()].map(([playerId, offers]) => {
                            const player = getPlayerById(playerId)
                            const top = offers.reduce((m, o) => (o.pricePerCard > m.pricePerCard ? o : m), offers[0])
                            return (
                              <button key={playerId} onClick={() => setOfferDetailPlayer(playerId)}
                                className="w-full bg-background rounded-xl px-4 py-3 flex items-center justify-between hover:bg-foreground/5 transition-colors text-left">
                                <div className="flex items-center gap-3">
                                  {player && <PlayerCardComponent player={player} size="sm" />}
                                  <div>
                                    <p className="text-foreground text-sm font-bold">{player?.shortName || playerId}</p>
                                    <p className="text-muted text-xs">{offers.length} open offer{offers.length > 1 ? "s" : ""}</p>
                                  </div>
                                </div>
                                <div className="text-right">
                                  <p className="text-primary font-bold text-sm">Top: ${top.pricePerCard.toFixed(2)}</p>
                                  <p className="text-muted text-[11px]">
                                    {top.expiresAt ? formatRelativeExpiry(top.expiresAt) : "per card"}
                                  </p>
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })()}
                </>
              )}
            </div>
          ) : offersSubTab === "mine" ? (
            <div className="bg-card border border-card-border rounded-lg p-5 space-y-4">
              {myOutgoingCardOffers.length === 0 && myOutgoingOpenOffers.length === 0 ? (
                <div className="text-center py-6">
                  <p className="text-muted text-sm mb-2">You don&apos;t have any active offers.</p>
                  <Button variant="outline" size="sm" onClick={() => setOffersSubTab("browse")}>Browse & make one</Button>
                </div>
              ) : (
                <>
                  {myOutgoingCardOffers.length > 0 && (
                    <div>
                      <h3 className="text-foreground font-bold mb-2 text-sm">Your offers on specific cards</h3>
                      <div className="space-y-2">
                        {myOutgoingCardOffers.map((o) => {
                          const player = getPlayerById(o.playerId)
                          return (
                            <div key={o.id} className="bg-background rounded-xl px-4 py-3 flex items-center justify-between border border-primary/20">
                              <div>
                                <p className="text-foreground text-sm font-bold">{player?.shortName || o.playerId}</p>
                                <p className="text-muted text-xs">
                                  Offered ${o.amount.toFixed(2)}
                                  {o.cardIsListed ? ` · listed $${o.cardListPrice?.toFixed(2)}` : " · not listed"}
                                </p>
                              </div>
                              <div className="flex gap-2">
                                <Button size="sm" variant="outline" onClick={() => {
                                  // Open the card modal so they can edit/cancel the offer inline
                                  const playerRef = getPlayerById(o.playerId)
                                  if (!playerRef) return
                                  setSelectedListing({
                                    cardId: o.cardId, playerId: o.playerId,
                                    sellerId: o.sellerId || "",
                                    sellerName: "Seller",
                                    price: o.cardListPrice ?? 0,
                                    mintNumber: 0,
                                    offerCount: 0, highestOffer: null,
                                    card: {
                                      id: o.cardId, playerId: o.playerId, player: playerRef, mintNumber: 0,
                                      ownerId: o.sellerId || "", isListed: o.cardIsListed,
                                      listPrice: o.cardListPrice ?? undefined, acquiredAt: new Date(),
                                    },
                                  } as ListingData)
                                }}>Edit</Button>
                                <Button size="sm" variant="outline" onClick={() => {
                                  setConfirmAction({ title: "Cancel Offer", message: "Cancel this offer?", action: async () => {
                                    if (!userId) return
                                    await cancelOffer(authFetch, o.cardId, userId)
                                    loadMyOutgoingOffers()
                                  }})
                                }}>Cancel</Button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                  {myOutgoingOpenOffers.length > 0 && (
                    <div>
                      <h3 className="text-foreground font-bold mb-2 text-sm">Your open offers</h3>
                      <div className="space-y-2">
                        {myOutgoingOpenOffers.map((oo) => {
                          const player = getPlayerById(oo.playerId)
                          return (
                            <div key={oo.id} className="bg-background rounded-xl px-4 py-3 flex items-center justify-between border border-primary/20">
                              <div>
                                <p className="text-foreground text-sm font-bold">{player?.shortName || oo.playerId}</p>
                                <p className="text-muted text-xs">
                                  ${oo.pricePerCard.toFixed(2)} × {oo.remaining || oo.quantity}
                                  {oo.expiresAt ? ` · ${formatRelativeExpiry(oo.expiresAt)}` : ""}
                                </p>
                              </div>
                              <div className="flex gap-2">
                                <Button size="sm" variant="outline" onClick={() => setOfferDetailPlayer(oo.playerId)}>Edit</Button>
                                <Button size="sm" variant="outline" onClick={() => {
                                  setConfirmAction({ title: "Cancel Offer", message: "Cancel this offer? Your reserved balance will be refunded.", action: async () => {
                                    if (!userId) return
                                    await cancelOpenOffer(authFetch, oo.id, userId)
                                    loadMyOutgoingOffers()
                                    loadOpenOffers()
                                  }})
                                }}>Cancel</Button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
          <>
          <div className="bg-card border border-card-border rounded-lg p-5 mb-6">
            <h3 className="text-lg font-bold text-foreground mb-3">Make an Offer</h3>
            <p className="text-muted text-sm mb-4">Search for any player and make an offer. Anyone who owns that card can accept.</p>

            {/* Player search */}
            <div className="mb-4">
              <input
                type="text"
                placeholder="Search player name..."
                value={offerSearch}
                onChange={(e) => { setOfferSearch(e.target.value); setOfferPlayer(null) }}
                className="w-full bg-background border border-card-border rounded-md px-4 py-2.5 text-foreground text-sm placeholder:text-muted focus:outline-none focus:border-primary"
              />
              {offerSearch.length >= 2 && !offerPlayer && (
                <div className="mt-2 bg-background border border-card-border rounded-md max-h-48 overflow-y-auto">
                  {ALL_PLAYERS.filter((p) => p.name.toLowerCase().includes(offerSearch.toLowerCase()) || p.shortName.toLowerCase().includes(offerSearch.toLowerCase())).slice(0, 10).map((p) => (
                    <button
                      key={p.id}
                      onClick={() => { setOfferPlayer(p.id); setOfferSearch(p.shortName); loadOpenOffers(p.id) }}
                      className="w-full text-left px-4 py-2 hover:bg-foreground/5 flex items-center gap-3 text-sm"
                    >
                      <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded text-foreground", p.position === "GK" ? "bg-yellow-500" : p.position === "DEF" ? "bg-blue-500" : p.position === "MID" ? "bg-green-500" : "bg-red-500")}>{p.position}</span>
                      <span className="text-foreground">{p.shortName}</span>
                      <span className="text-muted text-xs">{p.nationality}</span>
                      <span className={cn("text-xs ml-auto", p.rank === "world-class" ? "text-yellow-400" : p.rank === "elite" ? "text-purple-400" : p.rank === "first-team" ? "text-blue-400" : "text-slate-400")}>{RANK_LABELS[p.rank]}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Selected player preview */}
            {offerPlayer && (() => {
              const selectedPlayer = ALL_PLAYERS.find((p) => p.id === offerPlayer)
              return selectedPlayer ? (
                <div className="flex items-center gap-4 mb-4 bg-background rounded-xl p-3">
                  <PlayerCardComponent player={selectedPlayer} size="sm" />
                  <div>
                    <p className="text-foreground font-bold">{selectedPlayer.name}</p>
                    <p className="text-muted text-sm">{selectedPlayer.position} / {selectedPlayer.nationality}</p>
                    <p className={cn("text-xs font-bold", selectedPlayer.rank === "world-class" ? "text-yellow-400" : selectedPlayer.rank === "elite" ? "text-purple-400" : selectedPlayer.rank === "first-team" ? "text-blue-400" : "text-slate-400")}>
                      {RANK_LABELS[selectedPlayer.rank]}
                    </p>
                  </div>
                </div>
              ) : null
            })()}

            {/* Offer form */}
            {offerPlayer && (
              <div className="flex gap-3 items-end">
                <div className="flex-1">
                  <label htmlFor="open-offer-price" className="text-muted text-xs block mb-1">Price per card ($)</label>
                  <input id="open-offer-price" type="number" step="0.01" min="0.01" value={offerPrice} onChange={(e) => setOfferPrice(e.target.value)} placeholder="5.00"
                    className="w-full bg-background border border-card-border rounded-md px-4 py-2.5 text-foreground text-sm focus:outline-none focus:border-primary" />
                </div>
                <div className="w-20">
                  <label htmlFor="open-offer-qty" className="text-muted text-xs block mb-1">Qty</label>
                  <input id="open-offer-qty" type="number" min="1" max="5" value={offerQty} onChange={(e) => setOfferQty(e.target.value)}
                    className="w-full bg-background border border-card-border rounded-md px-4 py-2.5 text-foreground text-sm focus:outline-none focus:border-primary" />
                </div>
                <Button size="sm" onClick={async () => {
                  if (!userId || !offerPrice) return
                  setOfferStatus("Placing order...")
                  const result = await createOpenOffer(authFetch, offerPlayer, parseFloat(offerPrice), parseInt(offerQty) || 1, userId)
                  setOfferStatus(result.success ? "Offer placed!" : (result.error || "Failed"))
                  if (result.success) { setOfferPrice(""); setOfferQty("1"); setOfferPlayer(null); setOfferSearch(""); loadOpenOffers() }
                  setTimeout(() => setOfferStatus(null), 3000)
                }}>
                  Make Offer
                </Button>
              </div>
            )}
            {offerPlayer && offerPrice && (
              <p className="text-muted text-xs mt-2">Total: ${(parseFloat(offerPrice || "0") * parseInt(offerQty || "1")).toFixed(2)} (reserved from balance)</p>
            )}
            {offerStatus && <p className="text-primary text-sm mt-2">{offerStatus}</p>}
          </div>
          {/* Active offers — grouped by player */}
          <div className="bg-card border border-card-border rounded-lg p-5">
            <h3 className="text-lg font-bold text-foreground mb-4">All open offers</h3>
            {openOffers.length === 0 ? (
              <EmptyState
                icon={<SendHorizontal />}
                title="No open offers yet"
                description="Search for a player and place the first bid. Offers sit until a holder accepts or they expire."
                size="sm"
              />
            ) : (() => {
              // Group by player
              const grouped = new Map<string, typeof openOffers>()
              for (const oo of openOffers) {
                const key = oo.player_id
                if (!grouped.has(key)) grouped.set(key, [])
                grouped.get(key)!.push(oo)
              }
              return (
                <div className="space-y-2">
                  {[...grouped.entries()].map(([playerId, offers]) => {
                    const player = getPlayerById(playerId)
                    const topOffer = offers.reduce((max, o) => Number(o.price_per_card) > Number(max.price_per_card) ? o : max, offers[0])
                    return (
                      <button key={playerId} onClick={() => setOfferDetailPlayer(playerId)}
                        className="w-full bg-background rounded-xl px-4 py-3 flex items-center justify-between hover:bg-foreground/5 transition-colors text-left">
                        <div className="flex items-center gap-3">
                          {player && <PlayerCardComponent player={player} size="sm" />}
                          <div>
                            <p className="text-foreground text-sm font-bold">{player?.shortName || playerId}</p>
                            <p className="text-muted text-xs">{offers.length} offer{offers.length > 1 ? "s" : ""}</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-primary font-bold text-sm">Top: ${Number(topOffer.price_per_card).toFixed(2)}</p>
                          <p className="text-muted text-[11px]">per card</p>
                        </div>
                      </button>
                    )
                  })}
                </div>
              )
            })()}
          </div>
          </>
          )}
        </div>
      ) : tab === "barter" ? (
        <div>
          {/* Sub-tabs — default "On My Cards" (actionable incoming
              barters for players the user owns) so barters land in a
              high-signal list on first view, mirroring the Offers tab's
              default. "All Barters" is the full browse experience;
              "My Barters" is outgoing. */}
          <div className="flex gap-1 bg-background rounded-lg p-1 mb-4">
            <button onClick={() => setBarterSubTab("on-mine")} className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold", barterSubTab === "on-mine" ? "bg-card text-foreground" : "text-muted")}>On My Cards</button>
            <button onClick={() => setBarterSubTab("all")} className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold", barterSubTab === "all" ? "bg-card text-foreground" : "text-muted")}>All Barters</button>
            <button onClick={() => setBarterSubTab("mine")} className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold", barterSubTab === "mine" ? "bg-card text-foreground" : "text-muted")}>My Barters</button>
          </div>

          {barterSubTab === "on-mine" ? (() => {
            // Filter: other people's barters that want a player the
            // current user owns — the subset we can actually fulfil.
            const ownedPlayerIds = new Set(cards.map((c) => c.playerId))
            const incoming = barterOffers.filter(
              (b: BarterOffer) =>
                b.proposer_id !== userId &&
                ownedPlayerIds.has(b.wanted_player_id) &&
                b.status === "open",
            )
            return (
              <div className="bg-card border border-card-border rounded-lg p-5">
                <h3 className="text-foreground font-bold mb-3">Barters wanting your players</h3>
                {incoming.length === 0 ? (
                  <div className="text-center py-6">
                    <p className="text-muted text-sm mb-2">No one is currently offering a barter for any card you own.</p>
                    <Button variant="outline" size="sm" onClick={() => setBarterSubTab("all")}>Browse all barters</Button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {incoming.map((bo: BarterOffer) => {
                      const player = getPlayerById(bo.wanted_player_id)
                      return (
                        <div key={bo.id} className="bg-background rounded-xl px-4 py-3 border border-primary/20">
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-foreground text-sm font-bold">Wants: {player?.shortName || bo.wanted_player_id}</p>
                              <p className="text-muted text-xs">
                                Offering {bo.offeredCount ?? bo.offered_card_ids.length} card{(bo.offeredCount ?? bo.offered_card_ids.length) === 1 ? "" : "s"}
                                {bo.proposerName ? ` · ${bo.proposerName}` : ""}
                              </p>
                            </div>
                            <Button size="sm" variant="outline" onClick={() => setNegotiateOffer(bo)}>
                              Respond
                            </Button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })() : barterSubTab === "mine" ? (
            <div className="bg-card border border-card-border rounded-lg p-5">
              <h3 className="text-foreground font-bold mb-3">Your Active Barter Offers</h3>
              {barterOffers.filter((b: BarterOffer) => b.proposer_id === userId).length === 0 ? (
                <div className="text-center py-6">
                  <p className="text-muted text-sm mb-2">You haven&apos;t created any barter offers yet.</p>
                  <Button variant="outline" size="sm" onClick={() => setBarterSubTab("all")}>Browse Barters</Button>
                </div>
              ) : (
                <div className="space-y-2">
                  {barterOffers.filter((b: BarterOffer) => b.proposer_id === userId).map((bo: BarterOffer) => {
                    const player = getPlayerById(bo.wanted_player_id)
                    return (
                      <div key={bo.id} className="bg-background rounded-xl px-4 py-3 border border-primary/20">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="text-foreground text-sm font-bold">Want: {player?.shortName || bo.wanted_player_id}</p>
                            <p className="text-muted text-xs">Offering {bo.offeredCount} cards</p>
                            {bo.counter_status === "pending" && <span className="text-amber-400 text-[10px]">Counter-offer received!</span>}
                          </div>
                          <div className="flex gap-2">
                            <Button size="sm" variant="outline" onClick={() => setNegotiateOffer(bo)}>
                              {bo.counter_status === "pending" ? "View Counter" : "View"}
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => {
                              setConfirmAction({ title: "Cancel Barter", message: "Cancel this barter offer? This cannot be undone.", action: async () => {
                                await authFetch("/api/barter", { method: "POST", body: JSON.stringify({ action: "cancel-open-barter", userId, offerId: bo.id }) })
                                loadBarterOffers()
                              }})
                            }}>Cancel</Button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          ) : (
          <>
          <div className="bg-card border border-card-border rounded-lg p-5 mb-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-bold text-foreground">Barter Trading</h3>
              <span className="text-primary text-xs font-bold bg-primary/10 px-2 py-1 rounded-lg">0% Fee</span>
            </div>
            <p className="text-muted text-sm mb-4">Search for a player you want. Specify what cards you&apos;ll trade. Anyone with that card can accept.</p>

            {/* Search for wanted player */}
            <div className="mb-4">
              <label htmlFor="barter-want-search" className="text-muted text-xs block mb-1">I want this player:</label>
              <input id="barter-want-search" type="text" placeholder="Search player name..." value={offerSearch}
                onChange={(e) => { setOfferSearch(e.target.value); setOfferPlayer(null) }}
                className="w-full bg-background border border-card-border rounded-md px-4 py-2.5 text-foreground text-sm placeholder:text-muted focus:outline-none focus:border-primary" />
              {offerSearch.length >= 2 && !offerPlayer && (
                <div className="mt-2 bg-background border border-card-border rounded-md max-h-48 overflow-y-auto">
                  {ALL_PLAYERS.filter((p) => p.name.toLowerCase().includes(offerSearch.toLowerCase()) || p.shortName.toLowerCase().includes(offerSearch.toLowerCase())).slice(0, 8).map((p) => (
                    <button key={p.id} onClick={() => { setOfferPlayer(p.id); setOfferSearch(p.shortName); loadBarterOffers(p.id) }}
                      className="w-full text-left px-4 py-2 hover:bg-foreground/5 flex items-center gap-3 text-sm">
                      <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded text-foreground", p.position === "GK" ? "bg-yellow-500" : p.position === "DEF" ? "bg-blue-500" : p.position === "MID" ? "bg-green-500" : "bg-red-500")}>{p.position}</span>
                      <span className="text-foreground">{p.shortName}</span>
                      <span className="text-muted text-xs">{p.nationality}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Builder — shared with the composite modal. Handles the
                target preview, card grid, live weight meter, and
                submit. Ensures meter on this side matches the one the
                card owner sees when the offer lands. */}
            {offerPlayer && (() => {
              const wantedPlayer = ALL_PLAYERS.find((p) => p.id === offerPlayer)
              if (!wantedPlayer) return null
              if (cards.length === 0) {
                return (
                  <div className="text-center py-6 bg-background rounded-xl">
                    <p className="text-muted text-sm mb-3">You don&apos;t have any cards yet.</p>
                    <Button size="sm" onClick={() => window.location.href = "/profile"}>Claim Pack</Button>
                  </div>
                )
              }
              return (
                <>
                  <BarterBuilder
                    targetPlayer={wantedPlayer}
                    userCards={cards}
                    submitLabel="Post barter"
                    onSubmit={async (ids) => {
                      if (!userId) return
                      setOfferStatus("Creating barter offer...")
                      try {
                        const res = await authFetch("/api/barter", {
                          method: "POST",
                          body: JSON.stringify({ action: "create-open-barter", userId, wantedPlayerId: offerPlayer, offeredCardIds: ids }),
                        })
                        const data = await res.json()
                        if (data.success) {
                          setOfferStatus("Barter offer posted! Anyone with this card can accept.")
                          setBarterSelected(new Set())
                          setOfferSearch("")
                          setOfferPlayer(null)
                          loadBarterOffers()
                        } else {
                          setOfferStatus(data.error || "Failed")
                        }
                      } catch { setOfferStatus("Failed to create barter offer") }
                      setTimeout(() => setOfferStatus(null), 4000)
                    }}
                  />
                  {offerStatus && <p className="text-primary text-sm mt-2 text-center">{offerStatus}</p>}
                </>
              )
            })()}
          </div>

          {/* Barter offers — grouped by player */}
          <div className="bg-card border border-card-border rounded-lg p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-foreground font-bold">Barter Offers</h3>
              <Button size="sm" variant="outline" onClick={() => loadBarterOffers(offerPlayer || undefined)}>Refresh</Button>
            </div>
            {barterLoadError && (
              <p className="text-state-danger text-sm mb-3">{barterLoadError}</p>
            )}
            {barterOffers.length === 0 && !barterLoadError ? (
              <EmptyState
                icon={<Handshake />}
                title="No barter offers yet"
                description="Trade cards directly with other players — no fees, no money, just swap."
                size="sm"
              />
            ) : (() => {
              // Group offers by wanted player
              const grouped = new Map<string, any[]>()
              for (const bo of barterOffers) {
                const key = bo.wanted_player_id
                if (!grouped.has(key)) grouped.set(key, [])
                grouped.get(key)!.push(bo)
              }
              return (
                <div className="space-y-2">
                  {[...grouped.entries()].map(([playerId, offers]) => {
                    const player = getPlayerById(playerId)
                    return (
                      <button
                        key={playerId}
                        onClick={() => setBarterDetailPlayer(playerId)}
                        className="w-full bg-background rounded-xl px-4 py-3 flex items-center justify-between hover:bg-foreground/5 transition-colors text-left"
                      >
                        <div className="flex items-center gap-3">
                          {player && <PlayerCardComponent player={player} size="sm" />}
                          <div>
                            <p className="text-foreground text-sm font-bold">{player?.shortName || playerId}</p>
                            <p className="text-muted text-xs">{offers.length} offer{offers.length > 1 ? "s" : ""}</p>
                          </div>
                        </div>
                        <span className="text-muted text-xs">View &rarr;</span>
                      </button>
                    )
                  })}
                </div>
              )
            })()}
            </div>
          </>
          )}

          {/* Negotiation modal */}
          {negotiateOffer && (
            <BarterNegotiate
              offer={{ ...negotiateOffer, proposerName: negotiateOffer.proposerName || "Unknown" }}
              onClose={() => setNegotiateOffer(null)}
              onAction={() => { loadBarterOffers(offerPlayer || undefined) }}
            />
          )}
        </div>
      ) : (
        <>
          {/* Trending */}
          <div className="mb-6">
            <h3 className="text-lg font-bold text-foreground mb-3">Trending</h3>
            <div className="flex gap-3 overflow-x-auto pb-2">
              {trending.map((listing) => (
                <div key={listing.cardId} className="flex-shrink-0">
                  <PlayerCardComponent
                    player={listing.card.player}
                    card={listing.card}
                    size="sm"
                    showPrice
                    price={listing.price}
                    onClick={() => setSelectedListing(listing)}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Filters — Stadium DNA in three stacked rows.
              1. Search row: ink-raised input with mono-uppercase
                 placeholder + leading Search glyph, sort select
                 pulled to the right as the same chip family.
              2. Position row: 5-col grid (ALL/GK/DEF/MID/FWD).
              3. Player-category row: 5-col grid (ALL/WC/Elite/1st/
                 Squad).
              Both pill rows share the same grid template so every
              chip is uniform in width. Active state forces ink-black
              via inline style so it can't be overridden by the
              global text-foreground inheritance. */}
          <div className="mb-5 space-y-2.5">
            {/* Search row */}
            <div className="flex gap-2">
              <div className="flex-1 flex items-center gap-2.5 px-3 h-10 border border-border-soft bg-surface-raised">
                <Search className="w-4 h-4 text-muted flex-shrink-0" strokeWidth={1.75} />
                <input
                  type="text"
                  placeholder={`Search ${totalListings.toLocaleString()} listings...`}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="flex-1 min-w-0 bg-transparent text-foreground text-sm placeholder:font-mono placeholder:uppercase placeholder:text-[11px] placeholder:tracking-[0.14em] placeholder:text-muted focus:outline-none"
                />
              </div>
              <SortMenu
                value={sortBy as SortKey}
                onChange={(next) => setSortBy(next as SortBy)}
              />
            </div>

            {/* Sort hint — shows the current sort axis with a one-tap
                clear when it differs from the default. Helps users who
                applied a deep-stack sort (Goals · Cristiano's, etc.)
                remember what's active when they scroll. */}
            {sortBy !== "rating-high" && (
              <div className="flex items-center gap-2 text-[11px] mono uppercase tracking-[0.06em] text-muted">
                <span>Sorted by</span>
                <span className="text-text-primary">{getSortLabel(sortBy)}</span>
                <button
                  type="button"
                  onClick={() => setSortBy("rating-high")}
                  className="ml-auto text-[11px] hover:text-text-primary transition-colors"
                  aria-label="Clear sort"
                >
                  Clear
                </button>
              </div>
            )}

            {/* Position grid — uniform widths via 5-col grid. */}
            <div className="grid grid-cols-5 gap-1.5">
              {(["ALL", "GK", "DEF", "MID", "FWD"] as const).map((pos) => {
                const active = posFilter === pos
                return (
                  <button
                    key={pos}
                    onClick={() => setPosFilter(pos)}
                    className={cn(
                      "mono uppercase text-[11px] tracking-[0.12em] font-bold px-2 py-2 border transition-colors text-center",
                      active
                        ? "bg-paper border-paper"
                        : "border-border-soft text-muted hover:text-foreground",
                    )}
                    style={active ? { color: "var(--ink)" } : undefined}
                  >
                    {pos}
                  </button>
                )
              })}
            </div>

            {/* Player-category grid — same template as position so the
                pill widths line up exactly. Short labels avoid the
                truncation that "World Class" / "Squad Player" would
                otherwise cause inside narrow cells. */}
            <div className="grid grid-cols-5 gap-1.5">
              {([
                { key: "ALL" as const,           label: "ALL" },
                { key: "world-class" as const,   label: "WC" },
                { key: "elite" as const,         label: "Elite" },
                { key: "first-team" as const,    label: "1st" },
                { key: "squad-player" as const,  label: "Squad" },
              ]).map(({ key, label }) => {
                const active = rarityFilter === key
                return (
                  <button
                    key={key}
                    onClick={() => setRarityFilter(key)}
                    className={cn(
                      "mono uppercase text-[11px] tracking-[0.12em] font-bold px-2 py-2 border transition-colors text-center",
                      active
                        ? "bg-paper border-paper"
                        : "border-border-soft text-muted hover:text-foreground",
                    )}
                    style={active ? { color: "var(--ink)" } : undefined}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </div>

          {isLoading ? (
            <>
              <Skeleton className="h-4 w-24 mb-4" />
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="space-y-2">
                    <Skeleton className="aspect-[3/4] w-full rounded-xl" />
                    <Skeleton className="h-3 w-3/4 mx-auto" />
                    <Skeleton className="h-3 w-1/2 mx-auto" />
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              {(() => {
                // Player-row pattern (design spec round 2 §6). Build a
                // unified row list across ALL_PLAYERS so 0-listings
                // players render too. Apply the same search / position /
                // rank filters as before; "Listed only" toggle hides the
                // 0-listings rows when on.
                const grouped = new Map(groupedListings.map((g) => [g.playerId, g]))
                const candidatePlayers = ALL_PLAYERS.filter((p) => {
                  if (search) {
                    const q = search.toLowerCase()
                    if (!p.shortName.toLowerCase().includes(q) && !p.name.toLowerCase().includes(q) && !p.nationality.toLowerCase().includes(q)) return false
                  }
                  if (posFilter !== "ALL" && !getPlayerPositions(p).includes(posFilter)) return false
                  if (rarityFilter !== "ALL" && p.rank !== rarityFilter) return false
                  return true
                })
                const rows = candidatePlayers
                  .filter((p) => !listedOnly || grouped.has(p.id))
                  .map((p) => ({
                    player: p,
                    listings: grouped.get(p.id)?.listings ?? [],
                  }))
                // Sort. Floor sorts always push unlisted rows to the
                // bottom (regardless of low/high direction) — for "low"
                // they'd otherwise sort first because they read as
                // POSITIVE_INFINITY; for "high" they'd sort first as
                // INFINITY-greater-than-anything. Stat sorts read
                // null values as 0 so pre-tournament rows tie at the
                // bottom of descending lists.
                const statValue = (id: string, key: keyof PlayerBrowseStats): number => {
                  const s = playerStats[id]
                  if (!s) return 0
                  const v = s[key]
                  return v == null ? 0 : Number(v)
                }
                rows.sort((a, b) => {
                  const aHas = a.listings.length > 0
                  const bHas = b.listings.length > 0
                  switch (sortBy) {
                    case "floor-low": {
                      if (!aHas && !bHas) return 0
                      if (!aHas) return 1
                      if (!bHas) return -1
                      return a.listings[0].price - b.listings[0].price
                    }
                    case "floor-high": {
                      if (!aHas && !bHas) return 0
                      if (!aHas) return 1
                      if (!bHas) return -1
                      return b.listings[0].price - a.listings[0].price
                    }
                    case "rating-high":
                      return b.player.rating - a.player.rating
                    case "rating-low":
                      return a.player.rating - b.player.rating
                    case "points-all":
                    case "points-last-round":
                      return statValue(b.player.id, "points") - statValue(a.player.id, "points")
                    case "goals-all":
                    case "goals-last-round":
                      return statValue(b.player.id, "goals") - statValue(a.player.id, "goals")
                    case "assists-all":
                    case "assists-last-round":
                      return statValue(b.player.id, "assists") - statValue(a.player.id, "assists")
                    case "saves-all":
                    case "saves-last-round":
                      return statValue(b.player.id, "saves") - statValue(a.player.id, "saves")
                    case "defense-all":
                    case "defense-last-round":
                      // Composite of tackles + interceptions so the
                      // sort reflects "defensive workload" rather than
                      // tackles alone.
                      return (
                        statValue(b.player.id, "tackles") + statValue(b.player.id, "interceptions")
                        - statValue(a.player.id, "tackles") - statValue(a.player.id, "interceptions")
                      )
                    case "cards-all":
                    case "cards-last-round":
                      // Yellows + 2× reds so red-prone players surface
                      // above yellow-only equivalents.
                      return (
                        statValue(b.player.id, "yellowCards") + 2 * statValue(b.player.id, "redCards")
                        - statValue(a.player.id, "yellowCards") - 2 * statValue(a.player.id, "redCards")
                      )
                    case "passing-all":
                    case "passing-last-round":
                      // chances-created sort was renamed to passing;
                      // legacy URL aliases are normalised upstream by
                      // normalizeSort() so we only need the new key
                      // here.
                      return statValue(b.player.id, "passCompletionPct") - statValue(a.player.id, "passCompletionPct")
                    case "setpieces-all":
                    case "setpieces-last-round":
                      // Setpieces source not tracked yet — fall back to
                      // total points so the list still has a meaningful
                      // order when the sort is selected.
                      return statValue(b.player.id, "points") - statValue(a.player.id, "points")
                    default:
                      return 0
                  }
                })
                const visible = rows.slice(0, displayCount)
                return (
                  <>
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <p className="mono uppercase text-[11px] text-muted tracking-[0.14em]">
                        {rows.length} player{rows.length !== 1 ? "s" : ""} · {filtered.length} listing{filtered.length !== 1 ? "s" : ""}
                      </p>
                      <button
                        type="button"
                        onClick={() => setListedOnly((v) => !v)}
                        role="switch"
                        aria-checked={listedOnly}
                        className={cn(
                          "inline-flex items-center gap-1.5 mono uppercase text-[10px] tracking-[0.06em] font-semibold",
                          "px-3 py-1.5 rounded-md border transition-colors",
                          listedOnly
                            ? "border-primary/40 bg-primary/10 text-primary"
                            : "border-border-subtle text-muted hover:text-text-primary",
                        )}
                      >
                        <span
                          className={cn(
                            "w-2 h-2 rounded-full",
                            listedOnly ? "bg-primary" : "bg-muted/40",
                          )}
                        />
                        Listed only
                      </button>
                    </div>

                    <div className="-mx-5 md:-mx-10 border-y border-border-subtle bg-surface-base">
                      {visible.map(({ player, listings: rowListings }) => (
                        <MarketPlayerRow
                          key={player.id}
                          player={player}
                          listings={rowListings}
                          stats={playerStats[player.id]}
                          sortBy={sortBy as SortKey}
                          onListingClick={setSelectedListing}
                          onPreviewClick={(p) => {
                            // Synthesised preview per spec — modal renders
                            // face/stats/bio normally with no listing.
                            setPreviewListing({
                              cardId: `preview:${p.id}`,
                              playerId: p.id,
                              sellerId: "",
                              sellerName: "",
                              price: 0,
                              mintNumber: 0,
                              offerCount: 0,
                              highestOffer: null,
                              listExpiresAt: null,
                              card: {
                                id: `preview:${p.id}`,
                                playerId: p.id,
                                player: p,
                                mintNumber: 0,
                                ownerId: "",
                                isListed: false,
                                acquiredAt: new Date(),
                              },
                            })
                          }}
                        />
                      ))}
                    </div>

                    {rows.length > displayCount && (
                      <div className="mt-6 text-center">
                        <Button
                          variant="outline"
                          onClick={() => setDisplayCount((n) => n + 36)}
                        >
                          Load more ({rows.length - displayCount} remaining)
                        </Button>
                      </div>
                    )}
                  </>
                )
              })()}

              {filtered.length === 0 && listings.length === 0 && (
                <EmptyState
                  icon={<Store />}
                  title="Nobody's listed yet"
                  description="Be first. Head to My Cards, pick one, set a price — you set the floor."
                  action={
                    <Button variant="outline" size="sm" onClick={() => setTab("my-cards")}>
                      Go to my cards
                    </Button>
                  }
                />
              )}
              {filtered.length === 0 && listings.length > 0 && (
                <EmptyState
                  icon={<Search />}
                  title="No listings match your filters"
                  description="Try widening your search or clearing the position / rank filters."
                  action={
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { setSearch(""); setPosFilter("ALL"); setRarityFilter("ALL") }}
                    >
                      Clear filters
                    </Button>
                  }
                />
              )}
            </>
          )}
        </>
      )}

      {/* Group picker — shown when a Browse tile has multiple listings for
          the same player. Other sellers' listings are the primary buy list;
          if the viewer is also selling copies of this player we split those
          off into their own section with update/cancel entry points. The
          footer CTA flips between "Make Offer" and "Edit Offer ($X)" based
          on whether the viewer already has an open offer on the player. */}
      {listingGroupPicker && listingGroupPicker.length > 0 && (() => {
        const mine = listingGroupPicker.filter((l) => l.sellerId === userId)
        const others = listingGroupPicker.filter((l) => l.sellerId !== userId)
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
        const floor = [...others].sort((a, b) => a.price - b.price)[0] ?? listingGroupPicker[0]
        const playerName = listingGroupPicker[0].card.player.shortName
        // Row height is ~h-14 (56px) with an 8px space-y gap — show 4 rows.
        const visibleRowPx = 56
        const gapPx = 8
        const maxHeight = sortedOthers.length > 4 ? visibleRowPx * 4 + gapPx * 3 : undefined
        // A viewer who owns a copy of this player should see the CTA swap to
        // whatever action matches their offer state; otherwise show Make Offer
        // (but suppress the CTA entirely if they're only a seller and have no
        // offer — there's nothing to do on the player-level side).
        const iOwnACopy = cards.some((c) => c.playerId === listingGroupPicker[0].playerId)
        const canMakeOffer = !iOwnACopy || !!pickerMyOffer
        return (
          <div
            className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
            onClick={() => setListingGroupPicker(null)}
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
                    onChange={(e) => setPickerSort(e.target.value as typeof pickerSort)}
                    className="bg-background border border-card-border rounded-lg text-[11px] text-muted px-2 py-1 focus:outline-none focus:border-primary"
                  >
                    <option value="price-asc">Price ↑</option>
                    <option value="price-desc">Price ↓</option>
                    <option value="mint-asc">Mint # ↑</option>
                    <option value="mint-desc">Mint # ↓</option>
                  </select>
                </div>
                <p className="text-muted text-xs mb-4">
                  {listingGroupPicker.length} listing{listingGroupPicker.length === 1 ? "" : "s"}
                  {sortedOthers.length > 0 && !iOwnACopy && " — pick one to buy, or make an offer on any copy"}
                  {sortedOthers.length > 0 && iOwnACopy && " — pick one to buy"}
                  {sortedOthers.length === 0 && mine.length > 0 && " — only your listings for this player"}
                </p>

                {sortedOthers.length > 0 && (
                  <div className="space-y-2 overflow-y-auto pr-1" style={{ maxHeight }}>
                    {sortedOthers.map((l) => (
                      <button
                        key={l.cardId}
                        onClick={() => { setSelectedListing(l); setListingGroupPicker(null) }}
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
                          onClick={() => { setSelectedListing(l); setListingGroupPicker(null) }}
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
                    onClick={() => { setOfferModalListing(floor); setListingGroupPicker(null) }}
                    className="w-full mt-4 bg-primary/10 border border-primary/20 rounded-xl py-2.5 text-primary text-sm font-semibold hover:bg-primary/20 transition-colors"
                  >
                    {pickerMyOffer
                      ? `Edit Offer ($${pickerMyOffer.amount.toFixed(2)})`
                      : `Make Offer on Any ${playerName}`}
                  </button>
                )}
              </div>
              <button
                onClick={() => setListingGroupPicker(null)}
                className="w-full py-3 text-muted text-sm hover:text-foreground transition-colors border-t border-card-border"
              >
                Close
              </button>
            </div>
          </div>
        )
      })()}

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

      {barterDetailPlayer && (() => {
        const detailPlayer = getPlayerById(barterDetailPlayer)
        const playerOffers = barterOffers
          .filter((bo: BarterOffer) => bo.wanted_player_id === barterDetailPlayer)
          .sort((a: BarterOffer, b: BarterOffer) => (b.perceivedValue || 0) - (a.perceivedValue || 0))
        const iOwnThisCard = cards.some((c) => c.playerId === barterDetailPlayer)

        return (
          <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4" onClick={() => setBarterDetailPlayer(null)}>
            <div className="bg-card border border-card-border rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              {/* Wanted player — centered */}
              <div className="pt-6 text-center">
                <h3 className="text-lg font-bold text-foreground mb-3">{detailPlayer?.name || barterDetailPlayer}</h3>
                <div className="flex justify-center">
                  {detailPlayer && <PlayerCardComponent player={detailPlayer} size="md" />}
                </div>
              </div>

              {/* Swap arrows */}
              <div className="flex items-center justify-between px-12 py-2">
                <span className="text-2xl text-muted">&#8595;</span>
                <span className="text-muted text-xs font-bold uppercase tracking-wider">swap</span>
                <span className="text-2xl text-muted">&#8593;</span>
              </div>

              {/* Offers carousel */}
              {playerOffers.length === 0 ? (
                <div className="px-6 pb-4 text-center">
                  <p className="text-muted text-sm py-4">No barter offers yet for this player.</p>
                </div>
              ) : (
                <BarterCarousel
                  offers={playerOffers}
                  iOwnThisCard={iOwnThisCard}
                  userId={userId}
                  cards={cards}
                  detailPlayer={detailPlayer}
                  barterDetailPlayer={barterDetailPlayer}
                  onNegotiate={(bo) => { setBarterDetailPlayer(null); setNegotiateOffer(bo) }}
                  onAccept={(bo) => {
                    setConfirmAction({ title: "Accept Trade", message: `Accept this barter? You will trade your ${detailPlayer?.shortName} for ${bo.offeredCount} cards.`, action: async () => {
                      const myCard = cards.find((c) => c.playerId === barterDetailPlayer)
                      if (!myCard || !userId) return
                      const res = await authFetch("/api/barter", { method: "POST", body: JSON.stringify({ action: "accept-open-barter", userId, offerId: bo.id, cardId: myCard.id }) })
                      const data = await res.json().catch(() => ({}))
                      // Flag on-chain failures so the user can retry from the
                      // barter-negotiate modal instead of silently leaving
                      // NFTs unsynced.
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

              <button onClick={() => setBarterDetailPlayer(null)} className="w-full py-3 text-muted text-sm hover:text-foreground transition-colors border-t border-card-border">Close</button>
            </div>
          </div>
        )
      })()}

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

// Offer detail modal — proper component so OfferRowsCarousel state doesn't reset on parent re-renders
function OfferDetailModal({ playerId, onClose, userId, cards, openOffers, onRefresh, setConfirmAction }: {
  playerId: string
  onClose: () => void
  userId: string | null
  cards: PlayerCard[]
  openOffers: OpenOffer[]
  onRefresh: () => void
  setConfirmAction: (a: { title: string; message: string; action: () => void } | null) => void
}) {
  const detailPlayer = getPlayerById(playerId)
  const authFetch = useAuthFetch()
  const playerOffers = openOffers
    .filter((oo) => oo.player_id === playerId)
    .sort((a, b) => Number(b.price_per_card) - Number(a.price_per_card))
  const iOwnThisCard = cards.some((c) => c.playerId === playerId)
  const myOffer = playerOffers.find((oo) => oo.buyer_id === userId)

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4" onClick={onClose}>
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
          cards={cards}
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

// Carousel sub-component for barter offer detail modal
function BarterCarousel({ offers, iOwnThisCard, userId, cards, detailPlayer, barterDetailPlayer, onNegotiate, onAccept, onMakeOffer, hasMyOffer }: {
  offers: BarterOffer[]
  iOwnThisCard: boolean
  userId: string | null
  cards: PlayerCard[]
  detailPlayer: Player | undefined
  barterDetailPlayer: string
  onNegotiate: (bo: BarterOffer) => void
  onAccept: (bo: BarterOffer) => void
  onMakeOffer: () => void
  hasMyOffer: boolean
}) {
  const [idx, setIdx] = useState(0)
  const offer = offers[idx]
  if (!offer) return null

  const isMyOffer = offer.proposer_id === userId

  return (
    <div className="px-6 pb-4">
      {/* Navigation dots + arrows */}
      {offers.length > 1 && (
        <div className="flex items-center justify-between mb-3">
          <button onClick={() => setIdx(Math.max(0, idx - 1))} disabled={idx === 0}
            className={cn("text-2xl px-2", idx === 0 ? "text-muted/30" : "text-foreground hover:text-primary")}>&#8249;</button>
          <div className="flex gap-1.5">
            {offers.map((_, i) => (
              <button key={i} onClick={() => setIdx(i)}
                className={cn("w-2 h-2 rounded-full transition-all", i === idx ? "bg-primary w-4" : "bg-muted/30")} />
            ))}
          </div>
          <button onClick={() => setIdx(Math.min(offers.length - 1, idx + 1))} disabled={idx === offers.length - 1}
            className={cn("text-2xl px-2", idx === offers.length - 1 ? "text-muted/30" : "text-foreground hover:text-primary")}>&#8250;</button>
        </div>
      )}

      {/* Offered cards */}
      <div className="bg-background rounded-xl p-4">
        <div className="flex flex-wrap gap-2 justify-center mb-3">
          {(offer.offeredCards || []).map((c: { playerId: string; playerName: string; rank: string; position: string; rating: number }, i: number) => {
            const player = getPlayerById(c.playerId)
            return player ? <PlayerCardComponent key={i} player={player} size="sm" /> : null
          })}
          {(!offer.offeredCards || offer.offeredCards.length === 0) && (
            <p className="text-muted text-sm">{offer.offeredCount} cards offered</p>
          )}
        </div>
        <p className="text-right text-muted text-xs">
          {isMyOffer ? "Your offer" : `by ${offer.proposerName}`}
          {offer.counter_status === "pending" && <span className="text-amber-400 ml-2">Counter pending</span>}
        </p>
      </div>

      {/* Action buttons */}
      <div className="mt-4">
        {isMyOffer ? (
          // My own offer — always show View / Edit
          <Button variant="outline" className="w-full" onClick={() => onNegotiate(offer)}>
            View / Edit
          </Button>
        ) : iOwnThisCard ? (
          // I own the wanted card — Accept or Negotiate this specific offer
          <div className="flex gap-3">
            <Button className="flex-1" onClick={() => onAccept(offer)}>Accept</Button>
            <Button variant="outline" className="flex-1" onClick={() => onNegotiate(offer)}>Negotiate</Button>
          </div>
        ) : hasMyOffer ? (
          // I already have my own offer for this player — show nothing
          null
        ) : (
          // Neutral viewer — can make their own offer
          <Button variant="outline" className="w-full" onClick={onMakeOffer}>
            Make Barter Offer for {detailPlayer?.shortName}
          </Button>
        )}
      </div>

      {/* Offer counter */}
      {offers.length > 1 && (
        <p className="text-center text-muted text-[11px] mt-3">Offer {idx + 1} of {offers.length} (sorted by value)</p>
      )}
    </div>
  )
}

// Offer rows carousel — shows monetary offers in pages of 5 with inline edit/create
function OfferRowsCarousel({ offers, iOwnThisCard, userId, cards, myOffer, onAccept, playerId, onRefresh }: {
  offers: OpenOffer[]
  iOwnThisCard: boolean
  userId: string | null
  cards: PlayerCard[]
  myOffer: OpenOffer | undefined
  onAccept: (oo: OpenOffer) => void
  playerId: string
  onRefresh: () => void
}) {
  const [page, setPage] = useState(0)
  const [editingOffer, setEditingOffer] = useState<any>(null) // inline edit state
  const [showMakeOffer, setShowMakeOffer] = useState(false) // inline create state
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

// --------------------------------------------------------------------------
// MarketListRow — mobile flat-list row (v2 MPlayerRow pattern).
// 44×44 rank-bordered rating tile + name/club/rank stack + right-aligned
// serif price and offer / copy count. Denser than a card grid; the primary
// market-scan pattern at phone widths.
function MarketListRow({ player, price, offerCount, copyCount, onClick }: {
  player: Player
  price: number
  offerCount: number
  copyCount: number
  onClick: () => void
}) {
  const nation = getNationGradient(player.nationalityCode)
  const rankColor =
    player.rank === "world-class"  ? "var(--rank-worldclass)" :
    player.rank === "elite"        ? "var(--rank-elite)" :
    player.rank === "first-team"   ? "var(--rank-firstteam)" :
                                     "var(--rank-squad)"

  return (
    <button
      onClick={onClick}
      className="flex items-center gap-3 w-full px-4 py-2.5 bg-transparent text-left hover:bg-surface-elevated/50 transition-colors"
    >
      <div
        className="w-11 h-11 rounded-[8px] flex flex-col items-center justify-center flex-shrink-0 relative overflow-hidden"
        style={{
          background: `linear-gradient(135deg, ${nation.from}55 0%, ${nation.to}66 100%)`,
          border: `1.25px solid ${rankColor}`,
        }}
      >
        <span
          className="serif tab text-[22px] leading-[0.9]"
          style={{ color: rankColor }}
        >
          {player.rating}
        </span>
        <span
          className="mono text-[7.5px] font-bold mt-0.5"
          style={{
            color: "rgba(255,255,255,0.6)",
            letterSpacing: "0.08em",
          }}
        >
          {player.position}
        </span>
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-[15px] font-semibold text-text-primary truncate">
            {player.shortName}
          </span>
          {copyCount > 1 && (
            <span className="mono tab text-[10px] text-muted flex-shrink-0">×{copyCount}</span>
          )}
        </div>
        <div className="flex items-center gap-2 mt-0.5">
          <span className="mono text-[10px] text-muted uppercase tracking-[0.06em] truncate">
            {player.nationality}
          </span>
          <span className="w-[2px] h-[2px] rounded-full bg-text-quaternary flex-shrink-0" />
          <span
            className="mono text-[10px] tracking-[0.08em] font-semibold"
            style={{ color: rankColor }}
          >
            {RANK_LABELS[player.rank].toUpperCase()}
          </span>
        </div>
      </div>

      <div className="text-right flex-shrink-0">
        <div className="serif tab text-[18px] leading-none text-text-primary">
          ${price.toFixed(0)}
        </div>
        <div
          className={cn(
            "mono text-[10px] mt-[3px] tracking-[0.04em]",
            offerCount > 0 ? "text-primary" : "text-muted",
          )}
        >
          {offerCount > 0 ? `${offerCount} offer${offerCount > 1 ? "s" : ""}` : "floor"}
        </div>
      </div>
    </button>
  )
}

// ─────────────────────────────────────────────────────────────────
// ActivityFeed — marketplace "Activity" tab.
// Pulls real trade history from /api/activity. Two filter axes:
//   scope:  All  ↔  Mine     (Mine includes trades you bought OR sold)
//   since:  24h  ↔  7d  ↔  All
// One list of trade rows. Each row clicks through to the player floor
// so users can navigate from "X just sold for $Y" → that player's
// current listings in one tap.
// ─────────────────────────────────────────────────────────────────

type ActivityScope = "all" | "mine"
type ActivitySince = "24h" | "7d" | "all"

interface ActivityRow {
  id: string
  cardId: string
  playerId: string | null
  playerName: string
  rating: number
  rank: PlayerRank
  position: Position | null
  nationalityCode: string | null
  price: number
  buyerId: string
  buyerName: string
  sellerId: string
  sellerName: string
  tradedAt: string
  mintNumber: number | null
}

function relTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  if (ms < 60_000)             return "just now"
  if (ms < 3600_000)           return `${Math.floor(ms / 60_000)}m ago`
  if (ms < 86_400_000)         return `${Math.floor(ms / 3600_000)}h ago`
  return `${Math.floor(ms / 86_400_000)}d ago`
}

function ActivityFeed() {
  const { isAuthenticated, login } = useAuth()
  const { userId } = useAppStore()
  const authFetch = useAuthFetch()
  const router = useRouter()

  const [scope, setScope] = useState<ActivityScope>("all")
  const [since, setSince] = useState<ActivitySince>("all")
  const [trades, setTrades] = useState<ActivityRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      setLoading(true)
      setError(null)
      const params = new URLSearchParams({ scope, since, limit: "50" })
      try {
        // `mine` requires auth — use authFetch so the JWT rides along.
        const res = scope === "mine"
          ? await authFetch(`/api/activity?${params}`)
          : await fetch(`/api/activity?${params}`)
        const data = await res.json()
        if (cancelled) return
        if (!res.ok) {
          setError(typeof data.error === "string" ? data.error : `HTTP ${res.status}`)
          setTrades([])
        } else {
          setTrades(data.trades || [])
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err))
          setTrades([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    run()
    return () => { cancelled = true }
  }, [scope, since, authFetch])

  // "Mine" without auth: prompt sign-in.
  if (scope === "mine" && !isAuthenticated) {
    return (
      <div className="text-center py-12">
        <p className="text-muted text-sm mb-4">Sign in to see your own activity.</p>
        <Button onClick={login}>Sign in</Button>
      </div>
    )
  }

  return (
    <div>
      {/* Filter row — scope toggle + since chips. Mono-uppercase
          paper-on-ink active state, matching the Browse filter row. */}
      <div className="flex flex-wrap gap-2 mb-4">
        {(["all", "mine"] as const).map((s) => {
          const active = scope === s
          return (
            <button
              key={s}
              onClick={() => setScope(s)}
              className={cn(
                "mono uppercase text-[11px] tracking-[0.12em] font-bold px-3 py-1.5 border transition-colors",
                active ? "bg-paper border-paper" : "border-border-soft text-muted hover:text-foreground",
              )}
              style={active ? { color: "var(--ink)" } : undefined}
            >
              {s === "all" ? "All" : "Mine"}
            </button>
          )
        })}
        <span className="w-px h-4 bg-border-soft self-center mx-1" aria-hidden />
        {(["24h", "7d", "all"] as const).map((s) => {
          const active = since === s
          return (
            <button
              key={s}
              onClick={() => setSince(s)}
              className={cn(
                "mono uppercase text-[11px] tracking-[0.12em] font-bold px-3 py-1.5 border transition-colors",
                active ? "bg-paper border-paper" : "border-border-soft text-muted hover:text-foreground",
              )}
              style={active ? { color: "var(--ink)" } : undefined}
            >
              {s === "all" ? "All time" : s === "24h" ? "24h" : "7 days"}
            </button>
          )
        })}
      </div>

      {/* Status line — count or loading state. */}
      <p className="mono uppercase text-[11px] text-muted tracking-[0.14em] mb-3">
        {loading ? "Loading…" : trades ? `${trades.length} trade${trades.length === 1 ? "" : "s"}` : ""}
      </p>

      {error && (
        <div className="bg-state-danger/10 border border-state-danger/30 rounded-md px-4 py-3 mb-4 text-sm text-state-danger">
          {error}
        </div>
      )}

      {!loading && trades && trades.length === 0 && !error && (
        <EmptyState
          icon={<Store />}
          title="No trades yet"
          description={scope === "mine"
            ? "You haven't bought or sold anything in this window."
            : "No trades match these filters."}
          size="sm"
        />
      )}

      {/* Trade list. Each row: rating chip · player+meta · price+rel-time.
          Buyer / seller surfaced beneath the player line so the row reads
          as a one-line story. */}
      {trades && trades.length > 0 && (
        <div className="border border-border-subtle bg-surface-base divide-y divide-border-subtle">
          {trades.map((t) => {
            const youBought = userId && t.buyerId === userId
            const youSold   = userId && t.sellerId === userId
            const sideTag   = youBought ? "BOUGHT" : youSold ? "SOLD" : null
            const rankColor =
              t.rank === "world-class"  ? "var(--rank-worldclass)" :
              t.rank === "elite"        ? "var(--rank-elite)" :
              t.rank === "first-team"   ? "var(--rank-firstteam)" :
                                          "var(--rank-squad)"
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  if (t.playerId) router.push(`/marketplace?q=${encodeURIComponent(t.playerName)}`)
                }}
                className="hover-lift w-full grid grid-cols-[44px_1fr_auto] gap-3 px-4 py-3 items-center text-left"
              >
                <div
                  className="w-11 h-11 mono tab font-display flex items-center justify-center text-[16px] font-bold"
                  style={{ color: rankColor, border: `1.25px solid ${rankColor}`, background: "var(--surface-raised)" }}
                >
                  {t.rating}
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="text-[13px] text-foreground font-semibold truncate">{t.playerName}</span>
                    {sideTag && (
                      <span className="mono uppercase text-[9px] tracking-[0.12em] font-bold text-primary">
                        {sideTag}
                      </span>
                    )}
                  </div>
                  <div className="mono uppercase text-[11px] text-muted tracking-[0.08em] mt-0.5 truncate">
                    {t.sellerName} → {t.buyerName} · {relTime(t.tradedAt)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="serif tab text-[18px] leading-none text-foreground">${t.price.toFixed(2)}</div>
                  {t.mintNumber != null && (
                    <div className="mono text-[9px] text-muted mt-1 tracking-[0.06em]">№ {String(t.mintNumber).padStart(4, "0")}</div>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Stats strip cell — uniform 2-line layout regardless of label
// length so "Season Pool" and "24hr Vol" don't push the value rows
// to different baselines. The eyebrow row reserves space for two
// lines via min-h; values are pinned to the bottom.
function StatStripCell({
  label, value, tone,
}: {
  label: string
  value: string
  tone?: "brand"
}) {
  return (
    <div className="bg-surface-raised px-3 py-3 md:px-[18px] md:py-[14px] flex flex-col justify-between min-h-[78px] md:min-h-[88px]">
      <div className="eyebrow text-[9px] leading-tight">{label}</div>
      <div
        className="serif tab text-[18px] md:text-2xl leading-none mt-1.5"
        style={{ color: tone === "brand" ? "var(--brand)" : "var(--text-primary)" }}
      >
        {value}
      </div>
    </div>
  )
}

