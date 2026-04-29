"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { CompositeCardModal } from "@/components/ui/composite-card-modal"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Skeleton } from "@/components/ui/skeleton"
import { getPlayerById } from "@/data/players"
import { cn } from "@/lib/utils"
import { type PlayerCard, type PlayerRank } from "@/types"

// Public profile (`/u/[userId]`) — read-only mirror of the own-profile
// aesthetic. Differences from /profile:
//   * Eyebrow reads "TeamFooty Manager" (own profile too — single
//     consistent label across surfaces).
//   * No tab switcher — only the collection is visible. Trade and
//     Forge are owner-only by definition.
//   * No invite panel — you can only invite from your own profile.
//   * Stat mosaic is two cells (LW Points / Total Points) instead of
//     the owner's three (Points / Cards / Squad).
//   * Card click → composite modal in inspect-only mode (the modal
//     is non-transactional everywhere now, so the same surface works
//     read-only without changes).

interface PublicUser {
  id: string
  displayName: string | null
  totalPoints: number
  lastRoundPoints: number
  weightedScore: number
  formation: string
}

interface PublicCardLite {
  id: string
  playerId: string
  rank: PlayerRank
  isListed: boolean
}

export function PublicProfile({ userId }: { userId: string }) {
  const router = useRouter()
  const [user, setUser] = useState<PublicUser | null>(null)
  const [cards, setCards] = useState<PublicCardLite[]>([])
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [openCard, setOpenCard] = useState<PlayerCard | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch(`/api/collection?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: { user: PublicUser | null; cards: PublicCardLite[] }) => {
        if (cancelled) return
        if (!d.user) {
          setNotFound(true)
        } else {
          setUser(d.user)
          setCards(d.cards || [])
        }
      })
      .catch(() => { if (!cancelled) setNotFound(true) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [userId])

  // Click a card → fetch the full PlayerCard shape (with ledger
  // fields) and open the composite modal. Modal is non-transactional
  // (PR1 collapse) so the same surface works for non-owned cards.
  async function handleCardClick(cardId: string) {
    try {
      const res = await fetch(`/api/card/${encodeURIComponent(cardId)}`)
      const data = await res.json()
      if (data?.card) setOpenCard(data.card as PlayerCard)
    } catch {
      // Non-fatal — modal just doesn't open.
    }
  }

  if (loading) return <LoadingState />
  if (notFound || !user) return <NotFoundState />

  const displayName = user.displayName || "Anonymous"
  const wcCount = cards.filter((c) => c.rank === "world-class").length
  const eliteCount = cards.filter((c) => c.rank === "elite").length
  const ftCount = cards.filter((c) => c.rank === "first-team").length
  const spCount = cards.filter((c) => c.rank === "squad-player").length

  const RANK_ORDER: Record<PlayerRank, number> = {
    "world-class": 0, "elite": 1, "first-team": 2, "squad-player": 3,
  }
  const sortedCards = [...cards].sort((a, b) => RANK_ORDER[a.rank] - RANK_ORDER[b.rank])

  return (
    <div className="min-h-screen">
      <main className="max-w-4xl mx-auto px-5 md:px-10 pt-4 pb-16">
        {/* Back button — flush at the top of the page. Uses
            router.back() when there's history (navigated from
            Wunderkinds), otherwise falls back to /. */}
        <button
          type="button"
          onClick={() => {
            if (typeof window !== "undefined" && window.history.length > 1) {
              router.back()
            } else {
              router.push("/")
            }
          }}
          className="inline-flex items-center gap-1.5 text-muted hover:text-foreground transition-colors text-sm mb-4 -ml-1"
          aria-label="Go back"
        >
          <ArrowLeft className="w-4 h-4" strokeWidth={2} />
          <span>Back</span>
        </button>

        {/* Header — avatar + eyebrow + name + chips */}
        <div className="flex items-center gap-4">
          <div
            className="w-16 h-16 md:w-20 md:h-20 rounded-full flex items-center justify-center shrink-0 serif text-2xl md:text-3xl text-text-inverse"
            style={{
              background: "linear-gradient(135deg, #22c55e, #0ea66b 50%, #f5b642 100%)",
              fontWeight: 700,
            }}
          >
            {displayName[0]?.toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <p className="eyebrow">TeamFooty Manager</p>
            <h1 className="font-display leading-none text-text-primary text-[24px] md:text-[40px] truncate">
              {displayName}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
              <span
                className="mono px-2 py-0.5 rounded-full text-[10px]"
                style={{
                  background: "var(--brand-soft)",
                  color: "var(--brand)",
                  letterSpacing: "0.04em",
                }}
              >
                S0 · Founder
              </span>
              <span className="mono uppercase tracking-[0.06em] text-[10px] text-muted">
                {user.formation}
              </span>
            </div>
          </div>
        </div>

        {/* Stats — LW Points | Total Points */}
        <div className="mt-5 md:mt-7 grid grid-cols-2 gap-px bg-border-subtle border border-border-subtle rounded-lg overflow-hidden">
          <StatCell label="LW Points" value={formatPoints(user.lastRoundPoints)} tone="brand" />
          <StatCell label="Total Points" value={formatPoints(user.totalPoints)} />
        </div>

        {/* Collection — rank chips, then card grid */}
        <div className="mt-8">
          {cards.length === 0 ? (
            <p className="text-center text-muted py-12 text-sm">
              This manager hasn&apos;t claimed any cards yet.
            </p>
          ) : (
            <>
              <div className="flex gap-1.5 text-[10px] sm:text-xs overflow-x-auto mb-3">
                {wcCount > 0 && <Chip color="text-yellow-400" bg="bg-yellow-500/10">{wcCount} WC</Chip>}
                {eliteCount > 0 && <Chip color="text-purple-400" bg="bg-purple-500/10">{eliteCount} Elite</Chip>}
                {ftCount > 0 && <Chip color="text-blue-400" bg="bg-blue-500/10">{ftCount} FT</Chip>}
                {spCount > 0 && <Chip color="text-slate-400" bg="bg-slate-500/10">{spCount} SP</Chip>}
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
                {sortedCards.map((card, i) => {
                  const player = getPlayerById(card.playerId)
                  if (!player) return null
                  return (
                    <div
                      key={card.id}
                      className="card-reveal"
                      style={{ animationDelay: `${i * 60}ms` }}
                    >
                      <PlayerCardComponent
                        player={player}
                        size="sm"
                        onClick={() => handleCardClick(card.id)}
                      />
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>

      </main>

      {openCard && (
        <CompositeCardModal card={openCard} onClose={() => setOpenCard(null)} />
      )}
    </div>
  )
}

function StatCell({
  label, value, tone,
}: {
  label: string
  value: string
  tone?: "brand"
}) {
  return (
    <div className="bg-surface-base px-4 py-3.5 md:py-4">
      <p className="mono text-[10px] text-muted tracking-widest uppercase">{label}</p>
      <p
        className={cn(
          "font-display tab text-2xl md:text-3xl leading-none mt-1",
          tone === "brand" ? "text-primary" : "text-foreground",
        )}
      >
        {value}
      </p>
    </div>
  )
}

function Chip({
  color, bg, children,
}: {
  color: string
  bg: string
  children: React.ReactNode
}) {
  return (
    <span className={cn(bg, color, "px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-lg font-bold whitespace-nowrap")}>
      {children}
    </span>
  )
}

function formatPoints(n: number): string {
  if (n === 0) return "0"
  const rounded = Math.round(n * 10) / 10
  return Number.isInteger(rounded) ? rounded.toLocaleString() : rounded.toFixed(1)
}

function LoadingState() {
  return (
    <div className="min-h-screen">
      <main className="max-w-4xl mx-auto px-5 md:px-10 pt-6 pb-16">
        <div className="flex items-center gap-4">
          <Skeleton className="w-16 h-16 md:w-20 md:h-20 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-48" />
          </div>
        </div>
        <Skeleton className="mt-7 h-20 rounded-lg" />
        <div className="mt-8 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
          {Array.from({ length: 12 }).map((_, i) => (
            <Skeleton key={i} className="aspect-[63/88] rounded-md" />
          ))}
        </div>
      </main>
    </div>
  )
}

function NotFoundState() {
  return (
    <div className="min-h-screen flex items-center justify-center p-8">
      <div className="text-center">
        <p className="text-foreground text-2xl font-black mb-2">Manager not found</p>
        <p className="text-muted text-sm mb-6">This profile link is invalid or the account was removed.</p>
        <Link
          href="/"
          className="inline-block bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-semibold px-6 py-2.5 rounded-xl transition-colors"
        >
          Go to TeamFooty →
        </Link>
      </div>
    </div>
  )
}
