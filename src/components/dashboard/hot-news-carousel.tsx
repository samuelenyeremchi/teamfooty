"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { motion, AnimatePresence } from "framer-motion"
import { ChevronRight } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import { RANK_COLORS, type PlayerRank, type PlayerCard } from "@/types"

// Edge-to-edge ticker on the dashboard. Slides cycle every 6s and
// pause on hover / focus. The strip is content-first: no eyebrow
// chip, no "Buy on market" button text — the headline takes the
// width and a single arrow flush at the right end signals the action.
//
// Copy is ownership-aware. If the viewer owns the player's card we
// prepend "Your " ("Your Morata won MOTM vs PT · MD3"); the action
// taps into the composite modal for that owned card. If they don't
// own it, the action routes to /marketplace?q=PlayerName so the
// read → buy loop is one tap.
//
// Why a carousel here (not for todos): news is passive consumption,
// rotation matches a news ticker's mental model. Action items live
// in TodoBar above as a non-rotating chip strip — auto-rotating
// "claim your free pack" would be a UX bug.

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

interface HotNewsCarouselProps {
  /** Called when the active slide is for a player the viewer owns —
   *  surfaces the user's card so the parent dashboard can open the
   *  composite modal. Unowned slides ignore this and navigate to the
   *  marketplace search instead. */
  onPlayerClick?: (card: PlayerCard) => void
}

export function HotNewsCarousel({ onPlayerClick }: HotNewsCarouselProps) {
  const router = useRouter()
  const { userId, cards } = useAppStore()
  const [items, setItems] = useState<NewsItem[] | null>(null)
  const [idx, setIdx] = useState(0)
  const [paused, setPaused] = useState(false)
  // Direction tracks user-initiated navigation (pip taps). Auto-rotation
  // always advances forward (direction = +1).
  const [direction, setDirection] = useState<1 | -1>(1)

  // Owned-player lookup: player_id → first owned card. Recomputed only
  // when the user's collection changes.
  const ownedByPlayer = useMemo(() => {
    const map = new Map<string, PlayerCard>()
    for (const c of cards) {
      if (!map.has(c.playerId)) map.set(c.playerId, c)
    }
    return map
  }, [cards])

  // Fetch on mount + when userId resolves (personalized headlines).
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

  // Rotation: advance every ROTATION_MS while there are 2+ slides
  // and the carousel isn't paused.
  useEffect(() => {
    if (!items || items.length <= 1 || paused) return
    const t = setInterval(() => {
      setDirection(1)
      setIdx((i) => (i + 1) % items.length)
    }, ROTATION_MS)
    return () => clearInterval(t)
  }, [items, paused])

  if (items == null) {
    // Loading skeleton — same height as a populated slide so the
    // dashboard doesn't reflow when news lands.
    return (
      <div className="h-12 bg-card border-y border-card-border animate-pulse" />
    )
  }
  if (items.length === 0) return null

  const safeIdx = items.length > 0 ? idx % items.length : 0
  const current = items[safeIdx]
  const playerRank = current.player?.rank as PlayerRank | undefined
  const rank = playerRank ? RANK_COLORS[playerRank] : null
  const accentClass = rank?.text ?? "text-primary"

  // Resolve ownership + headline + action for the active slide.
  const ownedCard = current.player ? ownedByPlayer.get(current.player.id) ?? null : null
  const isOwned = ownedCard != null
  const headline = composeHeadline(current, isOwned)
  const handleClick = () => {
    if (isOwned && ownedCard && onPlayerClick) {
      onPlayerClick(ownedCard)
      return
    }
    if (current.player) {
      router.push(`/marketplace?q=${encodeURIComponent(current.player.shortName)}`)
      return
    }
    if (current.seasonalHref) {
      router.push(current.seasonalHref)
    }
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
          The whole strip is the tap target — using a `div role="button"`
          rather than a real `<button>` because button content is
          restricted to phrasing content. With a real <button> wrapper
          the headline <p>/<div> would be parsed as a sibling on most
          browsers, leaving only the inline ChevronRight inside the
          button as the clickable area. role + tabIndex + key handler
          gives us the same a11y semantics without the content
          restriction. */}
      <div
        role="button"
        tabIndex={0}
        onClick={handleClick}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            handleClick()
          }
        }}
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
// viewer owns the player's card. Seasonal items use their full
// pre-built headline as-is.
function composeHeadline(item: NewsItem, isOwned: boolean): string {
  if (item.type === "seasonal") {
    return item.seasonalHeadline ?? ""
  }
  if (!item.player) return ""
  const prefix = isOwned ? "Your " : ""
  return `${prefix}${item.player.shortName} ${item.verb}`.trim()
}
