"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useState } from "react"
import {
  ShoppingCart,
  Trophy,
  Zap,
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
import { PageHeader } from "@/components/ui/page-header"
import { usePrizePool } from "@/lib/use-prize-pool"
import { ALL_PLAYERS } from "@/data/players"
import { cn } from "@/lib/utils"
import { WORLD_CUP_START, getCountdown, formatCurrency } from "@/lib/utils"
import { Skeleton } from "@/components/ui/skeleton"
import { HelpButton } from "@/components/ui/help-button"
import { fetchCardById, fetchListings } from "@/lib/marketplace"
import { getStarterSlotKeys } from "@/lib/formations"
import type { PlayerCard, Position, PlayerRank } from "@/types"
import { RANK_LABELS } from "@/types"

// ---- Static reference data ------------------------------------------------

// Featured strip — top World Class players, the v2 "In form this week"
// surface. Until live matchday-gain data is wired we sort by rating
// descending and take the top five.
const FEATURED_PLAYERS = ALL_PLAYERS.filter((p) => p.rank === "world-class")
  .sort((a, b) => b.rating - a.rating)
  .slice(0, 5)

const POSITION_GROUPS: { position: Position; label: string; short: string }[] = [
  { position: "GK",  label: "Goalkeepers", short: "GK" },
  { position: "DEF", label: "Defenders",   short: "DEF" },
  { position: "MID", label: "Midfielders", short: "MID" },
  { position: "FWD", label: "Forwards",    short: "FWD" },
]

function topByPosition(position: Position) {
  return ALL_PLAYERS.filter((p) => p.position === position)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 4)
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
  const { isAuthenticated, displayName, login } = useAuth()
  const { hasClaimed, cards, squad, userId, userPoints } = useAppStore()
  const { balance: prizePool } = usePrizePool()
  const router = useRouter()
  const [data, setData] = useState<DashboardData>({ top10: [], recentSales: [], userRank: null, totalUsers: 0 })
  const [dashLoading, setDashLoading] = useState(true)
  const [dashError, setDashError] = useState(false)
  const [selectedCard, setSelectedCard] = useState<PlayerCard | null>(null)
  const [openingCard, setOpeningCard] = useState<string | null>(null)
  const [positionTab, setPositionTab] = useState<Position>("MID")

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
  const totalStarters = starterSlots.length
  type SquadRec = Record<string, string | null | unknown>
  const squadRec = squad as SquadRec
  const startersAssigned = starterSlots.filter((s) => squadRec[s] != null).length
  const countdown = getCountdown(WORLD_CUP_START)

  // Rough squad value — sum of rating × $1.2 across the user's cards.
  // Until the marketplace ships a real per-card price feed this is the
  // best proxy; it tracks with portfolio quality the way the v2 mock
  // intended.
  const squadValue = useMemo(
    () => cards.reduce((sum, c) => sum + c.player.rating * 1.2, 0),
    [cards],
  )

  useEffect(() => {
    let cancelled = false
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

  const rankDisplay = data.userRank ? `#${data.userRank.toLocaleString()}` : "--"
  const rankSub = data.userRank && data.totalUsers
    ? `Top ${Math.round((data.userRank / data.totalUsers) * 100)}%`
    : hasClaimed
      ? "Earn points in matches"
      : "Build a squad"

  const currentPositionTop = useMemo(() => topByPosition(positionTab), [positionTab])

  const dateLabel = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })

  return (
    <>
      {/* ---- Mobile hero band (md-down) ----------------------------------
          Replaces the desktop PageHeader. Pitch-stripes backdrop for the
          broadcast feel, compact italic-serif welcome that highlights
          the display name in brand green, and a kickoff pill with the
          full d/h/m countdown inline. */}
      <div
        className="md:hidden relative overflow-hidden border-b border-border-subtle"
        style={{
          padding: "18px 16px 22px",
          background: "linear-gradient(180deg, var(--surface-raised) 0%, var(--surface-base) 100%)",
        }}
      >
        <div className="pitch-stripes absolute inset-0 opacity-55" aria-hidden />
        <div className="relative">
          <div className="eyebrow mb-1.5">{dateLabel}</div>
          <h1 className="serif font-normal text-[28px] leading-[1.05] tracking-tight text-text-primary">
            {isAuthenticated ? (
              <>
                Welcome back, <span className="text-primary">{displayName}</span>
              </>
            ) : (
              "Welcome to TeamFooty"
            )}
          </h1>

          {/* Kickoff pill — warn-tinted, three `NN[d|h|m]` pairs inline. */}
          <div
            className="mt-3.5 flex items-center gap-2.5 px-3 py-2 rounded-[10px]"
            style={{
              background: "rgba(245,182,66,0.08)",
              border: "1px solid rgba(245,182,66,0.22)",
            }}
          >
            <span className="eyebrow" style={{ color: "var(--rank-worldclass)" }}>
              Kickoff
            </span>
            <div className="ml-auto flex items-baseline gap-1">
              <span className="serif tab text-[22px] leading-none text-text-primary">{countdown.days}</span>
              <span className="mono text-[10px] text-muted">d</span>
              <span className="serif tab text-[22px] leading-none text-text-primary ml-1">{countdown.hours}</span>
              <span className="mono text-[10px] text-muted">h</span>
              <span className="serif tab text-[22px] leading-none text-text-primary ml-1">{countdown.minutes}</span>
              <span className="mono text-[10px] text-muted">m</span>
            </div>
          </div>
        </div>
      </div>

      {/* ---- Desktop PageHeader (md-up) ---------------------------------
          Actions intentionally empty — notifications live in the sidebar
          chip, and the primary onboarding CTA is the gradient pill
          rendered just below the stat strip (handles both claim-pack
          and build-squad states). Keeping the header clean avoids
          three competing calls-to-action on first paint. */}
      <div className="hidden md:block">
        <PageHeader
          breadcrumb={isAuthenticated ? `Dashboard · ${dateLabel}` : "Dashboard"}
          title={
            <span className="flex items-baseline gap-3">
              {isAuthenticated ? `Welcome back, ${displayName}` : "Welcome to TeamFooty"}
              <HelpButton name="dashboard" size="sm" />
            </span>
          }
          subtitle="Matchday-by-matchday fantasy football · World Cup 2026"
        />
      </div>

      {/* ---- Mobile 3-up stat strip (md-down) ---------------------------
          Compact density for phones — drops the Days-to-Kickoff cell
          since the hero kickoff pill already shows that. Hairline
          dividers sit directly under the hero band with no rounded
          corners on mobile so the strip reads as part of the header. */}
      <div className="md:hidden grid grid-cols-3 gap-px bg-border-subtle border-b border-border-subtle">
        <HeroStat
          label="Points"
          value={userPoints.weighted ? userPoints.weighted.toLocaleString() : "0"}
          sub={userPoints.weighted ? "Weighted score" : "+0 wk"}
          tone="brand"
          compact
        />
        <HeroStat
          label="Rank"
          value={rankDisplay}
          sub={rankSub}
          compact
        />
        <HeroStat
          label="Squad Val"
          value={formatCurrency(squadValue)}
          sub={`${cards.length} card${cards.length === 1 ? "" : "s"}`}
          compact
        />
      </div>

      <div className="px-5 md:px-10 pt-4 md:pt-6 pb-16">
        {/* ---- Onboarding pill ---------------------------------------------
            Single CTA that flips copy based on state:
              pre-claim             → "Claim your free pack"
              post-claim, < 8 start → "Build your squad"
              complete              → hidden
            Replaces the two legacy `CtaBanner` cards + the mobile-only
            sticky pill. S0 gives each user exactly one pack, so there's
            never a "next pack ready" state. */}
        {isAuthenticated && (() => {
          if (hasClaimed && startersAssigned >= totalStarters) return null
          const preClaim = !hasClaimed
          const pillHref = preClaim ? "/pack" : "/team"
          const title = preClaim ? "Claim your free pack" : "Build your squad"
          const sub = preClaim
            ? "11 cards — enough to build a full squad"
            : `${startersAssigned}/${totalStarters} starters assigned — pick the rest to earn points`
          const Icon = preClaim ? Zap : UsersIcon
          return (
            <Link
              href={pillHref}
              className="flex items-center gap-3 w-full px-3.5 py-3.5 rounded-[14px] mb-5"
              style={{
                background: "linear-gradient(135deg, var(--brand) 0%, #15803d 100%)",
                color: "var(--brand-foreground)",
              }}
            >
              <div
                className="w-9 h-9 rounded-[10px] flex items-center justify-center flex-shrink-0"
                style={{ background: "rgba(4,17,10,0.15)" }}
              >
                <Icon className="w-[18px] h-[18px]" strokeWidth={2.2} />
              </div>
              <div className="flex-1 text-left min-w-0">
                <div className="text-[14px] font-bold leading-tight">{title}</div>
                <div className="text-[12px] opacity-80 font-medium mt-0.5 truncate">
                  {sub}
                </div>
              </div>
              <ChevronRight className="w-[18px] h-[18px] flex-shrink-0" />
            </Link>
          )
        })()}

        {/* ---- Desktop 4-up stat strip (md-up) -------------------------- */}
        <div className="hidden md:grid grid-cols-4 gap-px bg-border-subtle border border-border-subtle rounded-lg overflow-hidden mb-7">
          <HeroStat label="Your Points" value={userPoints.weighted ? userPoints.weighted.toLocaleString() : "0"} sub={userPoints.weighted ? "Weighted score" : "Earn in matches"} tone="brand" />
          <HeroStat label="Squad Value" value={formatCurrency(squadValue)} sub={`${cards.length} cards · ${startersAssigned}/8 starters`} />
          <HeroStat label="Global Rank" value={rankDisplay} sub={rankSub} />
          <HeroStat label="Days to Kickoff" value={String(countdown.days)} sub="June 11, 2026" tone="wc" />
        </div>

        {dashError && (
          <div className="bg-state-danger/10 border border-state-danger/20 rounded-md px-4 py-2 mb-5 text-center">
            <p className="text-state-danger text-sm">
              Failed to load dashboard data.{" "}
              <button className="underline" onClick={() => window.location.reload()}>Retry</button>
            </p>
          </div>
        )}

        {/* ---- Two-column body -------------------------------------------- */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6">
          {/* Left column */}
          <div className="flex flex-col gap-6">
            {/* ---- Featured cards carousel ---- */}
            <Section
              title="In form this week"
              subtitle="Top-rated World Class players · live gains arrive on matchday"
              linkHref="/marketplace?rank=world-class"
              linkText="View all"
            >
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                {FEATURED_PLAYERS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => openPlayerFloor(p.id, p.shortName)}
                    disabled={openingCard === p.id}
                    className="flex flex-col items-center gap-2 disabled:opacity-50"
                  >
                    <PlayerCardComponent player={p} size="sm" />
                    <div className="flex items-baseline justify-between w-full px-0.5">
                      <span className="mono tab text-[11px] text-primary">+{Math.round(p.rating / 9)}pts</span>
                      <span className="mono tab text-[11px] text-muted">${(p.rating * 1.2).toFixed(0)}</span>
                    </div>
                  </button>
                ))}
              </div>
            </Section>

            {/* ---- Recent trades + next fixture -------------------------- */}
            <div className="grid grid-cols-1 md:grid-cols-[1.4fr_1fr] gap-6">
              <Section title="Recent trades" linkHref="/marketplace" linkText="Marketplace" eyebrow="Last 24h">
                <div>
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
                    data.recentSales.slice(0, 5).map((sale, i) => {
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
                            i < data.recentSales.length - 1 && i < 4 && "border-b border-border-subtle",
                          )}
                        >
                          <div
                            className="w-8 h-8 mono tab rounded-md flex items-center justify-center text-[11px] font-bold"
                            style={{ background: rankBgVar[tone], color: rankFgVar[tone] }}
                          >
                            {sale.rating}
                          </div>
                          <div>
                            <div className="text-[13px] text-text-primary font-medium">{sale.playerName}</div>
                            <div className="text-[11px] text-muted">→ {sale.buyer} · {sale.timeAgo}</div>
                          </div>
                          <div className="serif tab text-lg text-text-primary">${sale.price.toFixed(2)}</div>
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

              {/* Next fixture / Season Pool teaser — real fixture feed lands
                  in a later phase; for now it showcases the Season Pool so
                  new users see the economics at a glance. */}
              <section
                className="rounded-lg border border-border-subtle p-5 flex flex-col"
                style={{ background: "linear-gradient(180deg, var(--surface-raised) 0%, var(--surface-elevated) 100%)" }}
              >
                <div className="eyebrow">Season Pool</div>
                <div className="serif tab text-[44px] leading-none mt-2 text-text-primary">
                  {formatCurrency(Number(prizePool) || 0)}
                </div>
                <p className="text-[13px] text-muted mt-2.5 leading-snug">
                  5% of marketplace fees flow here. S0 pays out in packs + Elite
                  cards; cash payouts begin with the 2026/27 club season.
                </p>
                <div className="mt-auto pt-5 border-t border-border-subtle">
                  <div className="flex justify-between items-baseline">
                    <span className="text-[12px] text-muted">Your contribution</span>
                    <span className="mono tab text-[13px] text-text-primary">$0.00</span>
                  </div>
                  <div className="flex justify-between items-baseline mt-2.5">
                    <span className="text-[12px] text-muted">Top 1,000 tier</span>
                    <span className="mono tab text-[13px] text-primary">5 Elite cards</span>
                  </div>
                  <div className="flex justify-between items-baseline mt-2.5">
                    <span className="text-[12px] text-muted">Winner tier</span>
                    <span className="text-[13px] text-text-primary">1-of-1 Elite card</span>
                  </div>
                </div>
              </section>
            </div>

            {/* ---- Top rated by position (tabbed) ------------------------ */}
            <Section
              title={`Top rated · ${POSITION_GROUPS.find((g) => g.position === positionTab)?.label}`}
              linkHref="/marketplace"
              linkText="Browse market"
            >
              <div className="flex gap-1 mb-5">
                {POSITION_GROUPS.map((g) => (
                  <button
                    key={g.position}
                    onClick={() => setPositionTab(g.position)}
                    className={cn(
                      "mono tab text-[11px] font-semibold px-3 py-1.5 rounded-sm transition-colors",
                      positionTab === g.position
                        ? "bg-surface-elevated text-text-primary border border-border-soft"
                        : "text-muted border border-transparent hover:text-text-primary",
                    )}
                  >
                    {g.short}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                {currentPositionTop.map((p, i) => {
                  const tone = rankTone(p.rank)
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => openPlayerFloor(p.id, p.shortName)}
                      disabled={openingCard === p.id}
                      className="tf-card-inner hover-lift p-3.5 text-left disabled:opacity-50"
                    >
                      <div className="flex items-baseline justify-between">
                        <span className={cn("serif tab text-sm", i === 0 ? "text-rank-worldclass" : i === 1 ? "text-rank-squad" : "text-muted")}>
                          #{i + 1}
                        </span>
                        <span className="mono text-[10px]" style={{ color: rankFgVar[tone] }}>
                          {RANK_LABELS[p.rank]}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-2.5 mt-3.5">
                        <div className="serif tab text-[34px] leading-none text-text-primary">{p.rating}</div>
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium truncate text-text-primary">{p.shortName}</div>
                          <div className="mono text-[10px] text-muted uppercase tracking-[0.08em] truncate">{p.nationality}</div>
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            </Section>

            {/* ---- Your collection strip --------------------------------- */}
            {isAuthenticated && hasClaimed && cards.length > 0 && (
              <Section title="Your collection" linkHref="/profile" linkText="View all" eyebrow={`${cards.length} / 22 cards`}>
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
          </div>

          {/* Right rail */}
          <div className="flex flex-col gap-4">
            {/* Top 10 leaderboard */}
            <section className="tf-card p-5">
              <div className="flex items-baseline justify-between mb-3.5">
                <h3 className="serif text-lg font-normal">Top 10</h3>
                <span className="eyebrow">Live</span>
              </div>
              {dashLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex items-center justify-between px-1 py-2">
                    <div className="flex items-center gap-3">
                      <Skeleton className="h-4 w-4" />
                      <Skeleton className="h-3 w-20" />
                    </div>
                    <Skeleton className="h-3 w-8" />
                  </div>
                ))
              ) : data.top10.length > 0 ? (
                <>
                  {data.top10.slice(0, 5).map((entry, i, arr) => (
                    <div
                      key={entry.rank}
                      className={cn(
                        "flex items-center gap-3 px-1 py-2.5",
                        i < arr.length - 1 && "border-b border-border-subtle",
                      )}
                    >
                      <span
                        className={cn(
                          "serif tab text-base w-5.5",
                          entry.rank === 1 && "text-rank-worldclass",
                          entry.rank === 2 && "text-rank-squad",
                          entry.rank === 3 && "text-[#c68456]",
                          entry.rank > 3 && "text-muted",
                        )}
                      >
                        {entry.rank}
                      </span>
                      <span className="flex-1 text-[13px] text-text-primary truncate">{entry.name}</span>
                      <span className="mono tab text-[12px] text-text-secondary">{entry.points.toLocaleString()}</span>
                    </div>
                  ))}
                  {data.userRank && data.userRank > 5 && (
                    <div className="mt-3 pt-2.5 border-t border-dashed border-border-subtle flex items-center gap-3 px-1">
                      <span className="serif tab text-sm text-primary w-8">
                        {data.userRank > 9999 ? `${(data.userRank / 1000).toFixed(1)}k` : data.userRank.toLocaleString()}
                      </span>
                      <span className="flex-1 text-[13px] text-primary">you</span>
                      <span className="mono tab text-[12px] text-primary">{userPoints.weighted.toLocaleString()}</span>
                    </div>
                  )}
                </>
              ) : (
                <EmptyState
                  icon={<Trophy />}
                  title="Opens at kickoff"
                  description="The top 10 appears here on day 1 of the tournament."
                  size="sm"
                />
              )}
            </section>

            {/* Countdown */}
            <section
              className="rounded-lg border border-border-subtle p-5"
              style={{
                background: "radial-gradient(120% 100% at 50% 0%, rgba(245,182,66,0.12) 0%, transparent 60%), var(--surface-raised)",
              }}
            >
              <div className="eyebrow" style={{ color: "var(--rank-worldclass)" }}>Kickoff in</div>
              <div className="flex gap-4 mt-2.5">
                {[
                  { v: countdown.days, l: "d" },
                  { v: countdown.hours, l: "h" },
                  { v: countdown.minutes, l: "m" },
                ].map(({ v, l }) => (
                  <div key={l}>
                    <div className="serif tab text-[40px] leading-none text-text-primary">{v}</div>
                    <div className="mono text-[10px] text-muted uppercase tracking-[0.1em] mt-1">{l}</div>
                  </div>
                ))}
              </div>
              <p className="mt-4 pt-3.5 border-t border-border-subtle text-[12px] text-muted leading-snug">
                Group stage opens Jun 11 in <span className="text-text-secondary">Los Angeles</span>. Lock in your starters and captain before kickoff.
              </p>
            </section>

            {/* Quick actions */}
            <section className="tf-card p-5">
              <h3 className="serif text-lg font-normal mb-3.5">Quick actions</h3>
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
                  sub="Upgrade 3 → 1"
                />
                <QuickAction
                  href="/marketplace?tab=barter"
                  icon={<Handshake className="w-4 h-4" />}
                  label="Review barters"
                  sub="Fee-free swaps"
                />
              </div>
            </section>

            {/* Signed-out CTA */}
            {!isAuthenticated && (
              <section className="tf-card p-5">
                <h3 className="serif text-lg font-normal mb-1">Join the game</h3>
                <p className="text-muted text-[13px] mb-3.5">Free during Season Zero. Claim your pack.</p>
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

function HeroStat({ label, value, sub, tone, compact }: {
  label: string
  value: string
  sub?: string
  tone?: "brand" | "wc" | null
  /** Compact variant for the 3-up mobile strip: smaller value + eyebrow
   *  so three cells fit without text truncation at 320px. */
  compact?: boolean
}) {
  const color = tone === "brand" ? "var(--brand)" : tone === "wc" ? "var(--rank-worldclass)" : "var(--text-primary)"
  return (
    <div
      className={cn(
        "bg-surface-base md:bg-surface-raised",
        compact ? "px-3 py-3" : "px-5 py-5 md:px-[22px] md:py-5",
      )}
    >
      <div className={cn("eyebrow", compact && "text-[9px]")}>{label}</div>
      <div
        className={cn(
          "serif tab leading-none",
          compact ? "text-[22px] mt-1.5" : "text-[32px] md:text-[40px] mt-2.5",
        )}
        style={{ color }}
      >
        {value}
      </div>
      {sub && (
        <div className={cn("text-muted", compact ? "mono text-[10px] mt-1 tracking-[0.04em]" : "text-[12px] mt-2")}>
          {sub}
        </div>
      )}
    </div>
  )
}

function Section({ title, subtitle, linkHref, linkText, eyebrow, children }: {
  title: string
  subtitle?: string
  linkHref?: string
  linkText?: string
  eyebrow?: string
  children: React.ReactNode
}) {
  return (
    <section className="tf-card p-5 md:p-6">
      <div className="flex items-baseline justify-between mb-4">
        <div>
          <h2 className="serif text-xl md:text-[26px] font-normal leading-tight">{title}</h2>
          {subtitle && <p className="text-muted text-[13px] mt-1">{subtitle}</p>}
        </div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        {linkHref && linkText && (
          <Link href={linkHref} className="mono text-[11px] text-primary hover:underline uppercase tracking-[0.08em]">
            {linkText} →
          </Link>
        )}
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
        <div className="text-[13px] font-medium text-text-primary truncate">{label}</div>
        <div className="text-[11px] text-muted truncate">{sub}</div>
      </div>
      <ChevronRight className="w-3.5 h-3.5 text-muted flex-shrink-0" />
    </Link>
  )
}
