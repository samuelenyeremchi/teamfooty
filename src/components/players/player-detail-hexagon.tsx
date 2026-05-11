"use client"

// Attribute hexagon — 6-stat radar at 60° increments around a centre
// point. Player values render as a filled polygon over a hexagonal
// grid; corner labels show the stat code + value chip (FIFA-style).
//
// Outfield labels: PAC SHO PAS DRI DEF PHY
// GK labels:       DIV HAN KIC REF SPE POS
// Both share the underlying stat field order.

import type { Player, PlayerRank } from "@/types"
import { RANK_COLORS } from "@/types"
import { rankColor as rankCssVar } from "@/components/ui/player-card"
import { cn } from "@/lib/utils"

export function AttributeHexagon({ player, rank }: { player: Player; rank: PlayerRank }) {
  const rankColor = RANK_COLORS[rank]
  const isGK = player.position === "GK"

  const stats = isGK
    ? [
        { code: "DIV", value: player.stats.pace },
        { code: "HAN", value: player.stats.shooting },
        { code: "KIC", value: player.stats.passing },
        { code: "REF", value: player.stats.dribbling },
        { code: "SPE", value: player.stats.defending },
        { code: "POS", value: player.stats.physical },
      ]
    : [
        { code: "PAC", value: player.stats.pace },
        { code: "SHO", value: player.stats.shooting },
        { code: "PAS", value: player.stats.passing },
        { code: "DRI", value: player.stats.dribbling },
        { code: "DEF", value: player.stats.defending },
        { code: "PHY", value: player.stats.physical },
      ]

  // Hexagon geometry — points at 60° increments starting from the
  // top (index 0 = up). Layout in a 220×220 viewBox with centre at
  // (110, 110) and radius 70 for the outer ring.
  const cx = 110
  const cy = 110
  const r = 70

  const vertex = (i: number, scale: number) => {
    const angle = (Math.PI / 3) * i - Math.PI / 2  // start at top, rotate clockwise
    return {
      x: cx + r * scale * Math.cos(angle),
      y: cy + r * scale * Math.sin(angle),
    }
  }
  // Label positions sit slightly outside the outer ring.
  const labelPos = (i: number) => vertex(i, 1.28)

  // Player polygon — each stat scaled 0..99 → 0..1.
  const playerPath = stats
    .map((s, i) => {
      const v = Math.max(0, Math.min(99, s.value)) / 99
      const p = vertex(i, v)
      return `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`
    })
    .join(" ") + " Z"

  // Background grid — concentric hexagons at 25/50/75/100%.
  const grid = [0.25, 0.5, 0.75, 1].map((scale) =>
    Array.from({ length: 6 }, (_, i) => {
      const p = vertex(i, scale)
      return `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`
    }).join(" ") + " Z"
  )

  return (
    <div className="relative max-w-[280px] mx-auto">
      <svg viewBox="0 0 220 220" className="w-full h-auto">
        {/* Concentric grid */}
        {grid.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="color-mix(in srgb, var(--foreground) 12%, transparent)"
            strokeWidth="0.7"
          />
        ))}
        {/* Spokes */}
        {Array.from({ length: 6 }, (_, i) => {
          const p = vertex(i, 1)
          return (
            <line
              key={i}
              x1={cx} y1={cy}
              x2={p.x} y2={p.y}
              stroke="color-mix(in srgb, var(--foreground) 9%, transparent)"
              strokeWidth="0.5"
            />
          )
        })}
        {/* Player polygon */}
        <path
          d={playerPath}
          fill={`color-mix(in srgb, ${rankCssVar(rank)} 22%, transparent)`}
          stroke={rankCssVar(rank)}
          strokeWidth="1.6"
        />
      </svg>
      {/* Labels — absolutely positioned over the SVG so they read
          as crisp text instead of SVG <text> (which loses kerning at
          this scale). */}
      <div className="absolute inset-0 pointer-events-none">
        {stats.map((s, i) => {
          const p = labelPos(i)
          return (
            <div
              key={s.code}
              className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5"
              style={{
                left: `${(p.x / 220) * 100}%`,
                top:  `${(p.y / 220) * 100}%`,
              }}
            >
              <span className="mono uppercase text-[10px] text-muted tracking-[0.04em]">
                {s.code}
              </span>
              <span
                className={cn("mono tab text-[10px] font-bold px-1.5 py-0.5 rounded", rankColor.text)}
                style={{
                  background: `color-mix(in srgb, ${rankCssVar(rank)} 18%, transparent)`,
                }}
              >
                {s.value}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
