"use client"

import { Player, PlayerCard as PlayerCardType, PlayerRank, getStatDisplay } from "@/types"
import { cn } from "@/lib/utils"
import { getRarityColor, getRarityBorderColor, getPositionColor } from "@/lib/scoring"
import { getNationGradient } from "@/lib/nation-colors"

// Resolve a rank to its theme-aware CSS variable. Returning a style string
// (rather than a Tailwind class) lets the value auto-swap between light
// and dark palettes at runtime without a bundle rebuild.
function rankColor(rank: PlayerRank): string {
  switch (rank) {
    case "world-class": return "var(--rank-worldclass)"
    case "elite":       return "var(--rank-elite)"
    case "first-team":  return "var(--rank-firstteam)"
    case "squad-player":return "var(--rank-squad)"
    default:            return "var(--text-muted)"
  }
}

// Flag emoji from any ISO 3166-1 alpha-2 country code. We used to ship a
// hardcoded 24-entry map which left 24+ WC teams showing the generic
// white flag; this version composes the flag from regional-indicator
// code points so every valid 2-letter code renders correctly.
//
// Special case: GB stays as the England (St George) tag sequence because
// the seed data uses "GB" for England's team, not the UK. ISO-correct
// purists would use GB-ENG, but the 2-letter convention is locked in.
const ENGLAND_TAG = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}"

function getFlagEmoji(countryCode: string): string {
  if (!countryCode) return "\u{1F3F3}\u{FE0F}"
  const code = countryCode.toUpperCase()
  if (code === "GB") return ENGLAND_TAG
  if (!/^[A-Z]{2}$/.test(code)) return "\u{1F3F3}\u{FE0F}"
  // Regional Indicator Symbol: 0x1F1E6 + letter offset from A.
  const base = 0x1F1E6
  const a = "A".charCodeAt(0)
  return String.fromCodePoint(base + code.charCodeAt(0) - a, base + code.charCodeAt(1) - a)
}

interface PlayerCardProps {
  player: Player
  card?: PlayerCardType
  size?: "sm" | "md" | "lg"
  onClick?: () => void
  selected?: boolean
  isCaptain?: boolean
  showPrice?: boolean
  price?: number
  className?: string
  animationDelay?: number
}

export function PlayerCardComponent({
  player,
  card,
  size = "md",
  onClick,
  selected = false,
  isCaptain = false,
  showPrice = false,
  price,
  className,
  animationDelay = 0,
}: PlayerCardProps) {
  const sizeClasses = {
    sm: "w-24 h-36 sm:w-28 sm:h-40",
    md: "w-36 h-52 sm:w-40 sm:h-56",
    lg: "w-48 h-68 sm:w-52 sm:h-72",
  }

  const nation = getNationGradient(player.nationalityCode)

  return (
    <div
      onClick={onClick}
      style={{ animationDelay: `${animationDelay}ms` }}
      className={cn(
        "relative rounded-xl overflow-hidden cursor-pointer transition-all duration-300 hover:scale-105 group",
        sizeClasses[size],
        selected && "ring-2 ring-primary scale-105",
        player.rank === "world-class" && "elite-glow",
        onClick && "cursor-pointer",
        className
      )}
    >
      {/* Card background gradient (rank-based outer frame) */}
      <div className={cn(
        "absolute inset-0 bg-gradient-to-br",
        getRarityColor(player.rank)
      )} />

      {/* Inner card content — nation-tinted backdrop sits behind a dark
          overlay so the flag theme reads but the rating/stats stay legible. */}
      <div
        className="absolute inset-[2px] rounded-xl flex flex-col"
        style={{
          background: `linear-gradient(180deg, ${nation.from} 0%, ${nation.to} 100%)`,
        }}
      >
        {/* Dark scrim: keeps text legible over any flag palette. Tuned to
            let a tint through without washing out the outer rank color. */}
        <div className="absolute inset-0 rounded-xl bg-gradient-to-b from-gray-950/90 via-gray-950/75 to-gray-950/92 pointer-events-none" />

        <div className="relative flex flex-col flex-1">
        {/* Flag — absolutely positioned in the top-right so it aligns with
            the rating number rather than floating vertically-centered
            against the rank badge. Also keeps a consistent offset across
            all three sizes. */}
        <div
          className={cn(
            "absolute top-2 right-2 leading-none",
            size === "sm" ? "text-base" : size === "md" ? "text-xl" : "text-2xl",
          )}
          aria-hidden
        >
          {getFlagEmoji(player.nationalityCode)}
        </div>

        {/* Top bar: rating + position badge (flag lives in the absolute
            layer above so it doesn't push the rating column off-center). */}
        <div className="flex items-start px-2 pt-2">
          <div className="flex flex-col items-center">
            <span
              className={cn(
                "font-display font-black leading-none tabular",
                size === "sm" ? "text-lg" : size === "md" ? "text-2xl" : "text-3xl",
              )}
              style={{ color: rankColor(player.rank) }}
            >
              {player.rating}
            </span>
            <span className={cn(
              "text-[10px] font-bold px-1.5 py-0.5 rounded-sm mt-0.5 text-white",
              getPositionColor(player.position)
            )}>
              {player.position}
            </span>
          </div>
        </div>

        {/* Player silhouette / avatar area.
            Shrunk at sm so the stats-less card layout still feels centered
            without the silhouette eating vertical real estate. If/when we
            get real portraits, swap the SVG. */}
        <div className="flex-1 flex items-center justify-center relative">
          <div
            className={cn(
              "relative rounded-full flex items-center justify-center",
              size === "sm" ? "w-9 h-9" : size === "md" ? "w-16 h-16" : "w-20 h-20",
            )}
            style={{
              background: `radial-gradient(circle, ${nation.to}33 0%, ${nation.from}22 60%, transparent 100%)`,
              border: `1px solid ${nation.from}55`,
            }}
          >
            <svg
              viewBox="0 0 24 24"
              className={cn(
                "text-white/55",
                size === "sm" ? "w-6 h-6" : size === "md" ? "w-10 h-10" : "w-12 h-12"
              )}
              fill="currentColor"
            >
              <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
            </svg>
          </div>
          {/* Captain badge */}
          {isCaptain && (
            <div className="absolute top-0 right-2 bg-yellow-500 text-black text-[10px] font-black px-1.5 py-0.5 rounded-full">
              C
            </div>
          )}
        </div>

        {/* Player name */}
        <div className="px-2 pb-1 text-center">
          <div className={cn(
            "font-bold text-white truncate",
            size === "sm" ? "text-[10px]" : size === "md" ? "text-xs" : "text-sm"
          )}>
            {player.shortName}
          </div>
          <div className={cn(
            "text-muted truncate",
            size === "sm" ? "text-[8px]" : size === "md" ? "text-[10px]" : "text-xs"
          )}>
            {player.nationality}
          </div>
        </div>

        {/* Stats bar — hidden at sm. The 6-column grid is unreadable at
            text-[7px] and clipped the number row; full stats live in the
            composite modal one tap away. Medium/large sizes keep them. */}
        {size !== "sm" && (
          <div className={cn(
            "grid grid-cols-6 gap-px px-1 pb-2",
            size === "md" ? "text-[8px]" : "text-[9px]"
          )}>
            {getStatDisplay(player).map((stat) => (
              <div key={stat.label} className="text-center" title={stat.fullName}>
                <div className="text-white/60 font-medium">{stat.label}</div>
                <div className="text-white font-bold">{stat.value}</div>
              </div>
            ))}
          </div>
        )}

        {/* Price tag */}
        {showPrice && price !== undefined && (
          <div className="absolute bottom-0 left-0 right-0 bg-primary/90 text-center py-1">
            <span className="text-white font-bold text-xs">${price.toFixed(2)}</span>
          </div>
        )}
        </div>
      </div>

      {/* Hover overlay */}
      <div className="absolute inset-0 bg-white/0 group-hover:bg-white/5 transition-colors duration-200" />

    </div>
  )
}
