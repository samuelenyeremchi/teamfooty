"use client"

// Forge-ticket art. Vertical event-ticket silhouette (semicircle
// notches up the sides, perforated detach line, barcode on the
// bottom stub). Tier comes through as a tint on the body + a
// metallic foil on the ticket header strip.
//
// Inline SVG instead of a raster image — every tier is the same
// silhouette, only the colors vary, so the design lives in one
// place. Scales cleanly from the shop card (sub-200px wide) to a
// large detail view without bitmap blur.
//
// Tier palette:
//   wood    — warm rosewood + cream stub
//   bronze  — burnished bronze + pale-tan stub
//   silver  — cool steel + ivory stub
//
// The "lock" overlay variant matches what the locked pack slots
// use on /shop — empty-state pack-shaped placeholder for
// unreleased SKUs. Tickets aren't locked in the same way, so
// they always render their active form.

import { cn } from "@/lib/utils"
/** Forge ticket tiers. Declared here rather than imported: Forge is
 *  out of launch scope, so this component and the greyed shop row are
 *  the only surfaces that still reference tiers at all. */
export type TicketTier = "wood" | "bronze" | "silver"

interface TicketArtProps {
  tier: TicketTier
  className?: string
}

const TIER_PALETTE: Record<TicketTier, {
  body: string
  bodyAccent: string
  header: string
  stub: string
  text: string
  rank: string
  rankLabel: string
}> = {
  wood: {
    body: "#8a5a3c",
    bodyAccent: "#a86d49",
    header: "#5c3a26",
    stub: "#f0e3d2",
    text: "#fff4e3",
    rank: "Squad",
    rankLabel: "Wood",
  },
  bronze: {
    body: "#a87440",
    bodyAccent: "#c98e54",
    header: "#7a4f24",
    stub: "#f4dfc3",
    text: "#fff4e0",
    rank: "First Team",
    rankLabel: "Bronze",
  },
  silver: {
    body: "#9aa3ad",
    bodyAccent: "#b8c1cb",
    header: "#5b6470",
    stub: "#eef1f4",
    text: "#fafbfc",
    rank: "Elite",
    rankLabel: "Silver",
  },
}

export function TicketArt({ tier, className }: TicketArtProps) {
  const p = TIER_PALETTE[tier]

  return (
    <svg
      viewBox="0 0 180 280"
      role="img"
      aria-label={`${p.rankLabel} Forge ticket — ${p.rank} tier`}
      className={cn("block max-w-full h-auto select-none", className ?? "w-44")}
    >
      <defs>
        <linearGradient id={`tf-ticket-body-${tier}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={p.bodyAccent} />
          <stop offset="1" stopColor={p.body} />
        </linearGradient>
        <linearGradient id={`tf-ticket-header-${tier}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={p.header} stopOpacity="0.95" />
          <stop offset="0.5" stopColor={p.bodyAccent} stopOpacity="0.85" />
          <stop offset="1" stopColor={p.header} stopOpacity="0.95" />
        </linearGradient>
      </defs>

      {/* Ticket body — top section. Notches cut from the sides at
          the detach line so the silhouette matches a real event
          ticket. */}
      <path
        d={`
          M 14 0
          L 166 0
          Q 180 0 180 14
          L 180 178
          A 8 8 0 0 0 180 192
          L 180 206
          Q 180 220 166 220
          L 14 220
          Q 0 220 0 206
          L 0 192
          A 8 8 0 0 0 0 178
          L 0 14
          Q 0 0 14 0
          Z
        `}
        fill={`url(#tf-ticket-body-${tier})`}
        stroke={p.header}
        strokeWidth="1.5"
      />

      {/* Foil header strip — metallic band. */}
      <rect x="0" y="14" width="180" height="36" fill={`url(#tf-ticket-header-${tier})`} />

      {/* Rank label inside the foil strip */}
      <text
        x="90"
        y="38"
        textAnchor="middle"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fontSize="13"
        fontWeight="700"
        letterSpacing="3"
        fill={p.text}
      >
        {p.rankLabel.toUpperCase()}
      </text>

      {/* Center mark — coin-like circle with TF wordmark, evokes a
          claim/redemption stamp without committing to specific iconography. */}
      <circle cx="90" cy="115" r="34" fill="none" stroke={p.text} strokeWidth="1.5" opacity="0.85" />
      <circle cx="90" cy="115" r="28" fill="none" stroke={p.text} strokeWidth="0.5" opacity="0.5" />
      <text
        x="90"
        y="111"
        textAnchor="middle"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fontSize="9"
        letterSpacing="2"
        fill={p.text}
        opacity="0.85"
      >
        FORGE
      </text>
      <text
        x="90"
        y="127"
        textAnchor="middle"
        fontFamily="Georgia, serif"
        fontStyle="italic"
        fontSize="18"
        fontWeight="700"
        fill={p.text}
      >
        {p.rank}
      </text>

      {/* "Admit one" subtitle */}
      <text
        x="90"
        y="182"
        textAnchor="middle"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fontSize="9"
        letterSpacing="3"
        fill={p.text}
        opacity="0.7"
      >
        COMBINE INPUT · 1×
      </text>

      {/* Perforated detach line at y=200 */}
      <line
        x1="8"
        y1="206"
        x2="172"
        y2="206"
        stroke={p.text}
        strokeWidth="1"
        strokeDasharray="3 3"
        opacity="0.55"
      />

      {/* Stub — bottom section. Cream / ivory body. */}
      <path
        d={`
          M 0 220
          L 180 220
          L 180 266
          Q 180 280 166 280
          L 14 280
          Q 0 280 0 266
          Z
        `}
        fill={p.stub}
        stroke={p.header}
        strokeOpacity="0.6"
        strokeWidth="1"
      />

      {/* Barcode block on the stub */}
      <g fill={p.header}>
        {[0, 3, 5, 9, 12, 14, 17, 19, 23, 26, 29, 32, 35, 38, 41, 45, 48, 52, 55, 60, 64, 68, 71, 74, 79, 82, 86, 90, 94, 98]
          .map((x, i) => (
            <rect
              key={i}
              x={20 + x * 2.5}
              y="234"
              width={1 + (i % 3 === 0 ? 1.2 : 0.5)}
              height="18"
            />
          ))}
      </g>

      {/* Serial number under barcode */}
      <text
        x="90"
        y="266"
        textAnchor="middle"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fontSize="8"
        letterSpacing="2"
        fill={p.header}
      >
        TF · 0123456789
      </text>
    </svg>
  )
}
