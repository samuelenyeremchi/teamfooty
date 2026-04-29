"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ChevronRight, ArrowRight } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import { RANK_COLORS, type PlayerRank } from "@/types"

// Auto-rotating editorial feed for the dashboard. Slides cycle every
// 6 seconds; pauses on hover / focus so a reader who starts engaging
// with a slide doesn't lose it. Pre-tournament the API serves
// seasonal copy so the bar is never silent.
//
// Why a carousel here (not for todos): news is passive consumption,
// rotation matches the user's mental model of a news ticker. Action
// items live in the TodoBar above as a non-rotating chip strip —
// rotating "claim your free pack" would be a UX bug.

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
  headline: string
  context: string
  player: NewsPlayer | null
  action: { label: string; href: string }
  weight: number
}

const ROTATION_MS = 6000

export function HotNewsCarousel() {
  const { userId } = useAppStore()
  const [items, setItems] = useState<NewsItem[] | null>(null)
  const [idx, setIdx] = useState(0)
  const [paused, setPaused] = useState(false)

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
      setIdx((i) => (i + 1) % items.length)
    }, ROTATION_MS)
    return () => clearInterval(t)
  }, [items, paused])

  if (items == null) {
    // Loading skeleton — same height as a populated slide so the
    // dashboard doesn't reflow when news lands.
    return (
      <div className="rounded-[14px] mb-5 h-[68px] bg-card border border-card-border animate-pulse" />
    )
  }
  if (items.length === 0) return null

  const safeIdx = items.length > 0 ? idx % items.length : 0
  const current = items[safeIdx]
  const playerRank = current.player?.rank as PlayerRank | undefined
  const rank = playerRank ? RANK_COLORS[playerRank] : null
  const accentClass = rank?.text ?? "text-primary"

  return (
    <div
      role="region"
      aria-label="Hot news"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="mb-5"
    >
      <Link
        href={current.action.href}
        className="flex items-center gap-3 w-full px-3.5 py-3 rounded-[14px] bg-card border border-card-border hover:border-primary/40 transition-colors"
      >
        {/* Eyebrow chip — type + player nation flag if applicable */}
        <div className="flex flex-col items-start gap-1 shrink-0 min-w-[64px]">
          <span className={cn("mono text-[9px] tracking-[0.18em] uppercase font-bold", accentClass)}>
            {labelForType(current.type)}
          </span>
          {current.player && (
            <span className="mono text-[10px] text-muted/80 tracking-wider uppercase truncate max-w-[64px]">
              {current.player.nationality}
            </span>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-foreground text-sm font-semibold truncate">
            {current.headline}
          </p>
          <p className="text-muted text-[11px] truncate mt-0.5">
            {current.context}
          </p>
        </div>
        <span className={cn("flex items-center gap-1 shrink-0 text-xs font-semibold", accentClass)}>
          {current.action.label}
          <ArrowRight className="w-3 h-3" strokeWidth={2.4} />
        </span>
      </Link>

      {/* Pip indicators — only when there are multiple slides. Click
          jumps directly to a slide, keyboard users can tab + Enter. */}
      {items.length > 1 && (
        <div className="flex justify-center gap-1.5 mt-2" role="tablist">
          {items.map((it, i) => (
            <button
              key={it.id}
              type="button"
              role="tab"
              aria-selected={i === safeIdx}
              aria-label={`Slide ${i + 1} of ${items.length}`}
              onClick={() => setIdx(i)}
              className={cn(
                "h-1 rounded-full transition-all",
                i === safeIdx ? "w-6 bg-primary" : "w-1 bg-muted/40 hover:bg-muted/60",
              )}
            />
          ))}
        </div>
      )}

      {/* Sentinel — the chevron isn't necessary on the slide itself
          (the whole row is clickable), but a discoverable affordance
          for keyboard users matters. */}
      <ChevronRight className="hidden" aria-hidden />
    </div>
  )
}

function labelForType(type: NewsItem["type"]): string {
  switch (type) {
    case "hat-trick": return "Hat-trick"
    case "motm": return "MOTM"
    case "personal-best": return "Your card"
    case "seasonal": return "TeamFooty"
  }
}
