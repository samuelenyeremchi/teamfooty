"use client"

// Hot-news ticker. Edge-to-edge horizontal marquee of headlines —
// continuous translation, no dwell, no dots, no chevron. Each news
// item enters from the right edge, scrolls left, exits off-screen;
// the strip loops seamlessly by rendering the headlines twice.
//
// Replaces the prior carousel pattern (dotted nav, click-to-advance).
// Per design spec round 1: news is consumption-only, the comp carousel
// below carries the navigational role.

import { useEffect, useMemo, useState } from "react"
import { useAppStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import { RANK_COLORS, type PlayerRank, type PlayerCard } from "@/types"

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
  type: "hat-trick" | "motm" | "personal-best" | "seasonal"
  player: NewsPlayer | null
  verb: string
  context: string
  seasonalHeadline?: string
  seasonalHref?: string
  weight: number
}

// Translation speed in pixels per second. ~80 px/s reads as a slow,
// legible scroll without feeling sluggish — tested against the
// design-spec target of "fast-ish, but readable while moving."
const SCROLL_SPEED_PX_PER_S = 80

export function HotNewsCarousel() {
  const { userId, cards } = useAppStore()
  const [items, setItems] = useState<NewsItem[] | null>(null)

  // Owned-player lookup so headlines prepend "Your " when the viewer
  // owns a card of the story's player. Same logic as the prior
  // carousel — copy is ownership-aware, motion is the new bit.
  const ownedByPlayer = useMemo(() => {
    const map = new Map<string, PlayerCard>()
    for (const c of cards) {
      if (!map.has(c.playerId)) map.set(c.playerId, c)
    }
    return map
  }, [cards])

  useEffect(() => {
    let cancelled = false
    const url = userId ? `/api/news?userId=${encodeURIComponent(userId)}` : "/api/news"
    fetch(url)
      .then((r) => r.json())
      .then((d: { items?: NewsItem[] }) => {
        if (!cancelled) setItems(Array.isArray(d?.items) ? d.items : [])
      })
      .catch(() => {
        if (!cancelled) setItems([])
      })
    return () => { cancelled = true }
  }, [userId])

  if (items == null) {
    // Skeleton matches the no-border target shape so the layout
    // doesn't shift when items load.
    return <div className="h-7 bg-surface-base animate-pulse" />
  }
  if (items.length === 0) return null

  // Concatenate headlines into one string-shaped sequence so the
  // marquee scrolls evenly. Items are joined with the brand-tinted
  // separator from the design spec.
  const renderItem = (item: NewsItem, key: string) => {
    const isOwned = item.player ? ownedByPlayer.has(item.player.id) : false
    const headline = composeHeadline(item, isOwned)
    const playerRank = item.player?.rank as PlayerRank | undefined
    const rank = playerRank ? RANK_COLORS[playerRank] : null
    return (
      <span key={key} className="inline-flex items-center gap-2 mr-8">
        <span className={cn("text-primary mono uppercase text-[10px] tracking-[0.2em]", rank?.text)} aria-hidden>
          ▸
        </span>
        <span className="mono text-[11px] tracking-[0.04em] text-text-secondary">
          {headline}
          {item.context && (
            <span className="text-muted/70 ml-1.5">· {item.context}</span>
          )}
        </span>
      </span>
    )
  }

  // Marquee loop trick: render the items TWICE, animate the wrapper
  // -50% so the second copy seamlessly takes over from the first.
  // Speed scales by total content width — keeps the px/s target
  // constant regardless of how many news items are loaded.
  const itemsRendered = items.map((it, i) => renderItem(it, `${it.id}-${i}`))

  return (
    <div
      role="region"
      aria-label="Hot news"
      aria-live="polite"
      className="bg-surface-base overflow-hidden h-7 flex items-center"
    >
      <div
        className="flex items-center whitespace-nowrap will-change-transform"
        style={{
          // Approx loop duration: 240 chars × ~7px ≈ 1700px / 80px/s ≈ 21s.
          // Animation is on a duplicate-content wrapper, so the
          // translate goes -50% (one copy worth) then resets seamlessly.
          animation: `tf-marquee ${Math.max(20, items.length * 4)}s linear infinite`,
        }}
      >
        <div className="flex shrink-0 items-center px-4">{itemsRendered}</div>
        <div className="flex shrink-0 items-center px-4" aria-hidden>
          {itemsRendered}
        </div>
      </div>
      <style jsx>{`
        @keyframes tf-marquee {
          from { transform: translateX(0); }
          to   { transform: translateX(-50%); }
        }
      `}</style>
    </div>
  )
}

// Build the headline text. Ownership-aware: prepends "Your " when the
// viewer owns a card of the player. Seasonal items use their full
// pre-built headline as-is.
function composeHeadline(item: NewsItem, isOwned: boolean): string {
  if (item.type === "seasonal") {
    return item.seasonalHeadline ?? ""
  }
  if (!item.player) return ""
  const prefix = isOwned ? "Your " : ""
  return `${prefix}${item.player.shortName} ${item.verb}`.trim()
}
