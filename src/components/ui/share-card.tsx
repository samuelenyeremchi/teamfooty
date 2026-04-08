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
}

export function ShareCard({ type, cards, displayName, rank, totalPoints }: ShareCardProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)

  const handleShare = async () => {
    // Try native share API first (mobile)
    if (navigator.share) {
      try {
        await navigator.share({
          title: "TeamFooty: World Cup 2026",
          text: getShareText(),
          url: window.location.origin,
        })
        return
      } catch {
        // Fall through to copy
      }
    }

    // Fallback: copy link
    await navigator.clipboard.writeText(`${getShareText()} ${window.location.origin}`)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const getShareText = () => {
    switch (type) {
      case "pack": {
        const elites = cards?.filter((c) => c.player.rank === "world-class").length || 0
        return elites > 0
          ? `I pulled ${elites} World Class card${elites > 1 ? "s" : ""} in my TeamFooty pack! #TeamFooty #WorldCup2026`
          : "Just opened my TeamFooty pack! Building my World Cup squad. #TeamFooty #WorldCup2026"
      }
      case "team":
        return `My TeamFooty squad is ready for the World Cup! #TeamFooty #WorldCup2026`
      case "rank":
        return `I'm ranked #${rank} on TeamFooty with ${totalPoints} points! #TeamFooty #WorldCup2026`
      default:
        return "Join me on TeamFooty — free fantasy football for the World Cup! #TeamFooty"
    }
  }

  return (
    <div>
      {/* Share card visual */}
      <div
        ref={cardRef}
        className="bg-gradient-to-br from-card via-background to-card border border-card-border rounded-2xl p-6 relative overflow-hidden"
      >
        {/* Background pattern */}
        <div className="absolute inset-0 pitch-pattern opacity-10" />
        <div className="absolute top-0 right-0 w-32 h-32 bg-primary/5 rounded-full blur-[60px]" />

        <div className="relative z-10">
          {/* Header */}
          <div className="flex items-center justify-between mb-4">
            <span className="text-lg font-black text-white">
              Team<span className="text-primary">Footy</span>
            </span>
            <span className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-semibold">
              World Cup 2026
            </span>
          </div>

          {/* Content by type */}
          {type === "pack" && cards && (
            <div>
              <p className="text-muted text-sm mb-3">{displayName}&apos;s Pack</p>
              <div className="flex flex-wrap gap-2 justify-center">
                {cards
                  .sort((a, b) => {
                    const order = { "world-class": 0, "elite": 1, "first-team": 2, "squad-player": 3 }
                    return order[a.player.rank] - order[b.player.rank]
                  })
                  .slice(0, 5)
                  .map((card) => (
                    <PlayerCardComponent
                      key={card.id}
                      player={card.player}
                      card={card}
                      size="sm"
                    />
                  ))}
              </div>
              {cards.length > 5 && (
                <p className="text-muted text-xs text-center mt-2">+{cards.length - 5} more cards</p>
              )}
            </div>
          )}

          {type === "rank" && (
            <div className="text-center py-4">
              <p className="text-muted text-sm">{displayName}</p>
              <p className="text-5xl font-black text-white my-2">#{rank}</p>
              <p className="text-primary font-bold">{totalPoints} pts</p>
            </div>
          )}

          {type === "team" && cards && (
            <div>
              <p className="text-muted text-sm mb-3">{displayName}&apos;s Squad</p>
              <div className="flex flex-wrap gap-2 justify-center">
                {cards.slice(0, 8).map((card) => (
                  <PlayerCardComponent
                    key={card.id}
                    player={card.player}
                    card={card}
                    size="sm"
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Share button */}
      <div className="mt-4 flex justify-center">
        <Button onClick={handleShare} variant="outline" size="sm">
          {copied ? "Link Copied!" : "Share"}
        </Button>
      </div>
    </div>
  )
}
