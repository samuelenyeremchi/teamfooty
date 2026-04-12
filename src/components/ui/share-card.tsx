"use client"

import { useRef, useState } from "react"
import { PlayerCard } from "@/types"
import { PlayerCardComponent } from "./player-card"
import { Button } from "./button"
import { cn } from "@/lib/utils"

interface ShareCardProps {
  type: "pack" | "team" | "rank"
  cards?: PlayerCard[]
  displayName?: string
  rank?: number
  totalPoints?: number
  totalUsers?: number
}

const POSITION_ORDER = { GK: 0, DEF: 1, MID: 2, FWD: 3 }
const RANK_ORDER = { "world-class": 0, "elite": 1, "first-team": 2, "squad-player": 3 }

export function ShareCard({ type, cards, displayName, rank, totalPoints, totalUsers }: ShareCardProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)
  const [shareStatus, setShareStatus] = useState<string | null>(null)

  const getShareText = () => {
    const url = typeof window !== "undefined" ? window.location.origin : "https://teamfooty.app"
    switch (type) {
      case "pack": {
        const worldClass = cards?.filter((c) => c.player.rank === "world-class") || []
        const elite = cards?.filter((c) => c.player.rank === "elite") || []
        if (worldClass.length > 0) {
          const names = worldClass.map((c) => c.player.shortName).join(", ")
          return `I pulled ${names} in my TeamFooty pack! Building my #WorldCup2026 fantasy squad 🔥 ${url}`
        } else if (elite.length > 0) {
          return `${elite.length} Elite card${elite.length > 1 ? "s" : ""} in my TeamFooty pack! #WorldCup2026 fantasy squad coming together ⚽ ${url}`
        }
        return `Just claimed my free TeamFooty pack! ${cards?.length || 11} player cards for the #WorldCup2026 ⚽ ${url}`
      }
      case "team":
        return `My TeamFooty squad is set for the World Cup! Think I can win the prize pool? 🏆 #WorldCup2026 ${url}`
      case "rank": {
        const pct = rank && totalUsers ? Math.round((rank / totalUsers) * 100) : null
        if (pct !== null && pct <= 10) {
          return `Top ${pct}% on TeamFooty with ${totalPoints} points! 🏆 #WorldCup2026 ${url}`
        }
        return rank
          ? `Ranked #${rank} on TeamFooty with ${totalPoints} pts! #WorldCup2026 ⚽ ${url}`
          : `Playing TeamFooty fantasy football for the World Cup! #WorldCup2026 ${url}`
      }
      default:
        return `Join me on TeamFooty — free fantasy football for the World Cup 2026! ⚽ ${url}`
    }
  }

  const handleNativeShare = async () => {
    const text = getShareText()
    if (navigator.share) {
      try {
        await navigator.share({ title: "TeamFooty: World Cup 2026", text })
        return true
      } catch {
        // User cancelled or not supported — fall through
      }
    }
    return false
  }

  const handleCopyLink = async () => {
    const text = getShareText()
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setShareStatus("Copied!")
      setTimeout(() => { setCopied(false); setShareStatus(null) }, 2500)
    } catch {
      setShareStatus("Copy failed")
      setTimeout(() => setShareStatus(null), 2000)
    }
  }

  const handleTwitterShare = () => {
    const text = encodeURIComponent(getShareText())
    window.open(`https://twitter.com/intent/tweet?text=${text}`, "_blank", "noopener,noreferrer")
  }

  const handleShare = async () => {
    const shared = await handleNativeShare()
    if (!shared) handleCopyLink()
  }

  // Sort cards for display
  const sortedByRarity = [...(cards || [])].sort((a, b) => RANK_ORDER[a.player.rank] - RANK_ORDER[b.player.rank])
  const sortedByPosition = [...(cards || [])].sort((a, b) => {
    const posDiff = (POSITION_ORDER[a.player.position as keyof typeof POSITION_ORDER] ?? 4) -
                    (POSITION_ORDER[b.player.position as keyof typeof POSITION_ORDER] ?? 4)
    return posDiff !== 0 ? posDiff : RANK_ORDER[a.player.rank] - RANK_ORDER[b.player.rank]
  })

  // Pack: show world-class + elite prominently, then rest
  const worldClassCards = sortedByRarity.filter((c) => c.player.rank === "world-class")
  const eliteCards = sortedByRarity.filter((c) => c.player.rank === "elite")
  const highlightCards = [...worldClassCards, ...eliteCards].slice(0, 3)
  const remainingCount = (cards?.length || 0) - highlightCards.length

  // Percentile
  const percentile = rank && totalUsers ? Math.round((rank / totalUsers) * 100) : null

  return (
    <div>
      {/* Share card visual */}
      <div
        ref={cardRef}
        className="bg-gradient-to-br from-card via-background to-card border border-card-border rounded-2xl p-5 relative overflow-hidden"
      >
        {/* Background decoration */}
        <div className="absolute inset-0 pitch-pattern opacity-5" />
        <div className="absolute top-0 right-0 w-48 h-48 bg-primary/5 rounded-full blur-[80px]" />
        <div className="absolute bottom-0 left-0 w-32 h-32 bg-accent/5 rounded-full blur-[60px]" />

        <div className="relative z-10">
          {/* Header */}
          <div className="flex items-center justify-between mb-4">
            <span className="text-lg font-black text-white tracking-tight">
              Team<span className="text-primary">Footy</span>
            </span>
            <span className="text-[10px] bg-primary/15 text-primary px-2.5 py-1 rounded-full font-bold uppercase tracking-wide">
              WC 2026
            </span>
          </div>

          {/* Pack reveal */}
          {type === "pack" && cards && (
            <div>
              <p className="text-muted text-sm mb-1 font-medium">
                {displayName ? `${displayName}'s Pack` : "Pack Opened"}
              </p>
              {highlightCards.length > 0 ? (
                <>
                  <div className="flex gap-2 justify-center my-3">
                    {highlightCards.map((card) => (
                      <PlayerCardComponent key={card.id} player={card.player} card={card} size="sm" />
                    ))}
                  </div>
                  {remainingCount > 0 && (
                    <p className="text-muted text-xs text-center">+ {remainingCount} more cards</p>
                  )}
                </>
              ) : (
                <div className="flex flex-wrap gap-2 justify-center my-3">
                  {sortedByRarity.slice(0, 6).map((card) => (
                    <PlayerCardComponent key={card.id} player={card.player} card={card} size="sm" />
                  ))}
                  {cards.length > 6 && (
                    <div className="flex items-center justify-center w-16 h-[86px] rounded-xl bg-white/5 border border-card-border">
                      <span className="text-muted text-xs font-bold">+{cards.length - 6}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Rarity badges */}
              <div className="flex gap-1.5 justify-center mt-3 flex-wrap">
                {worldClassCards.length > 0 && (
                  <span className="text-[10px] bg-yellow-500/20 text-yellow-400 px-2 py-0.5 rounded-full font-bold">
                    {worldClassCards.length}x World Class
                  </span>
                )}
                {eliteCards.length > 0 && (
                  <span className="text-[10px] bg-purple-500/20 text-purple-400 px-2 py-0.5 rounded-full font-bold">
                    {eliteCards.length}x Elite
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Team display */}
          {type === "team" && cards && (
            <div>
              <p className="text-muted text-sm mb-3 font-medium">
                {displayName ? `${displayName}'s Squad` : "My Squad"}
              </p>
              <div className="flex flex-wrap gap-1.5 justify-center">
                {sortedByPosition.slice(0, 8).map((card) => (
                  <PlayerCardComponent key={card.id} player={card.player} card={card} size="sm" />
                ))}
              </div>
            </div>
          )}

          {/* Rank display */}
          {type === "rank" && (
            <div className="text-center py-2">
              {displayName && <p className="text-muted text-sm font-medium mb-2">{displayName}</p>}
              <p className="text-5xl font-black text-white leading-none">#{rank}</p>
              {percentile !== null && (
                <p className="text-primary text-sm font-bold mt-1">Top {percentile}%</p>
              )}
              {totalPoints !== undefined && (
                <p className="text-muted text-sm mt-1">{totalPoints} pts</p>
              )}
              {/* Top cards preview */}
              {cards && cards.length > 0 && (
                <div className="flex gap-2 justify-center mt-4">
                  {sortedByRarity.slice(0, 3).map((card) => (
                    <PlayerCardComponent key={card.id} player={card.player} card={card} size="sm" />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Share buttons */}
      <div className="mt-3 flex gap-2 justify-center">
        <Button onClick={handleShare} variant="outline" size="sm" className="flex-1 max-w-[140px]">
          {shareStatus || (copied ? "Copied!" : "Share")}
        </Button>
        <Button
          onClick={handleTwitterShare}
          variant="outline"
          size="sm"
          className="flex-1 max-w-[140px] border-sky-500/40 text-sky-400 hover:bg-sky-500/10"
        >
          Post on X
        </Button>
      </div>
    </div>
  )
}
