"use client"

import { useEffect, useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { ChevronRight } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { useMemo } from "react"
import { cn } from "@/lib/utils"
import { RANK_COLORS, type PlayerRank, type PlayerCard } from "@/types"

// Edge-to-edge ticker on the dashboard. Slides cycle every 6s and
// pause on hover / focus. The strip is consumption-only — tapping
// anywhere on it advances to the next slide. News is a passive feed,
// not a navigation surface; routing the click out (to marketplace,
// composite modal, etc.) was getting in the way of "I just want to
// scroll through the news."
//
// Copy is still ownership-aware: the headline gets a "Your "
// prepended when the viewer owns a card of the player ("Your Morata
// won MOTM..."). The text changes; the click action doesn't.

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

const ROTATION_MS = 6000

export function HotNewsCarousel() {
  const { userId, cards } = useAppStore()
  const [items, setItems] = useState<NewsItem[] | null>(null)
  const [idx, setIdx] = useState(0)
  const [paused, setPaused] = useState(false)
  // Direction tracks user-initiated navigation (pip taps + manual
  // advance). Auto-rotation always advances forward.
  const [direction, setDirection] = useState<1 | -1>(1)

  // Owned-player lookup so headlines can prepend "Your " when the
  // viewer owns a card of the player driving the story.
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

  useEffect(() => {
    if (!items || items.length <= 1 || paused) return
    const t = setInterval(() => {
      setDirection(1)
      setIdx((i) => (i + 1) % items.length)
    }, ROTATION_MS)
    return () => clearInterval(t)
  }, [items, paused])

  if (items == null) {
    return <div className="h-12 bg-card border-y border-card-border animate-pulse" />
  }
  if (items.length === 0) return null

  const safeIdx = items.length > 0 ? idx % items.length : 0
  const current = items[safeIdx]
  const playerRank = current.player?.rank as PlayerRank | undefined
  const rank = playerRank ? RANK_COLORS[playerRank] : null
  const accentClass = rank?.text ?? "text-primary"

  const ownedCard = current.player ? ownedByPlayer.get(current.player.id) ?? null : null
  const isOwned = ownedCard != null
  const headline = composeHeadline(current, isOwned)

  const advance = () => {
    if (items.length <= 1) return
    setDirection(1)
    setIdx((i) => (i + 1) % items.length)
  }

  const goto = (i: number) => {
    setDirection(i > safeIdx ? 1 : -1)
    setIdx(i)
  }

  return (
    <div
      role="region"
      aria-label="Hot news"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {/* Strip body: edge-to-edge, single content line + arrow flush.
          Tap anywhere advances to the next slide. The strip is
          consumption-only — no routing out. */}
      <div
        role="button"
        tabIndex={0}
        onClick={advance}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            advance()
          }
        }}
        aria-label={items.length > 1 ? "Show next news item" : undefined}
        className="block w-full bg-card border-y border-card-border overflow-hidden cursor-pointer hover:bg-card/80 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
      >
        <div className="relative h-12 overflow-hidden">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={current.id}
              custom={direction}
              initial={{ x: direction * 24, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -direction * 24, opacity: 0 }}
              transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
              className="absolute inset-0 flex items-center gap-3 px-4 md:px-10"
            >
              <span className="flex-1 text-foreground text-sm font-semibold truncate">
                {headline}
                {current.context && (
                  <span className="text-muted/80 font-normal ml-1.5">· {current.context}</span>
                )}
              </span>
              <ChevronRight
                className={cn("w-4 h-4 shrink-0", accentClass)}
                strokeWidth={2.4}
                aria-hidden
              />
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* Pip indicators — sit transparently under the strip, no
          background or border so they read as belonging to the page
          rather than being a second stacked strip. */}
      {items.length > 1 && (
        <div className="flex justify-center gap-1.5 mt-2 mb-1" role="tablist">
          {items.map((it, i) => (
            <button
              key={it.id}
              type="button"
              role="tab"
              aria-selected={i === safeIdx}
              aria-label={`Slide ${i + 1} of ${items.length}`}
              onClick={() => goto(i)}
              className={cn(
                "h-1 rounded-full transition-all",
                i === safeIdx ? "w-6 bg-primary" : "w-1 bg-muted/40 hover:bg-muted/60",
              )}
            />
          ))}
        </div>
      )}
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
