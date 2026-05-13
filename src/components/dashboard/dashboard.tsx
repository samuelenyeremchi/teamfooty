"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useState } from "react"
import { Trophy, ChevronRight } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { CompositeCardModal } from "@/components/ui/composite-card-modal"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { usePrizePool } from "@/lib/use-prize-pool"
import { ALL_PLAYERS } from "@/data/players"
import { WORLD_CUP_START, getCountdown } from "@/lib/utils"
import { Skeleton } from "@/components/ui/skeleton"
import { TodoBar } from "@/components/dashboard/todo-bar"
import { HotNewsCarousel } from "@/components/dashboard/hot-news-carousel"
import { CompetitionsCarousel } from "@/components/dashboard/competitions-carousel"
import { OneThingCard } from "@/components/dashboard/one-thing-card"
import { StreakChip } from "@/components/dashboard/streak-chip"
import { CompDropdown } from "@/components/ui/comp-dropdown"
import { ACTIVE_COMPETITIONS, DEFAULT_COMP_ID } from "@/lib/competitions-meta"
import { ManagerCard, type ManagerCardData } from "@/components/dashboard/manager-card"
import { fetchCardById, fetchListings } from "@/lib/marketplace"
import { getStarterSlotKeys } from "@/lib/formations"
import type { PlayerCard } from "@/types"
import { type PlayerBrowseStats } from "@/lib/player-browse-stats"
import type { SortKey } from "@/components/marketplace/sort-menu"
import {
  FEATURED_PLAYERS,
  TOP_RATED_AXES,
  TOP_RATED_TO_SORT,
  topByAxis,
  type TopRatedAxis,
} from "./dashboard-data"
import { TopRatedPiece } from "./top-rated-piece"
import { QuickActions } from "./quick-actions"
import { PrizePoolCard } from "./prize-pool-card"
import { RecentSalesRail, type RecentSale } from "./recent-sales-rail"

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

  // Top Rated: pull top-N player IDs from the backend per axis, then
  // map IDs to Player records via ALL_PLAYERS for rendering. The
  // backend ranks across all played matchdays (period=last-round so
  // the rail reflects the most recent action). Empty array pre-
  // tournament — the rail renders its empty state until practice
  // MD1 has fired and match_scores has rows.
  const [topByAxisIds, setTopByAxisIds] = useState<string[]>([])
  useEffect(() => {
    let cancelled = false
    fetch(`/api/players/top-stats?axis=${topRatedAxis}&period=last-round&limit=10`)
      .then((r) => r.json())
      .then((d: { players?: { playerId: string }[] }) => {
        if (cancelled) return
        setTopByAxisIds((d?.players ?? []).map((p) => p.playerId))
      })
      .catch(() => { if (!cancelled) setTopByAxisIds([]) })
    return () => { cancelled = true }
  }, [topRatedAxis])

  const currentTopRatedPlayers = useMemo(() => {
    if (topByAxisIds.length === 0) return topByAxis(topRatedAxis)
    // Resolve in the order returned by the backend so the rail reflects
    // the server-side ranking.
    return topByAxisIds
      .map((id) => ALL_PLAYERS.find((p) => p.id === id))
      .filter((p): p is (typeof ALL_PLAYERS)[number] => p !== undefined)
  }, [topByAxisIds, topRatedAxis])

  // In Form This Week: ranks by total_points sum on the latest
  // played matchday. Sourced from /api/players/in-form which
  // aggregates from match_scores. Empty pre-tournament; populates
  // as soon as practice MD1 advances.
  const [inFormEntries, setInFormEntries] = useState<Array<{ playerId: string; points: number }>>([])
  useEffect(() => {
    let cancelled = false
    fetch("/api/players/in-form?limit=10")
      .then((r) => r.json())
      .then((d: { players?: Array<{ playerId: string; points: number }> }) => {
        if (cancelled) return
        setInFormEntries(d?.players ?? [])
      })
      .catch(() => { if (!cancelled) setInFormEntries([]) })
    return () => { cancelled = true }
  }, [])
  const inFormPlayers = useMemo(() => {
    if (inFormEntries.length === 0) return FEATURED_PLAYERS
    return inFormEntries
      .map((e) => {
        const p = ALL_PLAYERS.find((x) => x.id === e.playerId)
        return p ? { player: p, points: e.points } : null
      })
      .filter((x): x is { player: (typeof ALL_PLAYERS)[number]; points: number } => x !== null)
  }, [inFormEntries])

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
          headline weight has moved to the competitions carousel below.

          Padding tightened on mobile (8px/10px) so the section sits
          flush under the fixed top navbar; desktop keeps the airier
          16px/18px breathing room because vertical real estate isn't
          as tight there. */}
      <div
        className="relative overflow-hidden border-b border-border-subtle px-5 pt-2 pb-3 md:pt-4 md:pb-[18px]"
        style={{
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

      {/* Daily streak chip — primary $TF earn surface. Sits above the
          one-thing chip so the claim CTA is the first thing the user
          sees on returning. Hides for signed-out users and shrinks
          to a passive pill on days the user has already claimed. */}
      <StreakChip />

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
            collection · Recent sales · Quick actions · Rewards Pool ·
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
              {inFormPlayers.length > 0 ? (
                <div className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1">
                  {inFormPlayers.map((entry) => {
                    // `entry` is either the live { player, points } shape
                    // from /api/players/in-form or a fallback Player record
                    // from FEATURED_PLAYERS (which is [] today). The fallback
                    // path renders a placeholder pts badge so the rail still
                    // works if the endpoint fails — but in practice the
                    // empty-state branch covers pre-tournament.
                    const player = "player" in entry ? entry.player : entry
                    const points = "points" in entry ? entry.points : Math.round(player.rating / 9)
                    return (
                      <button
                        key={player.id}
                        type="button"
                        onClick={() => openPlayerFloor(player.id, player.shortName)}
                        disabled={openingCard === player.id}
                        className="flex flex-col items-center gap-2 flex-shrink-0 disabled:opacity-50"
                      >
                        <PlayerCardComponent player={player} size="sm" />
                        <span className="mono tab text-[11px] text-primary font-bold">
                          +{points} pts
                        </span>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <EmptyState
                  icon={<Trophy />}
                  title="Awaiting first matchday"
                  description="Top performers appear here once practice matches start scoring."
                  size="sm"
                />
              )}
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
              {currentTopRatedPlayers.length > 0 ? (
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
              ) : (
                <EmptyState
                  icon={<Trophy />}
                  title="Awaiting first matchday"
                  description="Top stat earners appear here once practice matches start scoring."
                  size="sm"
                />
              )}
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
              <RecentSalesRail
                sales={data.recentSales}
                loading={dashLoading}
                openingCardId={openingCard}
                onClick={(sale: RecentSale) => {
                  if (sale.cardId) openCardById(sale.cardId, sale.playerName, sale.playerId)
                  else if (sale.playerId) openPlayerFloor(sale.playerId, sale.playerName)
                  else router.push(`/marketplace?q=${encodeURIComponent(sale.playerName)}`)
                }}
              />
            </Section>

          </div>

          {/* ---- Right rail (lg+ only) — actions + disclosures ----- */}
          <div className="flex flex-col gap-6 min-w-0">
            <QuickActions startersAssigned={startersAssigned} />
            <PrizePoolCard prizePool={prizePool} />
            {!isAuthenticated && (
              <section className="tf-card p-5">
                <h3 className="font-display text-[22px] mb-1">Join the game</h3>
                <p className="text-muted text-[14px] mb-3.5">Free starter pack — one per account. 11 player cards across six competitions.</p>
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
