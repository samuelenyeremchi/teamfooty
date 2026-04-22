"use client"

import { Player, PlayerCard as PlayerCardType, PlayerRank, getStatDisplay } from "@/types"
import { cn } from "@/lib/utils"
import { getPositionColor } from "@/lib/scoring"
import { getNationGradient } from "@/lib/nation-colors"

// Resolve a rank to its theme-aware CSS variable. Inline-style colour
// lets the card re-paint through light/dark without a bundle rebuild.
function rankColor(rank: PlayerRank): string {
  switch (rank) {
    case "world-class":  return "var(--rank-worldclass)"
    case "elite":        return "var(--rank-elite)"
    case "first-team":   return "var(--rank-firstteam)"
    case "squad-player": return "var(--rank-squad)"
    default:             return "var(--text-muted)"
  }
}

// Finish treatment per rank. Keeps the rank differentiation visual, not
// just chromatic — holo foil on WC, weave pattern on Elite, sheen on
// First Team, flat on Squad. Implementation lives in globals.css so art
// tweaks don't churn the component.
function rankFinishClass(rank: PlayerRank): string | null {
  switch (rank) {
    case "world-class":  return "card-foil-worldclass"
    case "elite":        return "card-finish-elite"
    case "first-team":   return "card-finish-firstteam"
    case "squad-player": return null
    default:             return null
  }
}

// Frame thickness per rank — World Class gets a chunkier gold edge; the
// lower ranks step down so the four tiers are visually ordered even when
// viewed in a dense grid.
function rankFrameInset(rank: PlayerRank): string {
  switch (rank) {
    case "world-class":  return "2.5px"
    case "elite":        return "2px"
    case "first-team":   return "1.5px"
    case "squad-player": return "1px"
    default:             return "1px"
  }
}

// Flag emoji from any ISO 3166-1 alpha-2 country code. Regional Indicator
// Symbols cover every valid 2-letter code; GB stays as the England tag
// sequence because the seed data uses "GB" for England's team.
const ENGLAND_TAG = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}"

function getFlagEmoji(countryCode: string): string {
  if (!countryCode) return "\u{1F3F3}\u{FE0F}"
  const code = countryCode.toUpperCase()
  if (code === "GB") return ENGLAND_TAG
  if (!/^[A-Z]{2}$/.test(code)) return "\u{1F3F3}\u{FE0F}"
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

// Aspect-ratio-locked card. Every size preserves the 63:88 ratio that
// trading-card products use (Panini / FIFA Ultimate Team / Topps). Height
// is derived from width via aspect-[63/88] so resizing is one-lever.
const SIZE_WIDTH: Record<"sm" | "md" | "lg", string> = {
  sm: "w-24 sm:w-28",
  md: "w-36 sm:w-40",
  lg: "w-48 sm:w-52",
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
  const nation = getNationGradient(player.nationalityCode)
  const rank = player.rank
  const finish = rankFinishClass(rank)
  const frameInset = rankFrameInset(rank)
  const color = rankColor(rank)
  const showCornerMark = rank === "world-class" || rank === "elite"

  // Accessibility: when onClick is provided we want keyboard activation +
  // a clear role. Render a native <button> so Enter/Space work for free
  // and screen readers announce "<Player name>, button". When there's no
  // onClick, render a div (non-interactive display).
  const Tag = (onClick ? "button" : "div") as "button" | "div"
  const interactiveProps = onClick
    ? { type: "button" as const, "aria-label": `${player.shortName}, ${player.nationality}, rated ${player.rating}` }
    : {}

  return (
    <Tag
      onClick={onClick}
      {...interactiveProps}
      style={{ animationDelay: `${animationDelay}ms` }}
      className={cn(
        "relative rounded-lg overflow-hidden transition-transform duration-200 group",
        "aspect-[63/88]", // Panini / trading-card standard. Height auto.
        SIZE_WIDTH[size],
        onClick && "cursor-pointer hover:scale-[1.03]",
        selected && "ring-2 ring-primary scale-[1.03]",
        className,
      )}
    >
      {/* Frame — rank-coloured solid background; content insets to expose
          the coloured edge. Thicker inset for higher ranks. */}
      <div
        className="absolute inset-0 rounded-lg"
        style={{ background: color }}
      />

      {/* Inner card — nation-tinted backdrop, inset from the frame. */}
      <div
        className="absolute rounded-md flex flex-col overflow-hidden"
        style={{
          inset: frameInset,
          background: `linear-gradient(180deg, ${nation.from} 0%, ${nation.to} 100%)`,
        }}
      >
        {/* Dark scrim — keeps text legible over any flag palette while
            letting the tint through. Card is always dark inside regardless
            of app theme; we treat it as a product, not a UI surface. */}
        <div className="absolute inset-0 rounded-md bg-gradient-to-b from-gray-950/90 via-gray-950/75 to-gray-950/92 pointer-events-none" />

        {/* Rank finish overlay — holo foil / weave / sheen / none. */}
        {finish && (
          <div className={cn("absolute inset-0 rounded-md", finish)} aria-hidden />
        )}

        <div className="relative flex flex-col flex-1">
          {/* Corner mark for WC + Elite — tiny tilted square in the top-
              left tinted to the rank colour. Silent status signal. */}
          {showCornerMark && (
            <div className="card-corner-mark" style={{ color }} aria-hidden />
          )}

          {/* Flag — absolute top-right, aligned across sizes. */}
          <div
            className={cn(
              "absolute top-2 right-2 leading-none",
              size === "sm" ? "text-base" : size === "md" ? "text-xl" : "text-2xl",
            )}
            aria-hidden
          >
            {getFlagEmoji(player.nationalityCode)}
          </div>

          {/* Rating + position badge column */}
          <div className="flex items-start px-2 pt-2">
            <div className="flex flex-col items-center">
              <span
                className={cn(
                  "font-display font-black leading-none tabular",
                  size === "sm" ? "text-lg" : size === "md" ? "text-2xl" : "text-3xl",
                )}
                style={{ color }}
              >
                {player.rating}
              </span>
              <span
                className={cn(
                  "text-[10px] font-bold px-1.5 py-0.5 rounded-xs mt-0.5 text-white",
                  getPositionColor(player.position),
                )}
              >
                {player.position}
              </span>
            </div>
          </div>

          {/* Silhouette / crest area. Scales with card size so the
              composition stays balanced at 63:88. */}
          <div className="flex-1 flex items-center justify-center relative">
            <div
              className={cn(
                "relative rounded-full flex items-center justify-center",
                size === "sm" ? "w-10 h-10" : size === "md" ? "w-16 h-16" : "w-20 h-20",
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
                  size === "sm" ? "w-6 h-6" : size === "md" ? "w-10 h-10" : "w-12 h-12",
                )}
                fill="currentColor"
              >
                <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
              </svg>
            </div>
            {isCaptain && (
              <div className="absolute top-0 right-2 bg-amber-400 text-black text-[10px] font-black px-1.5 py-0.5 rounded-full shadow">
                C
              </div>
            )}
          </div>

          {/* Player name — display face for broadcast-feel hierarchy. */}
          <div className="px-2 pb-1 text-center">
            <div
              className={cn(
                "font-display font-semibold text-white truncate tracking-tight",
                size === "sm" ? "text-[11px]" : size === "md" ? "text-sm" : "text-base",
              )}
            >
              {player.shortName}
            </div>
            <div
              className={cn(
                "text-white/55 truncate",
                size === "sm" ? "text-[9px]" : size === "md" ? "text-[10px]" : "text-xs",
              )}
            >
              {player.nationality}
            </div>
          </div>

          {/* Stats bar — hidden at sm (unreadable at that scale; full stat
              grid lives in the composite modal one tap away). */}
          {size !== "sm" && (
            <div
              className={cn(
                "grid grid-cols-6 gap-px px-1 pb-1.5",
                size === "md" ? "text-[8px]" : "text-[9px]",
              )}
            >
              {getStatDisplay(player).map((stat) => (
                <div key={stat.label} className="text-center" title={stat.fullName}>
                  <div className="text-white/55 font-medium tracking-wide">{stat.label}</div>
                  <div className="font-display text-white font-semibold tabular leading-tight">{stat.value}</div>
                </div>
              ))}
            </div>
          )}

          {/* Price tag */}
          {showPrice && price !== undefined && (
            <div className="absolute bottom-0 left-0 right-0 bg-primary/90 text-center py-1">
              <span className="font-display text-white font-semibold text-xs tabular">${price.toFixed(2)}</span>
            </div>
          )}
        </div>
      </div>

      {/* Hover polish — thin light sheen on hover so the card feels alive
          without any pulsing / shimmer noise. */}
      <div className="absolute inset-0 bg-white/0 group-hover:bg-white/5 transition-colors duration-150 pointer-events-none" />
    </Tag>
  )
}
