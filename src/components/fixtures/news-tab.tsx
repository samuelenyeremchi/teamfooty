"use client"

// Fixtures News tab. Consumes /api/news?all=1 — same endpoint that
// feeds the home HotNewsCarousel, just with the cap lifted so the
// fuller feed renders. Items are grouped by category so users can
// scan injuries vs suspensions vs match-day highlights without
// scrubbing the whole list.
//
// Item categories surfaced:
//   - injury / suspension   availability changes (drives squad decisions)
//   - hat-trick / motm      post-match performance
//   - personal-best         viewer-specific (cards they own)
//   - seasonal              evergreen placeholders pre-tournament
//
// Tap-target: items with a player open the marketplace search for
// that player (or the user's owned card if they have one); seasonal
// items follow their bundled href.

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { AlertTriangle, ShieldAlert, Trophy, Star, Sparkles, Calendar } from "lucide-react"
import { useAppStore } from "@/lib/store"
import type { PlayerCard, PlayerRank } from "@/types"
import { RANK_COLORS } from "@/types"
import { cn } from "@/lib/utils"

interface NewsPlayer {
  id: string
  shortName: string
  nationality: string
  nationalityCode: string
  position: string
  rank: string
}

interface NewsItem {
  id: string
  type: "hat-trick" | "motm" | "personal-best" | "injury" | "suspension" | "seasonal"
  player: NewsPlayer | null
  verb: string
  context: string
  seasonalHeadline?: string
  seasonalHref?: string
  weight: number
  publishedAt?: string
}

const TYPE_TINT: Record<NewsItem["type"], { bg: string; text: string; border: string }> = {
  injury:        { bg: "bg-orange-500/10",   text: "text-orange-400",    border: "border-orange-500/30" },
  suspension:    { bg: "bg-red-500/10",      text: "text-red-400",       border: "border-red-500/30" },
  "hat-trick":   { bg: "bg-yellow-500/10",   text: "text-yellow-400",    border: "border-yellow-500/30" },
  motm:          { bg: "bg-amber-400/10",    text: "text-amber-300",     border: "border-amber-400/30" },
  "personal-best":{ bg: "bg-emerald-500/10", text: "text-emerald-400",   border: "border-emerald-500/30" },
  seasonal:      { bg: "bg-surface-elevated",text: "text-text-secondary",border: "border-border-subtle" },
}

function IconForType({ type }: { type: NewsItem["type"] }) {
  const cls = "w-3.5 h-3.5 shrink-0"
  switch (type) {
    case "injury":        return <AlertTriangle className={cls} strokeWidth={2.4} />
    case "suspension":    return <ShieldAlert className={cls} strokeWidth={2.4} />
    case "hat-trick":     return <Trophy className={cls} strokeWidth={2.4} />
    case "motm":          return <Star className={cls} strokeWidth={2.4} fill="currentColor" />
    case "personal-best": return <Sparkles className={cls} strokeWidth={2.4} />
    case "seasonal":      return <Calendar className={cls} strokeWidth={2.4} />
  }
}

const TYPE_LABEL: Record<NewsItem["type"], string> = {
  injury:        "Injury",
  suspension:    "Suspension",
  "hat-trick":   "Hat-trick",
  motm:          "MOTM",
  "personal-best":"Personal best",
  seasonal:      "Tournament",
}

export function NewsTab({ initialItems }: { initialItems?: NewsItem[] } = {}) {
  const { userId, cards } = useAppStore()
  // initialItems is the /dev/preview escape hatch — when supplied,
  // skip the fetch entirely and render against the mock list. Lets
  // the design be reviewable before /api/news has any data.
  const usePreloaded = initialItems !== undefined
  const [items, setItems] = useState<NewsItem[] | null>(initialItems ?? null)
  const [error, setError] = useState(false)

  // Owned-player set so headlines prepend "Your " for ownership.
  const ownedByPlayer = useMemo(() => {
    const map = new Map<string, PlayerCard>()
    for (const c of cards) {
      if (!map.has(c.playerId)) map.set(c.playerId, c)
    }
    return map
  }, [cards])

  useEffect(() => {
    if (usePreloaded) return
    let cancelled = false
    const url = userId
      ? `/api/news?all=1&userId=${encodeURIComponent(userId)}`
      : "/api/news?all=1"
    fetch(url)
      .then((r) => r.json())
      .then((d: { items?: NewsItem[] }) => {
        if (cancelled) return
        setItems(Array.isArray(d?.items) ? d.items : [])
        setError(false)
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
    return () => { cancelled = true }
  }, [userId, usePreloaded])

  if (items == null && !error) {
    return (
      <div className="space-y-2 py-1">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-16 bg-surface-elevated rounded-md animate-pulse" />
        ))}
      </div>
    )
  }

  if (error) {
    return (
      <div className="bg-state-danger/10 border border-state-danger/20 rounded-md px-3 py-2 text-state-danger text-sm">
        Couldn&apos;t load news.{" "}
        <button
          type="button"
          className="underline underline-offset-2 hover:opacity-80"
          onClick={() => window.location.reload()}
        >
          Retry
        </button>
      </div>
    )
  }

  if (!items || items.length === 0) {
    return (
      <div className="py-12 text-center">
        <div className="eyebrow eyebrow-acid mb-1.5">No news yet</div>
        <p className="text-sm text-muted">Injury news + match highlights land here once the tournament starts.</p>
      </div>
    )
  }

  return (
    <ul className="space-y-2 py-1">
      {items.map((item) => (
        <NewsRow key={item.id} item={item} owned={item.player ? ownedByPlayer.has(item.player.id) : false} />
      ))}
    </ul>
  )
}

function NewsRow({ item, owned }: { item: NewsItem; owned: boolean }) {
  const tint = TYPE_TINT[item.type]
  const player = item.player
  const playerRank = player?.rank as PlayerRank | undefined
  const rankAccent = playerRank ? RANK_COLORS[playerRank].text : null

  // Resolve the destination. Player-driven items deep-link to the
  // marketplace search; seasonal items use their bundled href.
  const href = item.type === "seasonal"
    ? item.seasonalHref ?? "/"
    : player
      ? `/marketplace?q=${encodeURIComponent(player.shortName)}`
      : "/"

  const headline = item.type === "seasonal"
    ? item.seasonalHeadline ?? ""
    : player
      ? `${owned ? "Your " : ""}${player.shortName} ${item.verb}`.trim()
      : ""

  return (
    <li>
      <Link
        href={href}
        className="block bg-card border border-card-border rounded-md hover:bg-surface-elevated transition-colors"
      >
        <div className="flex items-start gap-3 p-3">
          <span
            className={cn(
              "shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-md border",
              tint.bg, tint.text, tint.border,
            )}
          >
            <IconForType type={item.type} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className={cn("mono uppercase text-[9px] tracking-[0.14em] font-semibold", tint.text)}>
                {TYPE_LABEL[item.type]}
              </span>
              {player && (
                <span className="mono uppercase text-[9px] tracking-[0.14em] text-text-quaternary">
                  {player.position} · {player.nationalityCode}
                </span>
              )}
            </div>
            <p className={cn("text-sm text-text-primary mt-1 leading-snug", rankAccent && "font-semibold")}>
              <span className={rankAccent ?? undefined}>{headline}</span>
            </p>
            {item.context && (
              <p className="text-[12px] text-muted mt-0.5 leading-snug">{item.context}</p>
            )}
          </div>
        </div>
      </Link>
    </li>
  )
}
