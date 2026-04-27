"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { RANK_LABELS, type PlayerRank } from "@/types"
import { Skeleton } from "@/components/ui/skeleton"

interface PublicUser {
  id: string
  displayName: string | null
  totalPoints: number
}

interface PublicCard {
  id: string
  playerId: string
  playerName: string
  position: "GK" | "DEF" | "MID" | "FWD"
  nationality: string
  nationalityCode: string
  rank: PlayerRank
  rating: number
  isListed: boolean
}

// Display order for rank groups.
const RANK_ORDER: PlayerRank[] = ["world-class", "elite", "first-team", "squad-player"]

const RANK_BG: Record<PlayerRank, string> = {
  "world-class": "from-yellow-500/20 to-yellow-500/5 border-yellow-500/30",
  "elite": "from-purple-500/20 to-purple-500/5 border-purple-500/30",
  "first-team": "from-blue-500/20 to-blue-500/5 border-blue-500/30",
  "squad-player": "from-slate-500/20 to-slate-500/5 border-slate-500/30",
}

const RANK_TEXT: Record<PlayerRank, string> = {
  "world-class": "text-yellow-400",
  "elite": "text-purple-400",
  "first-team": "text-blue-400",
  "squad-player": "text-slate-400",
}

export function PublicProfile({ userId }: { userId: string }) {
  const [loading, setLoading] = useState(true)
  const [user, setUser] = useState<PublicUser | null>(null)
  const [cards, setCards] = useState<PublicCard[]>([])
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const res = await fetch(`/api/collection?userId=${encodeURIComponent(userId)}`)
        const data = await res.json()
        if (cancelled) return
        if (!data.user) {
          setNotFound(true)
        } else {
          setUser(data.user)
          setCards(data.cards || [])
        }
      } catch {
        if (!cancelled) setNotFound(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [userId])

  if (loading) return <LoadingState />
  if (notFound || !user) return <NotFoundState />

  // Group cards by rank for a clean visual grouping.
  const byRank: Record<PlayerRank, PublicCard[]> = {
    "world-class": [],
    "elite": [],
    "first-team": [],
    "squad-player": [],
  }
  for (const c of cards) byRank[c.rank]?.push(c)

  const listedCount = cards.filter((c) => c.isListed).length
  const displayName = user.displayName || "Anonymous"

  return (
    <div className="min-h-screen">
      <main className="max-w-4xl mx-auto px-4 py-12">
        {/* Header */}
        <div className="mb-10 text-center">
          <div className="inline-block bg-card border border-card-border rounded-lg px-8 py-6">
            <p className="text-muted text-[11px] uppercase tracking-[0.18em] font-semibold mb-2">TeamFooty player</p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-foreground tracking-tight leading-[1.05]">{displayName}</h1>
            <div className="flex items-center justify-center gap-8 mt-5 text-sm">
              <Stat label="Points" value={formatPoints(user.totalPoints)} />
              <Stat label="Cards" value={String(cards.length)} />
              {listedCount > 0 && <Stat label="Listed" value={String(listedCount)} />}
            </div>
          </div>
        </div>

        {/* Collection */}
        {cards.length === 0 ? (
          <p className="text-center text-muted py-12 text-sm">
            This player hasn&apos;t claimed any cards yet.
          </p>
        ) : (
          <div className="space-y-8">
            {RANK_ORDER.map((rank) => {
              const group = byRank[rank]
              if (group.length === 0) return null
              return (
                <section key={rank}>
                  <div className="flex items-center gap-2.5 mb-3">
                    <h2 className={`font-display text-sm font-semibold uppercase tracking-[0.18em] ${RANK_TEXT[rank]}`}>
                      {RANK_LABELS[rank]}
                    </h2>
                    <span className="text-muted text-xs tabular">{group.length}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                    {group.map((c) => (
                      <PublicCardTile key={c.id} card={c} />
                    ))}
                  </div>
                </section>
              )
            })}
          </div>
        )}

        {/* Footer CTA for visitors */}
        <div className="mt-16 text-center">
          <p className="text-muted text-sm mb-4">Want to build your own squad for the World Cup?</p>
          <Link
            href="/"
            className="inline-block bg-primary hover:bg-brand-emphasis text-primary-foreground text-sm font-semibold px-6 py-2.5 rounded-md transition-colors"
          >
            Play TeamFooty →
          </Link>
        </div>
      </main>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-display text-foreground font-bold text-[22px] leading-none tabular">{value}</p>
      <p className="text-muted text-[11px] uppercase tracking-[0.14em] mt-1.5">{label}</p>
    </div>
  )
}

function PublicCardTile({ card }: { card: PublicCard }) {
  return (
    <div
      className={`relative bg-gradient-to-b border rounded-xl p-3 ${RANK_BG[card.rank]}`}
    >
      <div className="flex items-center justify-between mb-2">
        <span className={`text-[10px] font-black uppercase ${RANK_TEXT[card.rank]}`}>
          {RANK_LABELS[card.rank]}
        </span>
        <span className="text-muted text-[10px]">{card.position}</span>
      </div>
      <p className="text-foreground font-bold text-sm truncate">{card.playerName}</p>
      <p className="text-muted text-[10px] truncate">{card.nationality}</p>
      <div className="flex items-center justify-between mt-2">
        <span className="text-foreground font-black text-lg">{card.rating}</span>
        {card.isListed && (
          <span className="bg-primary/20 text-primary text-[9px] font-semibold px-1.5 py-0.5 rounded">LISTED</span>
        )}
      </div>
    </div>
  )
}

function LoadingState() {
  return (
    <div className="min-h-screen">
      <main className="max-w-4xl mx-auto px-4 py-12">
        <div className="mb-8 text-center">
          <Skeleton className="h-24 w-64 mx-auto rounded-lg" />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {Array.from({ length: 10 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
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
        <p className="text-foreground text-2xl font-black mb-2">Player not found</p>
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

function formatPoints(pts: number): string {
  if (pts === 0) return "0"
  if (pts < 10) return pts.toFixed(1)
  return Math.round(pts).toString()
}
