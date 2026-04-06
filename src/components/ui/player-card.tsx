"use client"

import { Player, PlayerCard as PlayerCardType } from "@/types"
import { cn } from "@/lib/utils"
import { getRarityColor, getRarityBorderColor, getPositionColor } from "@/lib/scoring"

// Flag emoji from country code
function getFlagEmoji(countryCode: string): string {
  const flags: Record<string, string> = {
    FR: "\u{1F1EB}\u{1F1F7}", GB: "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}", ES: "\u{1F1EA}\u{1F1F8}",
    DE: "\u{1F1E9}\u{1F1EA}", BR: "\u{1F1E7}\u{1F1F7}", AR: "\u{1F1E6}\u{1F1F7}", PT: "\u{1F1F5}\u{1F1F9}",
    NL: "\u{1F1F3}\u{1F1F1}", BE: "\u{1F1E7}\u{1F1EA}", HR: "\u{1F1ED}\u{1F1F7}", MA: "\u{1F1F2}\u{1F1E6}",
    NO: "\u{1F1F3}\u{1F1F4}", UY: "\u{1F1FA}\u{1F1FE}", IT: "\u{1F1EE}\u{1F1F9}", US: "\u{1F1FA}\u{1F1F8}",
    CA: "\u{1F1E8}\u{1F1E6}", NG: "\u{1F1F3}\u{1F1EC}", EG: "\u{1F1EA}\u{1F1EC}", CH: "\u{1F1E8}\u{1F1ED}",
    MX: "\u{1F1F2}\u{1F1FD}", SN: "\u{1F1F8}\u{1F1F3}", ML: "\u{1F1F2}\u{1F1F1}", DZ: "\u{1F1E9}\u{1F1FF}",
  }
  return flags[countryCode] || "\u{1F3F3}\u{FE0F}"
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
    sm: "w-28 h-40",
    md: "w-40 h-56",
    lg: "w-52 h-72",
  }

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
      {/* Card background gradient */}
      <div className={cn(
        "absolute inset-0 bg-gradient-to-br",
        getRarityColor(player.rank)
      )} />

      {/* Inner card content */}
      <div className="absolute inset-[2px] rounded-xl bg-gradient-to-b from-gray-900/95 to-gray-950/98 flex flex-col">
        {/* Top bar: rating + position */}
        <div className="flex items-center justify-between px-2 pt-2">
          <div className="flex flex-col items-center">
            <span className={cn(
              "font-black leading-none",
              size === "sm" ? "text-lg" : size === "md" ? "text-2xl" : "text-3xl",
              player.rank === "world-class" ? "text-yellow-400" : player.rank === "elite" ? "text-purple-400" : player.rank === "first-team" ? "text-blue-400" : "text-slate-400"
            )}>
              {player.rating}
            </span>
            <span className={cn(
              "text-[10px] font-bold px-1.5 py-0.5 rounded-sm mt-0.5 text-white",
              getPositionColor(player.position)
            )}>
              {player.position}
            </span>
            <span className={cn(
              "text-[8px] font-bold mt-0.5 uppercase tracking-wider",
              player.rank === "world-class" ? "text-yellow-400" : player.rank === "elite" ? "text-purple-400" : player.rank === "first-team" ? "text-blue-400" : "text-slate-400"
            )}>
              {player.rank === "world-class" ? "WC" : player.rank === "elite" ? "ELT" : player.rank === "first-team" ? "FT" : "SP"}
            </span>
          </div>

          <div className="text-right">
            <div className={cn(size === "sm" ? "text-lg" : "text-2xl")}>
              {getFlagEmoji(player.nationalityCode)}
            </div>
          </div>
        </div>

        {/* Player silhouette / avatar area */}
        <div className="flex-1 flex items-center justify-center relative">
          <div className={cn(
            "rounded-full flex items-center justify-center",
            size === "sm" ? "w-12 h-12" : size === "md" ? "w-16 h-16" : "w-20 h-20",
            "bg-gradient-to-b from-white/10 to-white/5 border border-white/10"
          )}>
            <svg
              viewBox="0 0 24 24"
              className={cn(
                "text-white/40",
                size === "sm" ? "w-8 h-8" : size === "md" ? "w-10 h-10" : "w-12 h-12"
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

        {/* Stats bar */}
        <div className={cn(
          "grid grid-cols-6 gap-px px-1 pb-2",
          size === "sm" ? "text-[7px]" : size === "md" ? "text-[8px]" : "text-[9px]"
        )}>
          {[
            { label: "PAC", val: player.stats.pace },
            { label: "SHO", val: player.stats.shooting },
            { label: "PAS", val: player.stats.passing },
            { label: "DRI", val: player.stats.dribbling },
            { label: "DEF", val: player.stats.defending },
            { label: "PHY", val: player.stats.physical },
          ].map((stat) => (
            <div key={stat.label} className="text-center">
              <div className="text-white/60 font-medium">{stat.label}</div>
              <div className="text-white font-bold">{stat.val}</div>
            </div>
          ))}
        </div>

        {/* Price tag */}
        {showPrice && price !== undefined && (
          <div className="absolute bottom-0 left-0 right-0 bg-primary/90 text-center py-1">
            <span className="text-white font-bold text-xs">${price.toFixed(2)}</span>
          </div>
        )}
      </div>

      {/* Hover overlay */}
      <div className="absolute inset-0 bg-white/0 group-hover:bg-white/5 transition-colors duration-200" />

      {/* Rank label */}
      {player.rank === "world-class" && (
        <div className="absolute top-1 left-1/2 -translate-x-1/2">
          <span className="text-[8px] font-black uppercase tracking-wider text-yellow-400/80">
            World Class
          </span>
        </div>
      )}
    </div>
  )
}
