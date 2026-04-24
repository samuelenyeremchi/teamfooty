"use client"

import { Player, PlayerCard as PlayerCardType, PlayerRank, RANK_LABELS, getStatDisplay } from "@/types"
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
  size?: "sm" | "md" | "lg" | "xl"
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
// xl is the "hero" size used only in the composite-card modal's face
// slide — bleeds close to the modal width so the card dominates.
const SIZE_WIDTH: Record<"sm" | "md" | "lg" | "xl", string> = {
  sm: "w-24 sm:w-28",
  md: "w-36 sm:w-40",
  lg: "w-48 sm:w-52",
  xl: "w-64 sm:w-72",
}

// Scale factor per size for the internal type/spacing ramp. The v2 mock
// was built at a fixed 152px width — the actual sizes here are ~112 (sm),
// ~160 (md), ~208 (lg) after the Tailwind responsive widths resolve, so
// the scale multiplier tunes type up/down without duplicating markup.
const SIZE_SCALE: Record<"sm" | "md" | "lg" | "xl", number> = {
  sm: 0.78,
  md: 1,
  lg: 1.28,
  xl: 1.6,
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
  const color = rankColor(rank)
  const scale = SIZE_SCALE[size]
  const showStats = size !== "sm"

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
      {/* Nation-tinted backdrop. Radial highlight at the top + linear
          gradient body gives the v2 editorial "spotlight on the flag"
          feel without needing a photo. */}
      <div
        className="absolute inset-0"
        style={{
          background: `
            radial-gradient(120% 60% at 50% 0%, ${nation.from} 0%, transparent 60%),
            linear-gradient(180deg, ${nation.from} 0%, ${nation.to} 100%)
          `,
        }}
      />

      {/* Dark scrim — gradient top-to-bottom so the rating reads light-on-
          tint at the top and the name reads bright-on-dark at the bottom.
          Card is always dark inside regardless of app theme; it's a
          product, not a UI surface. */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `linear-gradient(180deg,
            rgba(10,12,15,0.35) 0%,
            rgba(10,12,15,0.78) 55%,
            rgba(10,12,15,0.95) 100%)`,
        }}
      />

      {/* Rank finish overlay — foil / weave / sheen / none. */}
      {finish && <div className={cn("absolute inset-0 pointer-events-none", finish)} aria-hidden />}

      {/* Rank frame — 1.5px solid rank colour, drawn as a full-card
          border. Thicker frames per rank were too signage-y; v2 unifies
          to one weight and leans on the foil overlays for differentiation. */}
      <div
        className="absolute inset-0 rounded-lg pointer-events-none"
        style={{ border: `1.5px solid ${color}` }}
      />

      {/* Rank label strip (top) — "WORLD CLASS" / "ELITE" / etc in mono
          micro-type + flag on the right. New in v2; replaces the previous
          unlabelled corner mark. */}
      <div
        className="absolute top-0 left-0 right-0 flex items-center justify-between z-10"
        style={{ padding: `${6 * scale}px ${8 * scale}px` }}
      >
        <span
          className="mono"
          style={{
            fontSize: 9 * scale,
            letterSpacing: "0.12em",
            color,
            textTransform: "uppercase",
            fontWeight: 600,
          }}
        >
          {RANK_LABELS[rank]}
        </span>
        <span style={{ fontSize: 14 * scale, lineHeight: 1 }} aria-hidden>
          {getFlagEmoji(player.nationalityCode)}
        </span>
      </div>

      {/* Rating + position column — serif italic rating, mono position
          chip. Absolutely positioned so the silhouette can sit to the
          right without flex arithmetic. */}
      <div
        className="absolute flex flex-col items-center z-10"
        style={{ top: 22 * scale, left: 10 * scale, gap: 4 * scale }}
      >
        <span
          className="serif tab"
          style={{ fontSize: 40 * scale, lineHeight: 0.85, color, fontWeight: 400 }}
        >
          {player.rating}
        </span>
        <span
          className={cn("mono", getPositionColor(player.position))}
          style={{
            fontSize: 9 * scale,
            fontWeight: 700,
            color: "#0a0c0f",
            padding: `${2 * scale}px ${6 * scale}px`,
            borderRadius: 3,
            letterSpacing: "0.05em",
          }}
        >
          {player.position}
        </span>
      </div>

      {/* Silhouette — tucked top-right behind the rating/name, uses the
          nation-tinted radial so it reads as part of the art rather than
          a placeholder. Replaces with real portraits post-launch. */}
      <div
        className="absolute flex items-center justify-center z-[1]"
        style={{ top: "32%", right: "8%", width: "48%", height: "48%" }}
      >
        <div
          className="rounded-full flex items-center justify-center"
          style={{
            width: "75%",
            height: "75%",
            background: `radial-gradient(circle at 50% 35%, ${nation.from}66 0%, ${nation.from}22 50%, transparent 75%)`,
          }}
        >
          <svg viewBox="0 0 24 24" fill="rgba(255,255,255,0.35)" style={{ width: "65%", height: "65%" }}>
            <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
          </svg>
        </div>
      </div>

      {/* Captain badge — amber disc with a mono "C" in the top-right.
          Stays outside the rank strip (higher z) so it's not covered. */}
      {isCaptain && (
        <div
          className="absolute rounded-full flex items-center justify-center z-20"
          style={{
            top: 22 * scale,
            right: 10 * scale,
            width: 20 * scale,
            height: 20 * scale,
            background: "#f5b642",
            color: "#0a0c0f",
            fontSize: 11 * scale,
            fontWeight: 800,
            fontFamily: "var(--font-mono-text), ui-monospace, monospace",
            boxShadow: "0 2px 8px rgba(245,182,66,0.4)",
          }}
          aria-label="Captain"
        >
          C
        </div>
      )}

      {/* Name + club — bottom of the card, over the darkest part of the
          scrim. Club drops in size/case to a mono caps eyebrow for the
          editorial feel. */}
      <div
        className="absolute z-10"
        style={{
          bottom: showStats ? 38 * scale : 10 * scale,
          left: 10 * scale,
          right: 10 * scale,
        }}
      >
        <div
          className="truncate text-white"
          style={{
            fontSize: 13 * scale,
            fontWeight: 600,
            letterSpacing: "-0.01em",
            lineHeight: 1.1,
          }}
        >
          {player.shortName}
        </div>
        <div
          className="mono"
          style={{
            fontSize: 9 * scale,
            color: "rgba(255,255,255,0.5)",
            textTransform: "uppercase",
            letterSpacing: "0.08em",
            marginTop: 2 * scale,
          }}
        >
          {player.nationality}
        </div>
      </div>

      {/* Stat row — 6-column grid with mono labels / tabular values.
          Hidden at sm where the type would compress below legibility;
          the card-detail modal is one tap away if the viewer wants the
          full breakdown. */}
      {showStats && (
        <div
          className="absolute grid grid-cols-6 z-10"
          style={{
            bottom: 8 * scale,
            left: 10 * scale,
            right: 10 * scale,
            gap: 2,
            paddingTop: 8 * scale,
            borderTop: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          {getStatDisplay(player).map((stat) => (
            <div key={stat.label} className="text-center" title={stat.fullName}>
              <div
                className="mono"
                style={{
                  fontSize: 7.5 * scale,
                  color: "rgba(255,255,255,0.45)",
                  letterSpacing: "0.08em",
                }}
              >
                {stat.label}
              </div>
              <div
                className="tab text-white"
                style={{ fontSize: 11 * scale, fontWeight: 600, lineHeight: 1.1 }}
              >
                {stat.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Price overlay — takes over the bottom edge when the card is a
          marketplace listing. Uses the card prop (if provided) as the
          authoritative price source; falls back to the explicit prop. */}
      {showPrice && price !== undefined && (
        <div
          className="absolute bottom-0 left-0 right-0 text-center z-20"
          style={{
            background: "rgba(34, 197, 94, 0.95)",
            padding: `${6 * scale}px`,
          }}
        >
          <span
            className="mono tab"
            style={{
              fontSize: 11 * scale,
              fontWeight: 700,
              color: "#04110a",
            }}
          >
            ${price.toFixed(2)}
          </span>
        </div>
      )}

      {/* Hover polish — thin light sheen so the card feels alive without
          pulsing / shimmer noise. Stays quiet; selection ring carries the
          "this one is picked" signal. */}
      <div className="absolute inset-0 bg-white/0 group-hover:bg-white/5 transition-colors duration-150 pointer-events-none" />

      {/* Silence unused-prop lints: card is accepted for future per-mint
          rendering (mint-number ribbons, acquired timestamps) but not
          surfaced yet. */}
      {card ? null : null}
    </Tag>
  )
}
