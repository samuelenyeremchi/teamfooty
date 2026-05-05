"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useState } from "react"
import {
  ShoppingCart,
  Trophy,
  Users as UsersIcon,
  Store,
  Flame,
  Handshake,
  ChevronRight,
} from "lucide-react"
import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { CompositeCardModal } from "@/components/ui/composite-card-modal"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { usePrizePool } from "@/lib/use-prize-pool"
import { ALL_PLAYERS } from "@/data/players"
import { cn } from "@/lib/utils"
import { WORLD_CUP_START, getCountdown, formatCurrency } from "@/lib/utils"
import { Skeleton } from "@/components/ui/skeleton"
import { TodoBar } from "@/components/dashboard/todo-bar"
import { HotNewsCarousel } from "@/components/dashboard/hot-news-carousel"
import { CompetitionsCarousel } from "@/components/dashboard/competitions-carousel"
import { OneThingCard } from "@/components/dashboard/one-thing-card"
import { CompDropdown } from "@/components/ui/comp-dropdown"
import { ACTIVE_COMPETITIONS, DEFAULT_COMP_ID } from "@/lib/competitions-meta"
import { ManagerCard, type ManagerCardData } from "@/components/dashboard/manager-card"
import { fetchCardById, fetchListings } from "@/lib/marketplace"
import { getStarterSlotKeys } from "@/lib/formations"
import type { Player, PlayerCard, Position, PlayerRank } from "@/types"
import { RANK_LABELS } from "@/types"
import { type PlayerBrowseStats, EMPTY_BROWSE_STATS } from "@/lib/player-browse-stats"
import { getRelevantStats, type StatCell } from "@/components/marketplace/relevant-stats"
import type { SortKey } from "@/components/marketplace/sort-menu"

// ---- Static reference data ------------------------------------------------

// Featured strip — top World Class players, the v2 "In form this week"
// surface. Until live matchday-gain data is wired we sort by rating
// descending and take the top ten.
const FEATURED_PLAYERS = ALL_PLAYERS.filter((p) => p.rank === "world-class")
  .sort((a, b) => b.rating - a.rating)
  .slice(0, 10)

// Top Rated stat axes. Drops Points (covered by In Form This Week)
// and the comp suffixes (just the stat name in the dropdown). All
// axes capitalized in the option label.
type TopRatedAxis = "goals" | "assists" | "saves" | "cards" | "setpiece" | "defense" | "passing"

// Maps the Top Rated stat axis to the marketplace sort key used by
// the View All link. Always pairs with the "last-round" period so
// the user lands on a market sorted by last-round performance for
// the chosen stat.
const TOP_RATED_TO_SORT: Record<TopRatedAxis, string> = {
  goals: "goals-last-round",
  assists: "assists-last-round",
  saves: "saves-last-round",
  cards: "cards-last-round",
  setpiece: "setpieces-last-round",
  defense: "defense-last-round",
  passing: "chances-created-last-round",
}

const TOP_RATED_AXES: {
  key: TopRatedAxis
  label: string
  positionWeights: Record<Position, number>
}[] = [
  { key: "goals",    label: "GOALS",    positionWeights: { FWD: 1.0, MID: 0.7, DEF: 0.3, GK: 0.1 } },
  { key: "assists",  label: "ASSISTS",  positionWeights: { MID: 1.0, FWD: 0.9, DEF: 0.7, GK: 0.1 } },
  { key: "saves",    label: "SAVES",    positionWeights: { GK: 1.0, DEF: 0, MID: 0, FWD: 0 } },
  { key: "cards",    label: "CARDS",    positionWeights: { DEF: 1.0, MID: 0.9, FWD: 0.5, GK: 0.2 } },
  { key: "setpiece", label: "SETPIECE", positionWeights: { MID: 1.0, FWD: 0.7, DEF: 0.4, GK: 0.1 } },
  { key: "defense",  label: "DEFENSE",  positionWeights: { DEF: 1.0, MID: 0.8, FWD: 0.2, GK: 0.1 } },
  { key: "passing",  label: "PASSING",  positionWeights: { MID: 1.0, FWD: 0.8, DEF: 0.5, GK: 0.1 } },
]

// Pre-tournament fallback: rank by position-affinity × rating. Once
// paid-API stats land, swap to a backend-driven /api/players/featured
// endpoint that reads competition_scores per axis.
function topByAxis(axis: TopRatedAxis): typeof ALL_PLAYERS {
  const cfg = TOP_RATED_AXES.find((a) => a.key === axis)
  if (!cfg) return []
  return [...ALL_PLAYERS]
    .map((p) => ({ p, score: p.rating * (cfg.positionWeights[p.position] ?? 0) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((entry) => entry.p)
}

// Rank → token name the rest of the file uses for chip backgrounds /
// text colour. Keeps the JSX tidy.
function rankTone(rank: PlayerRank): "wc" | "el" | "ft" | "sq" {
  if (rank === "world-class") return "wc"
  if (rank === "elite") return "el"
  if (rank === "first-team") return "ft"
  return "sq"
}

// Inline CSS variables per rank — mono badges and list avatars use
// these via `style` so we don't spin up one class per rank.
const rankBgVar: Record<"wc" | "el" | "ft" | "sq", string> = {
  wc: "var(--rank-worldclass-soft)",
  el: "var(--rank-elite-soft)",
  ft: "var(--rank-firstteam-soft)",
  sq: "var(--rank-squad-soft)",
}
const rankFgVar: Record<"wc" | "el" | "ft" | "sq", string> = {
  wc: "var(--rank-worldclass)",
  el: "var(--rank-elite)",
  ft: "var(--rank-firstteam)",
  sq: "var(--rank-squad)",
}

// ---- API data shape -------------------------------------------------------

interface DashboardData {
  top10: { rank: number; name: string; points: number }[]
  recentSales: {
    cardId?: string
    playerId?: string
    playerName: string
    rating: number
    rank: string
    price: number
    buyer: string
    timeAgo: string
  }[]
  userRank: number | null
  totalUsers: number
}

// ---- Component ------------------------------------------------------------

export function Dashboard() {
  const { isAuthenticated, login } = useAuth()
  const { hasClaimed, cards, squad, userId } = useAppStore()
  const { balance: prizePool } = usePrizePool()
  const router = useRouter()
  const [data, setData] = useState<DashboardData>({ top10: [], recentSales: [], userRank: null, totalUsers: 0 })
  const [managers, setManagers] = useState<ManagerCardData[] | null>(null)
  const [dashLoading, setDashLoading] = useState(true)
  const [dashError, setDashError] = useState(false)
  const [selectedCard, setSelectedCard] = useState<PlayerCard | null>(null)
  const [openingCard, setOpeningCard] = useState<string | null>(null)
  // Top Rated axis (8 stats, design spec round 2 §5). Default Points
  // (Vicente's). Switching axes changes the ranking + sub-sentence;
  // pre-tournament data falls back to position-affinity × rating.
  const [topRatedAxis, setTopRatedAxis] = useState<TopRatedAxis>("goals")
  // Comp scope for the Wunderkinds rail. Default Vicente's; toggling
  // changes which comp's top managers display (and where "View all"
  // routes). Backend support for per-comp manager queries lives in a
  // follow-up — for now the dropdown updates state, scopes the link.
  const [wunderComp, setWunderComp] = useState<string>(DEFAULT_COMP_ID)

  // Open the composite modal for a card the viewer doesn't necessarily own
  // (Recent Sales / notification deep-link). Resolution order: local store
  // → single-card endpoint → preview card for the player → give up.
  // Never routes to the marketplace — clicks on cards should always land
  // in the modal so users don't leave the browse context.
  const openCardById = async (cardId: string, fallbackPlayerName?: string, fallbackPlayerId?: string) => {
    const owned = cards.find((c) => c.id === cardId)
    if (owned) { setSelectedCard(owned); return }
    setOpeningCard(cardId)
    const fetched = await fetchCardById(cardId)
    setOpeningCard(null)
    if (fetched) { setSelectedCard(fetched); return }
    const pid = fallbackPlayerId
    if (pid) {
      const player = ALL_PLAYERS.find((p) => p.id === pid)
      if (player) {
        setSelectedCard({
          id: `preview:${pid}`,
          playerId: pid,
          player,
          mintNumber: 0,
          ownerId: "",
          isListed: false,
          acquiredAt: new Date(),
        })
        return
      }
    }
    // Last resort — only when we can't resolve player at all (pre-seed
    // sale records missing playerId). Search the marketplace instead.
    if (fallbackPlayerName) router.push(`/marketplace?q=${encodeURIComponent(fallbackPlayerName)}`)
  }

  // Top-Rated / Featured cards represent a *player*, not a specific
  // owned card instance. Instead of routing to the marketplace (which
  // interrupts the browse flow), we always open the composite modal.
  // If there's an active listing we open with that card (so Buy-now
  // lights up). If there's none, we synthesise a preview card — the
  // modal renders face / stats normally, shows floor as "—", and the
  // user can still make an open offer or a barter proposal.
  const openPlayerFloor = async (playerId: string, _playerName: string) => {
    setOpeningCard(playerId)
    const { listings } = await fetchListings()
    setOpeningCard(null)
    const forPlayer = listings.filter((l) => l.playerId === playerId)
    if (forPlayer.length > 0) {
      const floor = forPlayer.reduce((a, b) => (a.price <= b.price ? a : b))
      setSelectedCard(floor.card)
      return
    }
    // No listings — build a preview PlayerCard so the modal has
    // something to render. ownerId is blank so isOwned reads false and
    // the viewer gets the buy / offer / barter action block.
    const player = ALL_PLAYERS.find((p) => p.id === playerId)
    if (!player) return
    setSelectedCard({
      id: `preview:${playerId}`,
      playerId,
      player,
      mintNumber: 0,
      ownerId: "",
      isListed: false,
      acquiredAt: new Date(),
    })
  }

  // Formation-aware starter count — earlier this was hardcoded to the
  // 1-3-3-1 slot list, so squads on any other formation reported fewer
  // starters than actually assigned and the "Build your squad" banner
  // stayed visible forever.
  const starterSlots = getStarterSlotKeys(squad.formationId || "1-3-3-1")
  type SquadRec = Record<string, string | null | unknown>
  const squadRec = squad as SquadRec
  const startersAssigned = starterSlots.filter((s) => squadRec[s] != null).length
  const countdown = getCountdown(WORLD_CUP_START)

  useEffect(() => {
    let cancelled = false
    // No setDashLoading(true) / setDashError(false) here. The initial
    // render starts with dashLoading=true / dashError=false from
    // useState defaults. On userId changes the UI shows stale data
    // until the new fetch arrives — acceptable for a dashboard
    // refresh that's a rare user-initiated event, and it sidesteps
    // the React 19 set-state-in-effect lint.
    const url = userId ? `/api/dashboard?userId=${userId}` : "/api/dashboard"
    fetch(url)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return
        setData({
          top10: d.top10 || [],
          recentSales: d.recentSales || [],
          userRank: d.userRank || null,
          totalUsers: d.totalUsers || 0,
        })
      })
      .catch(() => { if (!cancelled) setDashError(true) })
      .finally(() => { if (!cancelled) setDashLoading(false) })
    return () => { cancelled = true }
  }, [userId])

  // Wunderkinds rail — top managers as cards (richer shape than the
  // simple top10 above; carries squad strength + captain pick). Pre-
  // tournament returns [] (gated server-side on weighted_score > 0)
  // and the rail renders an empty state instead of the rail.
  useEffect(() => {
    let cancelled = false
    fetch("/api/managers/top?limit=10")
      .then((r) => r.json())
      .then((d: { managers?: ManagerCardData[] }) => {
        if (!cancelled) setManagers(Array.isArray(d?.managers) ? d.managers : [])
      })
      .catch(() => { if (!cancelled) setManagers([]) })
    return () => { cancelled = true }
  }, [])

  const currentTopRatedPlayers = useMemo(() => topByAxis(topRatedAxis), [topRatedAxis])

  // Per-player aggregated stats for the Top Rated rail. Same source +
  // shape as the marketplace browse rows. Refetches when the rail's
  // axis flips (so the period — `last-round` for all axes here —
  // stays consistent). Bounded to the visible 10 rail items.
  const [playerStats, setPlayerStats] = useState<Record<string, PlayerBrowseStats>>({})
  useEffect(() => {
    if (currentTopRatedPlayers.length === 0) return
    let cancelled = false
    const ids = currentTopRatedPlayers.map((p) => p.id).join(",")
    const sortKey = TOP_RATED_TO_SORT[topRatedAxis] as SortKey
    const period: "all" | "last-round" = sortKey.endsWith("-last-round") ? "last-round" : "all"
    fetch(`/api/player-stats?ids=${ids}&period=${period}`)
      .then((r) => r.json())
      .then((d: { stats?: Record<string, PlayerBrowseStats> }) => {
        if (cancelled) return
        setPlayerStats(d?.stats ?? {})
      })
      .catch(() => { if (!cancelled) setPlayerStats({}) })
    return () => { cancelled = true }
  }, [currentTopRatedPlayers, topRatedAxis])

  return (
    <>
      {/* ---- Compact countdown header (replaces welcome-back band) -------
          Per design spec round 1: scrap the "Welcome back" headline, keep
          the countdown only. Same on mobile + desktop — the homepage's
          headline weight has moved to the competitions carousel below. */}
      <div
        className="relative overflow-hidden border-b border-border-subtle"
        style={{
          padding: "16px 20px 18px",
          background: "var(--surface-base)",
        }}
      >
        <div className="tex-stripes absolute inset-0" aria-hidden />
        <div className="relative max-w-3xl mx-auto md:px-4">
          <div className="mono uppercase eyebrow-acid" style={{ fontSize: 9, letterSpacing: "0.22em" }}>
            ▸ Kickoff · Los Angeles
          </div>
          <div
            className="font-display tab text-text-primary mt-1"
            style={{ fontSize: 36, lineHeight: 0.9, letterSpacing: "-0.01em" }}
          >
            {countdown.days}
            <span className="text-primary">D</span>{" "}
            {countdown.hours}
            <span className="text-primary">H</span>{" "}
            {countdown.minutes}
            <span className="text-primary">M</span>
          </div>
          <div className="mono uppercase text-muted mt-1.5" style={{ fontSize: 10, letterSpacing: "0.14em" }}>
            Jun 11 · 2026 · World Cup opens
          </div>
        </div>
      </div>

      {/* Hot-news ticker — continuous horizontal marquee. Sits directly
          below the countdown so it reads as part of the masthead chrome.
          Consumption-only — no interaction, no dwell, no chevron. */}
      <HotNewsCarousel />

      {/* Comps carousel — full-bleed across the viewport, unrounded.
          v5 hero scoreboard: per-comp accent stripe on the left edge,
          live-pulse round dot, comp name lit in the comp colour, and
          a 3-col bottom row for Vicente's that surfaces Squad Str
          alongside Your Pts + Rank. Drops Best Performance and View
          All per the post-pivot spec. */}
      <CompetitionsCarousel />

      {/* ONE-THING chip — promotes the user's single most pressing
          pending action (claim → squad → captain) as a compact chip
          right above the secondary TodoBar. Hides once the user is
          fully onboarded; sliced [0] off TodoBar so the same chip
          doesn't render twice. */}
      <OneThingCard />

      {/* Lightweight to-do strip — secondary outstanding actions.
          Skips the top action (handled by OneThingCard). Auto-hides
          chips as their underlying state resolves. */}
      <TodoBar />

      <div className="px-5 md:px-10 pt-4 md:pt-6 pb-16">
        {dashError && (
          <div className="bg-state-danger/10 border border-state-danger/20 rounded-md px-4 py-2 mb-5 text-center">
            <p className="text-state-danger text-sm">
              Failed to load dashboard data.{" "}
              <button className="underline" onClick={() => window.location.reload()}>Retry</button>
            </p>
          </div>
        )}

        {/* ---- Layout flow ----------------------------------------------
            Mobile / md: single column with the user-specified ordering
            (top → bottom): In form · Wunderkinds · Top rated · Your
            collection · Recent sales · Quick actions · Prize Pool ·
            (Signed-out CTA).
            lg+: two columns — content rails on the left, action /
            disclosure surfaces on the right. The right rail is fixed-
            width (~360px) so the cards don't sprawl while the content
            column gets the remaining horizontal real estate. */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 max-w-3xl lg:max-w-[1500px] mx-auto">
          <div className="flex flex-col gap-6 min-w-0">
            {/* ---- Featured cards carousel — horizontal scroll, points-
                only meta strip. Cards render player-only (no card prop)
                so the top strip falls back to "№ POS" instead of a mint
                number these aren't owned instances. */}
            <Section
              title="In form this week"
              subtitle="Best cards last round"
              linkHref="/marketplace?sort=last-round"
              linkText="View all"
            >
              <div className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1">
                {FEATURED_PLAYERS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => openPlayerFloor(p.id, p.shortName)}
                    disabled={openingCard === p.id}
                    className="flex flex-col items-center gap-2 flex-shrink-0 disabled:opacity-50"
                  >
                    <PlayerCardComponent player={p} size="sm" />
                    <span className="mono tab text-[11px] text-primary font-bold">
                      +{Math.round(p.rating / 9)} pts
                    </span>
                  </button>
                ))}
              </div>
            </Section>

            {/* ---- Wunderkinds — top managers as a horizontal-swipe rail.
                Each card shows rank + display name + weighted score +
                squad strength + captain pick chip; click → /u/[userId].
                Pre-tournament the rail renders an empty state since
                weighted_score > 0 is the server-side gate. */}
            <section className="tf-card p-5">
              {/* Wunderkinds header — stacked at every breakpoint:
                  title → subtitle (allowed to wrap) → fixed-width
                  dropdown. The dropdown's shell width is shared with
                  Top Rated below so the two rails read as a pair. */}
              <div className="mb-3.5">
                <h3 className="font-display text-[22px]">Wunderkinds</h3>
                <p className="mono text-[10px] text-muted tracking-[0.14em] uppercase mt-1 leading-snug">
                  Best managers last round, ranked by weighted comp points
                </p>
                <div className="mt-2.5 flex items-center justify-between gap-3">
                  <div className="w-[220px] max-w-[60%]">
                    <CompDropdown
                      mode="pill"
                      fullWidth
                      selectedKey={wunderComp}
                      options={ACTIVE_COMPETITIONS.map((c) => ({ key: c.id, label: c.name.toUpperCase() }))}
                      onChange={setWunderComp}
                    />
                  </div>
                  <Link
                    href={`/leaderboard?compId=${wunderComp}`}
                    className="inline-flex items-center gap-1 mono text-[11px] text-primary hover:text-brand-emphasis uppercase tracking-[0.08em] shrink-0"
                  >
                    <span>View all</span>
                    <ChevronRight className="w-3.5 h-3.5" strokeWidth={2.4} />
                  </Link>
                </div>
              </div>
              {managers == null ? (
                <div className="flex gap-3 overflow-x-auto -mx-2 px-2">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="shrink-0 w-44 h-32 rounded-lg" />
                  ))}
                </div>
              ) : managers.length > 0 ? (
                <div className="flex gap-3 overflow-x-auto pb-1 -mx-2 px-2 scrollbar-thin">
                  {managers.map((m) => (
                    <ManagerCard key={m.userId} manager={m} />
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={<Trophy />}
                  title="Opens at kickoff"
                  description="Last week's best managers appear here once matchdays start."
                  size="sm"
                />
              )}
            </section>

            {/* ---- Top rated — stat dropdown without comp suffix.
                Points axis dropped (covered by In Form This Week).
                Stacked on mobile (title / subtitle / dropdown). */}
            <section className="tf-card p-5">
              <div className="mb-3.5">
                <h3 className="font-display text-[22px]">Top rated</h3>
                <p className="mono text-[10px] text-muted tracking-[0.14em] uppercase mt-1 leading-snug">
                  Best stats point earners across the active rounds
                </p>
                <div className="mt-2.5 flex items-center justify-between gap-3">
                  <div className="w-[220px] max-w-[60%]">
                    <CompDropdown
                      mode="pill"
                      fullWidth
                      selectedKey={topRatedAxis}
                      options={TOP_RATED_AXES.map((a) => ({ key: a.key, label: a.label }))}
                      onChange={(k) => setTopRatedAxis(k as TopRatedAxis)}
                    />
                  </div>
                  <Link
                    href={`/marketplace?sort=${TOP_RATED_TO_SORT[topRatedAxis]}`}
                    className="inline-flex items-center gap-1 mono text-[11px] text-primary hover:text-brand-emphasis uppercase tracking-[0.08em] shrink-0"
                  >
                    <span>View all</span>
                    <ChevronRight className="w-3.5 h-3.5" strokeWidth={2.4} />
                  </Link>
                </div>
              </div>
              {/* Stat-led pieces — drops the card face entirely (users
                  already see the card visual elsewhere). Each piece
                  reads: name → 4 stat rows (the same 3 axis-relevant
                  cells the marketplace browse row shows + a "Points"
                  cell with the comp points the player has earned).
                  Sorting still happens server-side via topByAxis. */}
              <div className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1">
                {currentTopRatedPlayers.map((p) => (
                  <TopRatedPiece
                    key={p.id}
                    player={p}
                    sortBy={TOP_RATED_TO_SORT[topRatedAxis] as SortKey}
                    stats={playerStats[p.id]}
                    onClick={() => openPlayerFloor(p.id, p.shortName)}
                    disabled={openingCard === p.id}
                  />
                ))}
              </div>
            </section>

            {/* ---- Your collection strip --------------------------------- */}
            {isAuthenticated && hasClaimed && cards.length > 0 && (
              <Section
                title="Your collection"
                subtitle={`${cards.length} / 22 cards`}
                linkHref="/marketplace?tab=my-cards"
                linkText="View all"
              >
                <div className="flex gap-3 overflow-x-auto pb-1">
                  {[...cards]
                    .sort((a, b) => {
                      const order = { "world-class": 0, "elite": 1, "first-team": 2, "squad-player": 3 }
                      return order[a.player.rank] - order[b.player.rank]
                    })
                    .slice(0, 8)
                    .map((card) => (
                      <div key={card.id} className="flex-shrink-0">
                        <PlayerCardComponent
                          player={card.player}
                          card={card}
                          size="sm"
                          onClick={() => setSelectedCard(card)}
                        />
                      </div>
                    ))}
                </div>
              </Section>
            )}

            {/* ---- Recent sales ---------------------------------------- */}
            <Section
              title="Recent sales"
              subtitle="Last 24h sales"
              linkHref="/marketplace?tab=activity"
              linkText="Activity"
            >
              {/* Scrolls vertically inside a fixed cap so up to 20
                  sales are reachable without the section taking over
                  the dashboard. ~5 visible at a time matches the prior
                  layout's footprint. */}
              <div className="max-h-[330px] overflow-y-auto -mr-1 pr-1 scrollbar-thin">
                {dashLoading ? (
                  Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="grid grid-cols-[32px_1fr_auto] gap-3.5 py-2.5 items-center">
                      <Skeleton className="w-8 h-8 rounded-md" />
                      <div className="space-y-1">
                        <Skeleton className="h-3 w-24" />
                        <Skeleton className="h-2 w-16" />
                      </div>
                      <Skeleton className="h-4 w-12" />
                    </div>
                  ))
                ) : data.recentSales.length > 0 ? (
                  data.recentSales.slice(0, 20).map((sale, i, arr) => {
                    const tone = rankTone(sale.rank as PlayerRank)
                    const handle = () => {
                      if (sale.cardId) openCardById(sale.cardId, sale.playerName, sale.playerId)
                      else if (sale.playerId) openPlayerFloor(sale.playerId, sale.playerName)
                      else router.push(`/marketplace?q=${encodeURIComponent(sale.playerName)}`)
                    }
                    return (
                      <button
                        key={sale.cardId || `${sale.playerName}-${i}`}
                        onClick={handle}
                        disabled={openingCard === sale.cardId}
                        className={cn(
                          "hover-lift w-full grid grid-cols-[32px_1fr_auto] gap-3.5 px-2.5 py-2.5 items-center rounded-md text-left disabled:opacity-50",
                          i < arr.length - 1 && "border-b border-border-subtle",
                        )}
                      >
                        <div
                          className="w-8 h-8 mono tab rounded-md flex items-center justify-center text-[11px] font-bold"
                          style={{ background: rankBgVar[tone], color: rankFgVar[tone] }}
                        >
                          {sale.rating}
                        </div>
                        <div>
                          <div className="text-[14px] text-text-primary font-medium">{sale.playerName}</div>
                          <div className="text-[11px] text-muted">{sale.buyer} · {sale.timeAgo}</div>
                        </div>
                        <div className="serif tab text-lg text-text-primary">${sale.price.toFixed(2)}</div>
                      </button>
                    )
                  })
                ) : (
                  <EmptyState
                    icon={<ShoppingCart />}
                    title="No trades yet"
                    description="Be the first to buy or sell. Your listings power the Prize Pool."
                    size="sm"
                  />
                )}
              </div>
            </Section>

          </div>

          {/* ---- Right rail (lg+ only) — actions + disclosures ----- */}
          <div className="flex flex-col gap-6 min-w-0">
            {/* Quick actions */}
            <section className="tf-card p-5">
              <h3 className="font-display text-[22px] mb-3.5">Quick actions</h3>
              <div className="flex flex-col gap-1.5">
                <QuickAction
                  href="/team"
                  icon={<UsersIcon className="w-4 h-4" />}
                  label="Tune starting XI"
                  sub={startersAssigned === 8 ? "Squad locked" : `${8 - startersAssigned} slot${8 - startersAssigned === 1 ? "" : "s"} vacant`}
                />
                <QuickAction
                  href="/marketplace"
                  icon={<Store className="w-4 h-4" />}
                  label="Browse market"
                  sub="Find undervalued picks"
                />
                <QuickAction
                  href="/profile?tab=forge"
                  icon={<Flame className="w-4 h-4" />}
                  label="Forge cards"
                  sub="Upgrade N → 1"
                />
                <QuickAction
                  href="/marketplace?tab=barter"
                  icon={<Handshake className="w-4 h-4" />}
                  label="Review barters"
                  sub="Fee-free swaps"
                />
              </div>
            </section>

            {/* Prize Pool — sits below Quick actions so the contribution
                disclosure is adjacent to the actions that fund it
                (browse / barter / forge). S0 disclosure stays explicit. */}
            <section
              className="rounded-lg border border-border-subtle p-5 flex flex-col"
              style={{ background: "linear-gradient(180deg, var(--surface-raised) 0%, var(--surface-elevated) 100%)" }}
            >
              <div className="eyebrow eyebrow-acid">Prize Pool</div>
              <div className="serif tab text-[44px] leading-none mt-2 text-text-primary">
                {formatCurrency(Number(prizePool) || 0)}
              </div>
              <p className="text-[14px] text-muted mt-2.5 leading-snug">
                5% of marketplace fees flow here. S0 pays out in packs + Elite
                cards; cash payouts begin with the 2026/27 club season.
              </p>
              <div className="mt-4 pt-4 border-t border-border-subtle">
                <div className="flex justify-between items-baseline">
                  <span className="text-[12px] text-muted">Your contribution</span>
                  <span className="mono tab text-[14px] text-text-primary">$0.00</span>
                </div>
                <div className="flex justify-between items-baseline mt-2.5">
                  <span className="text-[12px] text-muted">Top 1,000 tier</span>
                  <span className="mono tab text-[14px] text-primary">5 Elite cards</span>
                </div>
                <div className="flex justify-between items-baseline mt-2.5">
                  <span className="text-[12px] text-muted">Winner tier</span>
                  <span className="text-[14px] text-text-primary">1-of-1 Elite card</span>
                </div>
              </div>
            </section>

            {/* Signed-out CTA */}
            {!isAuthenticated && (
              <section className="tf-card p-5">
                <h3 className="font-display text-[22px] mb-1">Join the game</h3>
                <p className="text-muted text-[14px] mb-3.5">Free during Season Zero. Claim your pack.</p>
                <Button onClick={login} className="w-full">Sign in</Button>
              </section>
            )}
          </div>
        </div>
      </div>

      {selectedCard && (
        <CompositeCardModal
          card={selectedCard}
          onClose={() => setSelectedCard(null)}
        />
      )}
    </>
  )
}

// ---- Local components -----------------------------------------------------

function Section({ title, subtitle, linkHref, linkText, children }: {
  title: string
  subtitle?: string
  linkHref?: string
  linkText?: string
  children: React.ReactNode
}) {
  return (
    <section className="tf-card p-5 md:p-6">
      <div className="mb-4">
        <h2 className="font-display text-[22px] md:text-[26px] leading-tight">{title}</h2>
        {/* View All sits beside the subsentence so the title row reads
            as a single headline and the action lives on the same
            baseline as the descriptor. */}
        <div className="flex items-baseline justify-between gap-3 mt-1">
          {subtitle ? (
            <p className="mono text-[10px] text-muted tracking-[0.14em] uppercase min-w-0">
              {subtitle}
            </p>
          ) : <span aria-hidden />}
          {linkHref && linkText && (
            <Link
              href={linkHref}
              className="inline-flex items-center gap-1 mono text-[11px] text-primary hover:text-brand-emphasis uppercase tracking-[0.08em] shrink-0"
            >
              <span>{linkText}</span>
              <ChevronRight className="w-3.5 h-3.5" strokeWidth={2.4} />
            </Link>
          )}
        </div>
      </div>
      {children}
    </section>
  )
}

function QuickAction({ href, icon, label, sub }: { href: string; icon: React.ReactNode; label: string; sub: string }) {
  return (
    <Link
      href={href}
      className="hover-lift flex items-center gap-3 p-2.5 rounded-md border border-transparent"
    >
      <div className="w-8 h-8 rounded-sm bg-surface-elevated border border-border-subtle flex items-center justify-center text-text-secondary">
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[14px] font-medium text-text-primary truncate">{label}</div>
        <div className="text-[11px] text-muted truncate">{sub}</div>
      </div>
      <ChevronRight className="w-3.5 h-3.5 text-muted flex-shrink-0" />
    </Link>
  )
}

// ----------------------------------------------------------------
// Top Rated rail piece — stat-led, no card face
// ----------------------------------------------------------------
//
// Compact tile sized for the horizontal rail. Drops the FIFA-card
// visual entirely — rank communicated via a TCG-style frame +
// top strip (tier letter chip + rank label, mirroring the player
// card's chrome). Corner registration marks + halftone overlay
// echo the printed-card design language.
//
// Stat Points cell is filtered OUT here (kept only on the
// marketplace browse rows where the 4th cell carries the comp's
// sort score). The home rail leads with the underlying stats —
// users want to see HOW the player performed, not just the
// derived score.

function tierLetter(rank: PlayerRank): string {
  return ({ "world-class": "T1", "elite": "T2", "first-team": "T3", "squad-player": "T4" } as const)[rank]
}

function TopRatedPiece({
  player, sortBy, stats, onClick, disabled,
}: {
  player: Player
  sortBy: SortKey
  stats: PlayerBrowseStats | undefined
  onClick: () => void
  disabled?: boolean
}) {
  // Home tile renames the comp-derived cell from "Stat Points" /
  // "Match Points" to plain "Points" — at home we don't need the
  // disambiguation language the marketplace uses; users know they're
  // looking at the player's points for whatever axis is selected.
  const cells: StatCell[] = getRelevantStats(sortBy, player.position, player.subPosition, stats ?? EMPTY_BROWSE_STATS)
    .map((c) => (c.label === "Stat Points" || c.label === "Match Points") ? { ...c, label: "Points" } : c)
  const rankVar = `var(--rank-${player.rank.replace(/-/g, "")})`
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="relative flex-shrink-0 w-[150px] text-left disabled:opacity-50 hover:opacity-95 transition-opacity overflow-hidden"
      style={{
        background: `linear-gradient(180deg, color-mix(in srgb, ${rankVar} 14%, var(--card)) 0%, var(--card) 65%)`,
        border: `4px solid color-mix(in srgb, ${rankVar} 90%, transparent)`,
        boxShadow: `inset 0 0 0 2px color-mix(in srgb, ${rankVar} 32%, transparent), 4px 4px 0 var(--ink)`,
      }}
    >
      {/* Halftone overlay — borrowed from .tex-halftone, fine dot
          grid that reads as printed paper rather than flat web fill. */}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none tex-halftone"
        style={{ opacity: 0.4 }}
      />

      {/* Top strip — tier letter chip + rank label. Same chrome
          language as the player card's top strip so the home rail
          reads as a sibling of the marketplace cards. */}
      <div
        className="relative flex items-center justify-between px-2.5 py-1.5"
        style={{
          background: "rgba(11,11,12,0.85)",
          borderBottom: `1px solid color-mix(in srgb, ${rankVar} 35%, transparent)`,
        }}
      >
        <div className="flex items-center gap-1.5">
          <span
            className="mono font-bold"
            style={{
              fontSize: 9,
              letterSpacing: "0.06em",
              padding: "1.5px 4px",
              background: rankVar,
              color: "var(--ink)",
            }}
          >
            {tierLetter(player.rank)}
          </span>
          <span
            className="mono"
            style={{
              fontSize: 8,
              fontWeight: 700,
              color: rankVar,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
            }}
          >
            {RANK_LABELS[player.rank]}
          </span>
        </div>
      </div>

      {/* Corner registration marks — printed-card signature. */}
      {([
        { top: 6, left: 6 },
        { top: 6, right: 6 },
        { bottom: 6, left: 6 },
        { bottom: 6, right: 6 },
      ] as const).map((pos, i) => (
        <svg
          key={i}
          aria-hidden
          className="absolute pointer-events-none"
          style={{ ...pos, width: 7, height: 7, opacity: 0.45 }}
          viewBox="0 0 14 14"
        >
          <path d="M0 7 H14 M7 0 V14" stroke={rankVar.replace("var(", "").replace(")", "") === rankVar ? rankVar : rankVar} strokeWidth="0.7" />
          <circle cx="7" cy="7" r="2.5" fill="none" stroke={rankVar} strokeWidth="0.7" />
        </svg>
      ))}

      <div className="relative px-3 pt-2.5 pb-3">
        <div
          className="font-display uppercase text-[15px] leading-none truncate tracking-tight text-text-primary"
        >
          {player.shortName || player.name}
        </div>
        <div
          className="mono uppercase text-[8.5px] tracking-[0.1em] truncate mt-1"
          style={{ color: `color-mix(in srgb, ${rankVar} 65%, var(--text-secondary))` }}
        >
          {player.nationalityCode} · {player.subPosition ?? player.position}
        </div>
        <div className="mt-3 space-y-1">
          {cells.map((cell, i) => (
            <TopRatedRow key={`${cell.label}-${i}`} cell={cell} />
          ))}
        </div>
      </div>
    </button>
  )
}

function TopRatedRow({ cell }: { cell: StatCell }) {
  const value = cell.value ?? 0
  const display = cell.decimals != null
    ? value.toFixed(cell.decimals)
    : value.toLocaleString()
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="mono uppercase text-[9px] text-muted tracking-[0.06em] truncate">
        {cell.label}
      </span>
      <span className="serif tab text-xs text-text-primary shrink-0">
        {display}
        {cell.suffix && <span className="text-[9px] text-muted ml-0.5">{cell.suffix}</span>}
      </span>
    </div>
  )
}
