"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useEffect } from "react"
import { ShoppingCart, Trophy } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { CompositeCardModal } from "@/components/ui/composite-card-modal"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { usePrizePool } from "@/lib/use-prize-pool"
import { ALL_PLAYERS } from "@/data/players"
import { cn } from "@/lib/utils"
import { WORLD_CUP_START, getCountdown } from "@/lib/utils"
import { Countdown } from "@/components/landing/countdown"
import { Skeleton } from "@/components/ui/skeleton"
import { HelpButton } from "@/components/ui/help-button"
import { fetchCardById, fetchListings } from "@/lib/marketplace"
import type { PlayerCard } from "@/types"

// Top-rated players by position (static until scoring starts). Position
// colour uses the semantic position-* tokens so GK/DEF/MID/FWD read
// consistently with the position badges on player cards.
const TOP_BY_POSITION = [
  {
    position: "FWD", label: "Forwards", color: "bg-position-fwd",
    players: ALL_PLAYERS.filter((p) => p.position === "FWD").sort((a, b) => b.rating - a.rating).slice(0, 5),
  },
  {
    position: "MID", label: "Midfielders", color: "bg-position-mid",
    players: ALL_PLAYERS.filter((p) => p.position === "MID").sort((a, b) => b.rating - a.rating).slice(0, 5),
  },
  {
    position: "DEF", label: "Defenders", color: "bg-position-def",
    players: ALL_PLAYERS.filter((p) => p.position === "DEF").sort((a, b) => b.rating - a.rating).slice(0, 5),
  },
  {
    position: "GK", label: "Goalkeepers", color: "bg-position-gk",
    players: ALL_PLAYERS.filter((p) => p.position === "GK").sort((a, b) => b.rating - a.rating).slice(0, 5),
  },
]

interface DashboardData {
  top10: { rank: number; name: string; points: number }[]
  recentSales: { cardId?: string; playerId?: string; playerName: string; rating: number; rank: string; price: number; buyer: string; timeAgo: string }[]
  userRank: number | null
  totalUsers: number
}

export function Dashboard() {
  const { isAuthenticated, displayName, login } = useAuth()
  const { hasClaimed, cards, squad, userId } = useAppStore()
  const { balance: prizePool } = usePrizePool()
  const router = useRouter()
  const [data, setData] = useState<DashboardData>({ top10: [], recentSales: [], userRank: null, totalUsers: 0 })
  const [dashLoading, setDashLoading] = useState(true)
  const [dashError, setDashError] = useState(false)
  // Clicking a card in the collection strip opens the composite modal so users
  // can list / view offers / negotiate barter inline without routing away.
  const [selectedCard, setSelectedCard] = useState<PlayerCard | null>(null)
  // Lightweight loading flag so a slow card-fetch click doesn't look broken.
  const [openingCard, setOpeningCard] = useState<string | null>(null)

  // Open the composite modal for a card the viewer doesn't necessarily own
  // (Recent Sales, notification deep-link, etc.). Tries local store first
  // (fast path for user's own cards), then the single-card endpoint, then
  // falls back to a filtered marketplace view so the click is never inert.
  const openCardById = async (cardId: string, fallbackPlayerName?: string) => {
    const owned = cards.find((c) => c.id === cardId)
    if (owned) { setSelectedCard(owned); return }
    setOpeningCard(cardId)
    const fetched = await fetchCardById(cardId)
    setOpeningCard(null)
    if (fetched) { setSelectedCard(fetched); return }
    if (fallbackPlayerName) router.push(`/marketplace?q=${encodeURIComponent(fallbackPlayerName)}`)
  }

  // Top-Rated Players don't carry a specific card — they're static Player
  // entries. If there's an active listing for the player we open the floor
  // listing in the composite modal; otherwise drop the user on the filtered
  // marketplace so they can still make an open offer or a barter request.
  const openPlayerFloor = async (playerId: string, playerName: string) => {
    setOpeningCard(playerId)
    const { listings } = await fetchListings()
    setOpeningCard(null)
    const forPlayer = listings.filter((l) => l.playerId === playerId)
    if (forPlayer.length === 0) {
      router.push(`/marketplace?q=${encodeURIComponent(playerName)}`)
      return
    }
    const floor = forPlayer.reduce((a, b) => (a.price <= b.price ? a : b))
    setSelectedCard(floor.card)
  }

  const starterSlots = ["gk", "def1", "def2", "def3", "mid1", "mid2", "mid3", "fwd1"] as const
  const startersAssigned = starterSlots.filter((s) => squad[s] !== null).length

  // Calculate live countdown
  const daysToKickoff = getCountdown(WORLD_CUP_START).days

  // Fetch real dashboard data. The "setDashLoading(true)" at the top of
  // the effect trips React 19's set-state-in-effect lint — intentional
  // here: we need the skeleton to flash on userId change. Alternative
  // (useReducer + status state machine) is more complexity than the
  // problem deserves; a per-line disable with this comment is honest.
  useEffect(() => {
    let cancelled = false
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDashLoading(true)
    setDashError(false)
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

  const rankDisplay = data.userRank ? `#${data.userRank}` : hasClaimed ? "--" : "--"
  const rankSub = data.userRank && data.totalUsers
    ? `Top ${Math.round((data.userRank / data.totalUsers) * 100)}%`
    : hasClaimed ? "Earn points in matches" : "Build a squad"

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-20">
      {/* Welcome header — display face so the greeting reads with
          personality instead of looking like form copy. */}
      <div className="mb-8">
        <div className="flex items-start gap-3">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground tracking-tight leading-[1.1]">
            {isAuthenticated ? `Welcome back, ${displayName}` : "Welcome to TeamFooty"}
          </h1>
          <HelpButton name="dashboard" size="sm" className="mt-1" />
        </div>
        <p className="text-muted text-sm mt-1.5">FIFA World Cup 2026 Fantasy Football</p>
      </div>

      {/* Quick stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
        <StatCard
          label="Season Pool"
          value={`$${prizePool}`}
          sub="Cash payouts start S26/27"
          color="text-primary"
        />
        <StatCard
          label="Your Cards"
          value={hasClaimed ? String(cards.length) : "0"}
          sub={hasClaimed ? `${startersAssigned}/8 starters` : "Claim your pack"}
          color="text-foreground"
        />
        <StatCard
          label="Countdown"
          value={String(daysToKickoff)}
          sub="days to kickoff"
          color="text-accent"
        />
        <StatCard
          label="Your Rank"
          value={rankDisplay}
          sub={rankSub}
          color="text-foreground"
        />
      </div>

      {/* Action cards for new users — sentence case, shorter CTA */}
      {isAuthenticated && !hasClaimed && (
        <div className="bg-gradient-to-r from-primary/10 to-accent/10 border border-primary/30 rounded-lg p-6 mb-8">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-lg font-semibold text-foreground tracking-tight">Claim your free pack</h3>
              <p className="text-muted text-sm mt-0.5">11 player cards — enough to build a full squad.</p>
            </div>
            <Link href="/profile">
              <Button size="lg">Open pack</Button>
            </Link>
          </div>
        </div>
      )}

      {isAuthenticated && hasClaimed && startersAssigned < 8 && (
        <div className="bg-gradient-to-r from-blue-500/10 to-blue-400/10 border border-blue-500/30 rounded-lg p-6 mb-8">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-foreground">Build your squad</h3>
              <p className="text-muted text-sm">You have {cards.length} cards. Assign your starting 8 to earn points.</p>
            </div>
            <Link href="/team">
              <Button size="lg">Build Squad</Button>
            </Link>
          </div>
        </div>
      )}

      {dashError && (
        <div className="bg-state-danger/10 border border-state-danger/20 rounded-xl p-3 mb-4 text-center">
          <p className="text-state-danger text-sm">Failed to load dashboard data. <button className="underline" onClick={() => window.location.reload()}>Retry</button></p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left column: Top players + recent sales */}
        <div className="lg:col-span-2 space-y-6">
          {/* Top-Rated Players by Position */}
          <Section title="Top-Rated Players" link="/leaderboard" linkText="Full Rankings">
            <div className="space-y-4">
              {TOP_BY_POSITION.map((group) => (
                <div key={group.position}>
                  <div className="flex items-center gap-2 mb-2">
                    <span className={cn("w-2 h-2 rounded-full", group.color)} />
                    <h4 className="text-foreground text-sm font-bold">{group.label}</h4>
                  </div>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {group.players.map((player, i) => (
                      <button
                        key={player.id}
                        onClick={() => openPlayerFloor(player.id, player.shortName)}
                        disabled={openingCard === player.id}
                        // Surface: elevated tier + subtle border so the card reads
                        // as a distinct chip against the section's raised surface.
                        // `bg-background` blended into the page color (looked
                        // "transparent"); `bg-surface-elevated` gives proper
                        // visual separation in both themes.
                        className="flex-shrink-0 bg-surface-elevated border border-border-subtle rounded-md p-3 w-36 sm:w-40 text-left hover:border-foreground/20 transition-colors disabled:opacity-50"
                      >
                        <div className="flex items-center gap-2 mb-1.5">
                          <span className={cn(
                            "font-display text-sm font-bold tabular",
                            // Medal colours — gold/silver/bronze for 1/2/3. The
                            // raw Tailwind values still work here since these are
                            // semantic icons (medal ranks), not theme surfaces.
                            i === 0 ? "text-amber-500" : i === 1 ? "text-slate-400" : i === 2 ? "text-orange-500" : "text-muted",
                          )}>
                            {i + 1}
                          </span>
                          <span className={cn(
                            "text-[10px] font-semibold px-1.5 py-0.5 rounded-xs text-white tabular",
                            group.color,
                          )}>
                            {player.rating}
                          </span>
                        </div>
                        <p className="text-foreground text-sm font-semibold truncate">{player.shortName}</p>
                        <p className="text-muted text-[11px] truncate">{player.nationality}</p>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Section>

          {/* Recent Sales — real data from trades table */}
          <Section title="Recent Sales" link="/marketplace" linkText="Marketplace">
            <div className="space-y-2">
              {dashLoading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="bg-background rounded-xl px-4 py-3 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Skeleton className="w-8 h-8 rounded-lg" />
                      <div className="space-y-1">
                        <Skeleton className="h-3 w-24" />
                        <Skeleton className="h-2 w-16" />
                      </div>
                    </div>
                    <Skeleton className="h-4 w-12" />
                  </div>
                ))
              ) : data.recentSales.length > 0 ? (
                data.recentSales.map((sale, i) => {
                  // Prefer a direct modal open via the fetched card; fall
                  // back to marketplace filter if the card record has been
                  // deleted (edge case — trades referencing missing cards).
                  const key = sale.cardId || `${sale.playerName}-${i}`
                  const handle = () => {
                    if (sale.cardId) openCardById(sale.cardId, sale.playerName)
                    else router.push(`/marketplace?q=${encodeURIComponent(sale.playerName)}`)
                  }
                  return (
                    <button
                      key={key}
                      onClick={handle}
                      disabled={openingCard === sale.cardId}
                      className="w-full bg-background rounded-xl px-4 py-3 flex items-center justify-between hover:bg-foreground/5 transition-colors disabled:opacity-50 text-left"
                    >
                      <div className="flex items-center gap-3">
                        <div className={cn(
                          "w-8 h-8 rounded-lg flex items-center justify-center text-[10px] font-black",
                          sale.rank === "world-class" ? "bg-yellow-500/20 text-yellow-400" :
                          sale.rank === "elite" ? "bg-purple-400/20 text-purple-300" :
                          sale.rank === "first-team" ? "bg-blue-400/20 text-blue-300" :
                          "bg-slate-400/20 text-slate-300"
                        )}>
                          {sale.rating}
                        </div>
                        <div>
                          <p className="text-foreground text-sm font-medium">{sale.playerName}</p>
                          <p className="text-muted text-xs">Bought by {sale.buyer}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-primary font-bold text-sm">${sale.price.toFixed(2)}</p>
                        <p className="text-muted text-[10px]">{sale.timeAgo}</p>
                      </div>
                    </button>
                  )
                })
              ) : (
                <EmptyState
                  icon={<ShoppingCart />}
                  title="No trades yet"
                  description="Be the first to buy or sell. Your listings power the Season Pool."
                  size="sm"
                />
              )}
            </div>
          </Section>

          {/* Your Cards (if signed in and claimed) */}
          {isAuthenticated && hasClaimed && cards.length > 0 && (
            <Section title="Your Collection" link="/profile" linkText="View All">
              <div className="flex gap-3 overflow-x-auto pb-2">
                {[...cards]
                  .sort((a, b) => {
                    const order = { "world-class": 0, "elite": 1, "first-team": 2, "squad-player": 3 }
                    return order[a.player.rank] - order[b.player.rank]
                  })
                  .slice(0, 6)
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
        </div>

        {/* Right column: Leaderboard + countdown */}
        <div className="space-y-6">
          {/* Mini leaderboard — real data */}
          <Section title="Top 10" link="/leaderboard" linkText="Full Rankings">
            <div className="space-y-1">
              {dashLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex items-center justify-between px-3 py-2">
                    <div className="flex items-center gap-3">
                      <Skeleton className="h-4 w-4" />
                      <Skeleton className="h-3 w-20" />
                    </div>
                    <Skeleton className="h-3 w-8" />
                  </div>
                ))
              ) : data.top10.length > 0 ? (
                data.top10.map((entry) => (
                  <div key={entry.rank} className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-foreground/5">
                    <div className="flex items-center gap-3">
                      <span className={cn(
                        "font-black text-sm w-5",
                        entry.rank <= 3
                          ? entry.rank === 1 ? "text-yellow-400" : entry.rank === 2 ? "text-slate-300" : "text-orange-400"
                          : "text-muted"
                      )}>
                        {entry.rank}
                      </span>
                      <span className="text-foreground text-sm">{entry.name}</span>
                    </div>
                    <span className="text-muted text-sm font-bold">{entry.points}</span>
                  </div>
                ))
              ) : (
                <EmptyState
                  icon={<Trophy />}
                  title="Opens at kickoff"
                  description="The top 10 appears here on day 1 of the tournament."
                  size="sm"
                />
              )}
            </div>
          </Section>

          {/* Countdown */}
          <div className="bg-card border border-card-border rounded-lg p-6 text-center">
            <p className="text-muted text-sm mb-3 uppercase tracking-wider font-medium">Kickoff in</p>
            <Countdown />
          </div>

          {/* Season Zero rewards */}
          <div className="bg-gradient-to-b from-primary/10 to-card border border-primary/30 rounded-lg p-6 text-center">
            <p className="text-primary text-sm font-semibold uppercase tracking-wider mb-1">Season Zero Rewards</p>
            <p className="text-2xl font-black text-foreground">Packs + Elite Cards</p>
            <p className="text-muted text-xs mt-1">Top performers win exclusive cards. Cash payouts launch S26/27 — watch the Season Pool grow.</p>
          </div>

          {/* Not signed in CTA */}
          {!isAuthenticated && (
            <div className="bg-card border border-card-border rounded-lg p-6 text-center">
              <h3 className="text-foreground font-bold mb-2">Join the Game</h3>
              <p className="text-muted text-sm mb-4">Free during Season Zero. Claim your pack.</p>
              <Button onClick={login} className="w-full">Sign in</Button>
            </div>
          )}
        </div>
      </div>

      {selectedCard && (
        <CompositeCardModal
          card={selectedCard}
          onClose={() => setSelectedCard(null)}
        />
      )}
    </div>
  )
}

function StatCard({ label, value, sub, color }: { label: string; value: string; sub: string; color: string }) {
  return (
    <div className="bg-card border border-card-border rounded-lg p-4">
      <p className="text-muted text-[11px] font-semibold uppercase tracking-[0.14em]">{label}</p>
      <p className={cn("font-display text-3xl font-bold tabular leading-none mt-2", color)}>{value}</p>
      <p className="text-muted text-[11px] mt-1.5 leading-tight">{sub}</p>
    </div>
  )
}

function Section({ title, link, linkText, children }: { title: string; link: string; linkText: string; children: React.ReactNode }) {
  return (
    <div className="bg-card border border-card-border rounded-lg p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-display text-lg font-semibold text-foreground tracking-tight">{title}</h3>
        <Link href={link} className="text-primary text-xs font-semibold hover:underline">{linkText}</Link>
      </div>
      {children}
    </div>
  )
}
