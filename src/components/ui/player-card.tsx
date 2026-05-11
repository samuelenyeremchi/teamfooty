"use client"

import { useRef, useState, useSyncExternalStore } from "react"
import { Player, PlayerCard as PlayerCardType, PlayerRank, RANK_LABELS, RANK_TIER, getStatDisplay } from "@/types"
import { cn } from "@/lib/utils"
import { getNationGradient } from "@/lib/nation-colors"
import { usePlayerOverlay } from "@/lib/player-overlay-context"

// v3 STADIUM card chrome — brutalist sportswear × broadcast scoreboard.
// Square corners, thick tier-color frame with corner registration marks,
// big tabular Anton rating, mono position chip, halftone overlay, and a
// tier-tinted bottom stat band (ink-on-acid). Shape preserved (63:88)
// and props unchanged so every caller in the app keeps working.

// Canonical PlayerRank → CSS-var-string lookup. Returns the full
// `var(--rank-X)` token so callers can drop it directly into style
// values, color-mix() expressions, SVG fill/stroke, etc. Exported so
// every rank-tinted surface in the app uses the same mapping —
// historically the home rail + player-detail charts duplicated the
// logic with a naïve `rank.replace(/-/g, "")` that emitted
// `--rank-squadplayer` for "squad-player" instead of the canonical
// `--rank-squad`, silently breaking Squad Player styling. Reuse this
// to avoid that class of bug.
export function rankColor(rank: PlayerRank): string {
  switch (rank) {
    case "world-class":  return "var(--rank-worldclass)"
    case "elite":        return "var(--rank-elite)"
    case "first-team":   return "var(--rank-firstteam)"
    case "squad-player": return "var(--rank-squad)"
    default:             return "var(--text-muted)"
  }
}

// Foil treatment per rank. Keeps the rank differentiation visual, not
// just chromatic. World Class is intentionally null here — its foil
// is now the v5 animated sweep + rainbow color-dodge stack rendered
// inline below, not the legacy `card-foil-worldclass` static layer
// (which would double-stack and read muddy). Elite + First Team
// retain their v3 finish classes.
function rankFinishClass(rank: PlayerRank): string | null {
  switch (rank) {
    case "world-class":  return null
    case "elite":        return "card-finish-elite"
    case "first-team":   return "card-finish-firstteam"
    case "squad-player": return null
    default:             return null
  }
}

// Flag emoji from any ISO 3166-1 alpha-2 country code.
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

// Deterministic pseudo-mint for showcase / catalogue renders where no
// owned card instance is in scope (In Form rail, Top Rated by position,
// Featured cards, etc.). Hashed off `player.id` so the same player
// always reads the same cert number across reloads + screens. Range
// 1–999 gives a 3-digit readout ("№ 249") that visually parallels the
// 4-digit mint on real owned cards ("№ 0249").
function pseudoMint(playerId: string): number {
  let h = 0
  for (let i = 0; i < playerId.length; i++) h = (h * 31 + playerId.charCodeAt(i)) | 0
  return (Math.abs(h) % 999) + 1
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
  /** Enable mouse-tilt + foil parallax on pointer move (desktop only).
   *  Default false so existing catalogue-style call sites stay static
   *  and cheap. Tilt intensity scales with rank — World Class shimmers
   *  most, Squad barely. Respects prefers-reduced-motion. */
  tiltable?: boolean
  /** Override the giant rating number with a different metric. Used by
   *  the Team builder pitch when the user toggles the metric to "avg
   *  points" — same card chrome, the big number swaps. Pass `null` to
   *  render an em-dash (pre-tournament / no-data state). When unset
   *  the card falls back to player.rating. */
  displayValue?: number | null
  /** Card status overlay. Dims the card body and stamps a rotated
   *  label centre-card in the appropriate signal colour. `detail`
   *  drives the sub-line under the headline label — '14D OUT',
   *  '2 MATCHES', etc. Default undefined = no overlay. `listed`
   *  is handled separately via `showPrice` + `price` and renders a
   *  corner ribbon instead of dimming. */
  state?: {
    kind: "locked" | "injured" | "suspended"
    detail?: string
  }
}

/** Captain stitched-ribbon graphic — replaces the legacy chip stamp.
 *  Reads as a sewn cloth band with yellow base, ink border, and a
 *  dotted secondary stitch line. Sized via `s` (the card's per-size
 *  scale factor) so the ribbon stays proportionally consistent across
 *  sm / md / lg / xl. Wrapped in a rotated absolute container by the
 *  consumer; the SVG itself is straight. */
function CaptainRibbon({ s = 1 }: { s?: number }) {
  return (
    <svg
      width={36 * s}
      height={28 * s}
      viewBox="0 0 36 28"
      style={{ filter: `drop-shadow(${1.5 * s}px ${1.5 * s}px 0 rgba(0,0,0,0.55))` }}
      aria-hidden
    >
      <path d="M0 4 L 36 0 L 32 22 L 4 28 Z" fill="#f1c40f" stroke="var(--ink)" strokeWidth="1.5" />
      <path d="M2 8 L 30 4" stroke="var(--ink)" strokeWidth="0.5" strokeDasharray="1.5 1.5" opacity="0.7" />
      <text
        x="18"
        y="18"
        textAnchor="middle"
        fill="var(--ink)"
        fontFamily="var(--font-mono-text), ui-monospace, monospace"
        fontSize="14"
        fontWeight="800"
      >C</text>
    </svg>
  )
}

// Per-rank tilt + foil intensity. World Class is the only rank that
// gets a noticeable foil sweep; lower ranks tilt subtly without the
// shine to keep the rank-feel hierarchy intact.
const TILT_INTENSITY: Record<PlayerRank, { maxDeg: number; foilOpacity: number }> = {
  "world-class": { maxDeg: 12, foilOpacity: 0.55 },
  "elite":       { maxDeg: 8,  foilOpacity: 0.30 },
  "first-team":  { maxDeg: 5,  foilOpacity: 0.15 },
  "squad-player":{ maxDeg: 2,  foilOpacity: 0    },
}

// Subscribe to (prefers-reduced-motion: reduce). Uses
// useSyncExternalStore so the initial paint matches the OS preference
// without an extra render cycle (the previous useEffect+setState
// pattern triggered React 19's set-state-in-effect lint and cascaded
// a render right after mount).
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (callback) => {
      if (typeof window === "undefined") return () => {}
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
      mq.addEventListener?.("change", callback)
      return () => mq.removeEventListener?.("change", callback)
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,  // SSR fallback — assume motion ok, hydration corrects.
  )
}

// Mouse-tilt + foil-sweep hook. Returns refs and computed style values
// to apply to the card root. No-ops if disabled or if the user prefers
// reduced motion. Mobile (DeviceOrientationEvent) is intentionally not
// wired in v0 — iOS requires an explicit user-gesture permission prompt
// which is too fiddly to ship without dedicated UX. Android has it
// without permission but the asymmetry isn't worth the divergent
// behaviour. Static cards on mobile, tilt on desktop.
function useTilt(enabled: boolean, rank: PlayerRank): {
  ref: React.RefObject<HTMLDivElement | HTMLButtonElement | null>
  onMouseMove: (e: React.MouseEvent) => void
  onMouseLeave: () => void
  rx: number
  ry: number
  /** Cursor X% within bounds, used as foil-gradient origin. */
  px: number
  /** Cursor Y% within bounds. */
  py: number
} {
  const ref = useRef<HTMLDivElement | HTMLButtonElement | null>(null)
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, px: 50, py: 50 })
  const reduced = useReducedMotion()

  const active = enabled && !reduced
  const onMouseMove = (e: React.MouseEvent) => {
    if (!active || !ref.current) return
    const rect = ref.current.getBoundingClientRect()
    const x = (e.clientX - rect.left) / rect.width  // 0..1
    const y = (e.clientY - rect.top) / rect.height  // 0..1
    const max = TILT_INTENSITY[rank].maxDeg
    // Invert Y so cursor-up = top of card tilts toward viewer.
    const ry = (x - 0.5) * 2 * max          // -max..+max
    const rx = -((y - 0.5) * 2 * max)
    setTilt({ rx, ry, px: x * 100, py: y * 100 })
  }
  const onMouseLeave = () => {
    if (!active) return
    setTilt({ rx: 0, ry: 0, px: 50, py: 50 })
  }

  return { ref, onMouseMove, onMouseLeave, ...tilt }
}

const SIZE_WIDTH: Record<"sm" | "md" | "lg" | "xl", string> = {
  sm: "w-24 sm:w-28",
  md: "w-36 sm:w-40",
  lg: "w-48 sm:w-52",
  // xl is the in-modal size (composite Face slide). Constant w-72
  // (288px) so it fills the modal at mobile width without leaving
  // wasted whitespace inside the slab. At sm+ the modal is the same
  // 420px max, so a constant card width preserves the visual
  // proportion.
  xl: "w-72",
}

// Internal type/spacing scale per size. Ratios chosen so the giant
// Stadium rating reads as a hero element without dominating the card —
// ~30% of card width at md, comfortably smaller than the prototype's 54%.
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
  tiltable = false,
  displayValue,
  state,
}: PlayerCardProps) {
  // Auto-overlay fallback — when the caller doesn't pass an
  // explicit `state` prop, read from PlayerOverlayProvider (mounted
  // at the (app) layout level). That means every card render across
  // the app — team page, marketplace browse, collection grid,
  // composite modal — gets the INJURED / SUSPENDED stamp for free
  // when the player has an active player_status row. Surfaces that
  // want to override (or render in catalogue mode) keep passing
  // `state` explicitly; the prop always wins.
  const autoOverlay = usePlayerOverlay(player.id)
  const effectiveState = state ?? autoOverlay ?? undefined

  const nation = getNationGradient(player.nationalityCode)
  const rank = player.rank
  const finish = rankFinishClass(rank)
  const tColor = rankColor(rank)
  const scale = SIZE_SCALE[size]
  // Ability stat band (PAC/SHO/PAS/DRI/DEF/PHY) renders at every size
  // now — the v3 sm rendering hid it, but a thumbnail without ability
  // data plus a name in the rank-color band reads as a wireframe.
  // Keeping the band at sm anchors the card with FIFA-card-style
  // ability rows; the labels go very small (~6px) but the values
  // (~11px) read fine on a 96-px card.
  const showStats = true
  const isWC = rank === "world-class"
  // Tilt + foil parallax. Returns identity values when disabled or when
  // the user prefers reduced motion — handlers stay attached but the
  // applied transform is rotateX(0) rotateY(0) so the card just sits.
  // Destructured so the React 19 refs-in-render linter can tell `tiltRef`
  // (the actual ref) apart from `rx/ry/px/py` (state values). Passing the
  // whole object through and accessing `tilt.rx` would trip the rule
  // because the linter conservatively assumes any field on an object
  // containing a ref could itself be one.
  const { ref: tiltRef, onMouseMove, onMouseLeave, rx, ry, px, py } = useTilt(tiltable, rank)
  const foilOpacity = TILT_INTENSITY[rank].foilOpacity

  // Frame thickness anchored to the v5 spec (4px at md). Floored at
  // 2px so the sm size still has a visible chrome edge — the rating
  // would have nothing to push against without it. Scales with the
  // card so lg/xl read as proper diecut chrome.
  const frame = Math.max(2, Math.round(4 * scale))

  // Side-mounted vertical nation wordmark — the v5 visual hook. Eats
  // ~18px*scale on the left edge so all left-anchored content
  // (top-strip, rating, name block) shifts right by `wordmarkW`.
  // Skipped at `sm` because the stripe gets too narrow to render the
  // country name legibly (would compress to ~14px wide). At sm the
  // card falls back to the v3 layout — full-width top strip, no
  // stripe.
  const hasWordmark = size !== "sm"
  const wordmarkW = hasWordmark ? Math.round(18 * scale) : 0
  // Left edge for content that sits to the right of the wordmark
  // (top strip, rating, name block). Stat band still spans the full
  // inner width — it overlays the bottom of the wordmark.
  const contentLeft = frame + wordmarkW

  // State stamp config — LOCKED / INJURED / SOLD all dim the card and
  // Status overlay metadata. Each kind has a fixed label + colour;
  // `detail` overrides the default sub-line so callers can pass
  // realistic context ('14D OUT', 'DOUBTFUL', '2 MATCHES'). The
  // overlay also dims the card body (handled in the JSX below).
  // LISTED is handled by showPrice (corner ribbon, no dim).
  const stamp = effectiveState && (
    effectiveState.kind === "locked"    ? { label: "LOCKED",    sub: effectiveState.detail ?? "PRE-LOCK", color: "#7ec8ff" } :
    effectiveState.kind === "injured"   ? { label: "INJURED",   sub: effectiveState.detail ?? "OUT",      color: "#ff8c42" } :
    effectiveState.kind === "suspended" ? { label: "SUSPENDED", sub: effectiveState.detail ?? "OUT",      color: "var(--state-danger)" } :
    null
  )

  const Tag = (onClick ? "button" : "div") as "button" | "div"
  const interactiveProps = onClick
    ? { type: "button" as const, "aria-label": `${player.shortName}, ${player.nationality}, rated ${player.rating}` }
    : {}

  // Mint number, padded for cert-style readout. When no owned card
  // instance is provided (catalogue / showcase renders), fall back to a
  // deterministic pseudo-mint derived from player.id so the cert string
  // still reads as a number ("№ 249") rather than a position label.
  const mintLabel = card?.mintNumber
    ? `№ ${String(card.mintNumber).padStart(4, "0")}`
    : `№ ${String(pseudoMint(player.id)).padStart(3, "0")}`

  return (
    <Tag
      onClick={onClick}
      {...interactiveProps}
      ref={tiltRef as React.RefObject<HTMLButtonElement & HTMLDivElement>}
      onMouseMove={tiltable ? onMouseMove : undefined}
      onMouseLeave={tiltable ? onMouseLeave : undefined}
      style={{
        animationDelay: `${animationDelay}ms`,
        // perspective + rotation only when tiltable; identity transform
        // otherwise so we don't pay the GPU cost on catalogue cards.
        ...(tiltable
          ? {
              transform: `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg)`,
              transition: "transform 200ms ease-out",
              transformStyle: "preserve-3d",
              willChange: "transform",
            }
          : {}),
      }}
      className={cn(
        "relative overflow-hidden transition-transform duration-200 group",
        "aspect-[63/88]",
        SIZE_WIDTH[size],
        onClick && "cursor-pointer hover:scale-[1.03]",
        selected && "ring-2 ring-primary scale-[1.03]",
        className,
      )}
    >
      {/* Bg plate — v5 spec: nation tint biased to upper-right behind
          the rating, fading to ink-black across the lower 70% so the
          name band + stat band sit on a calm dark surface. The radial
          focal at 60% 20% lifts the nation colour just behind the
          rating without bleeding into the name area. */}
      <div
        className="absolute inset-0"
        style={{
          background: `
            radial-gradient(120% 80% at 60% 20%, ${nation.from}28 0%, transparent 50%),
            linear-gradient(180deg, #131315 0%, #0b0b0c 70%)
          `,
        }}
      />

      {/* Faint repeating nation stripes for texture (theme-blind). */}
      <div
        className="absolute pointer-events-none"
        style={{
          inset: frame,
          opacity: 0.4,
          background: `repeating-linear-gradient(90deg, ${nation.from}11 0 ${24 * scale}px, transparent ${24 * scale}px ${48 * scale}px)`,
        }}
        aria-hidden
      />

      {/* Side-mounted nation wordmark stripe — top-to-bottom gradient
          panel on the left, country name set vertical-rl. Skipped at
          sm; full-width top strip falls back to the v3 layout in that
          case. Country name uses light text with an ink drop-shadow
          so it reads against every nation gradient — most national
          flags use saturated darks (Spain red, Germany ink, France
          navy) that swallowed the original dark text. */}
      {hasWordmark && (
        <div
          aria-hidden
          className="absolute z-[2] flex items-center justify-center"
          style={{
            left: frame,
            top: frame,
            bottom: frame,
            width: wordmarkW,
            background: `linear-gradient(180deg, ${nation.from} 0%, ${nation.to} 100%)`,
            borderRight: `1px solid rgba(0,0,0,0.5)`,
          }}
        >
          <span
            className="font-display tab"
            style={{
              writingMode: "vertical-rl",
              transform: "rotate(180deg)",
              fontSize: Math.max(8, 11 * scale),
              fontWeight: 700,
              color: "rgba(255,255,255,0.95)",
              letterSpacing: "0.18em",
              textShadow: "0 1px 2px rgba(0,0,0,0.65)",
              whiteSpace: "nowrap",
              textTransform: "uppercase",
            }}
          >
            {player.nationality}
          </span>
        </div>
      )}

      {/* Halftone dot grid overlay on the inner content area only.
          Inset on the left by `contentLeft` so the wordmark stripe
          stays clean (the gradient panel already carries its own
          texture via the country wordmark itself). */}
      <div
        className="tex-halftone absolute pointer-events-none"
        style={{
          top: frame,
          right: frame,
          bottom: frame,
          left: contentLeft,
          opacity: 0.55,
          mixBlendMode: "screen",
        }}
        aria-hidden
      />

      {/* Rank-specific finish overlay (kept from v2 — World Class foil
          adds the iridescent sheen the Stadium prototype calls a "WC
          sweep"). */}
      {finish && <div className={cn("absolute inset-0 pointer-events-none", finish)} aria-hidden />}

      {/* World Class — animated diagonal foil sweep that traverses the
          card every 3.4s, paired with a low-opacity rainbow color-dodge
          overlay so the foil reads premium rather than a plain shine.
          Wrapper is `overflow:hidden` so the sweep clips to the card
          chrome. The sweep child uses the Sprint-1 tf-foil-sweep
          animation; CSS-only, no React state. */}
      {isWC && (
        <>
          <div
            aria-hidden
            className="absolute overflow-hidden pointer-events-none"
            style={{ inset: frame }}
          >
            <div
              className="tf-foil-sweep absolute"
              style={{
                top: "-20%",
                bottom: "-20%",
                width: "50%",
                left: 0,
                background: "linear-gradient(115deg, transparent 0%, rgba(255,255,255,0.10) 30%, rgba(255,255,255,0.32) 50%, rgba(255,255,255,0.10) 70%, transparent 100%)",
                mixBlendMode: "overlay",
              }}
            />
          </div>
          {/* Rainbow color-dodge tint — gives the foil a subtle holographic
              shift without overwhelming the underlying art. Static; the
              motion is carried entirely by the sweep above. */}
          <div
            aria-hidden
            className="absolute pointer-events-none"
            style={{
              inset: frame,
              background: "linear-gradient(135deg, rgba(255,200,80,0.10) 0%, rgba(255,80,180,0.10) 33%, rgba(80,160,255,0.10) 66%, rgba(255,200,80,0.10) 100%)",
              mixBlendMode: "color-dodge",
              opacity: 0.5,
            }}
          />
        </>
      )}

      {/* Mouse-tilt foil shine — radial highlight tracking the cursor.
          Only renders when tiltable + the rank has any foil intensity.
          Stacks on top of the static WC sweep so a World Class card
          gets BOTH the diagonal gloss and a movable cursor highlight. */}
      {tiltable && foilOpacity > 0 && (
        <div
          className="absolute pointer-events-none"
          style={{
            inset: frame,
            background: `radial-gradient(circle at ${px}% ${py}%, rgba(255,255,255,${foilOpacity}) 0%, transparent 45%)`,
            mixBlendMode: "screen",
            transition: "background 80ms linear",
          }}
          aria-hidden
        />
      )}

      {/* Tier-color outer frame — the brutalist diecut chrome. */}
      <div
        className="absolute inset-0 pointer-events-none z-10"
        style={{ border: `${frame}px solid ${tColor}` }}
        aria-hidden
      />

      {/* Corner registration marks — retired in the v5 pass. The
          wordmark stripe + thicker frame + foil sweep give the card
          enough chrome already; the corner crosshairs were reading as
          decoration on top of a busy face. */}

      {/* TOP STRIP — tier letter chip + RANK label + (md+ only) mint
          cert. Shifted right of the wordmark stripe so the country
          name reads uninterrupted from top to bottom. At sm we keep
          the strip but drop the mint cert (cramped at thumbnail) so
          the chrome doesn't disappear entirely — without this the
          mini reads as a wireframe with dead space above the rating. */}
      <div
        className="absolute z-10 flex items-center justify-between"
        style={{
          top: frame,
          left: contentLeft,
          right: frame,
          height: 22 * scale,
          padding: `0 ${8 * scale}px`,
          background: "rgba(11,11,12,0.85)",
          borderBottom: `1px solid ${tColor}55`,
        }}
      >
        <div className="flex items-center" style={{ gap: 5 * scale }}>
          <span
            className="mono"
            style={{
              fontSize: 8.5 * scale,
              fontWeight: 800,
              letterSpacing: "0.06em",
              padding: `${1.5 * scale}px ${4 * scale}px`,
              background: tColor,
              color: "var(--ink)",
            }}
          >
            {RANK_TIER[rank]}
          </span>
          <span
            className="mono"
            style={{
              fontSize: 7.5 * scale,
              fontWeight: 700,
              color: tColor,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
            }}
          >
            {RANK_LABELS[rank]}
          </span>
        </div>
        {size !== "sm" && (
          <span
            className="mono tab"
            style={{ fontSize: 7.5 * scale, color: "rgba(246,246,238,0.65)", letterSpacing: "0.08em" }}
          >
            {mintLabel}
          </span>
        )}
      </div>

      {/* GIANT RATING — Anton tabular with offset shadow. Sized to
          ~30% of card width via fontSize 56*scale; far smaller than the
          prototype's 130*scale, but still the dominant element. */}
      <div
        className="absolute z-[3]"
        style={{ left: contentLeft + 8 * scale, top: 32 * scale }}
      >
        <span
          className="font-display tab"
          style={{
            // Decimal display values (e.g. "8.4" avg points) need a
            // smaller font than the integer rating ("92") so they fit
            // the same card real estate without truncating.
            fontSize: (displayValue !== undefined && displayValue !== null && !Number.isInteger(displayValue) ? 44 : 56) * scale,
            lineHeight: 0.78,
            color: "var(--paper)",
            letterSpacing: "-0.02em",
            textShadow: `${2 * scale}px ${2 * scale}px 0 ${tColor}, ${4 * scale}px ${4 * scale}px 0 var(--ink)`,
            textTransform: "none",
          }}
        >
          {displayValue === undefined
            ? player.rating
            : displayValue === null
              ? "—"
              : Number.isInteger(displayValue)
                ? displayValue
                : displayValue.toFixed(1)}
        </span>
      </div>

      {/* POS chip + flag tile, top-right column. Flag emoji sits in a
          dark tile with a hairline border so it reads as a discrete
          chrome element rather than a free-floating glyph; matches v5. */}
      <div
        className="absolute z-[3] flex flex-col items-end"
        style={{ right: frame + 8 * scale, top: 30 * scale, gap: 5 * scale }}
      >
        <span
          className="mono"
          style={{
            fontSize: 9.5 * scale,
            fontWeight: 800,
            letterSpacing: "0.08em",
            background: "var(--paper)",
            color: "var(--ink)",
            padding: `${3 * scale}px ${6 * scale}px`,
          }}
        >
          {player.subPosition ?? player.position}
        </span>
        <span
          aria-hidden
          style={{
            fontSize: 16 * scale,
            lineHeight: 1,
            padding: `${2 * scale}px ${3 * scale}px`,
            background: "rgba(11,11,12,0.7)",
            border: "1px solid rgba(246,246,238,0.18)",
          }}
        >
          {getFlagEmoji(player.nationalityCode)}
        </span>
      </div>

      {/* Captain — stitched ribbon graphic, rotated -6° so it reads as a
          sewn band over the chrome. Sits to the LEFT of the position
          chip (the chip stays anchored top-right; the ribbon overhangs
          inward). The ribbon is scaled down at sm — at full scale on a
          96-px thumbnail it eats ~30% of the card face, so we drop to
          0.55 of the per-size scale to keep it proportionate. */}
      {isCaptain && (
        <div
          className="absolute z-20"
          style={{
            top: 28 * scale,
            right: 56 * scale,
            transform: "rotate(-6deg)",
          }}
          aria-label="Captain"
        >
          <CaptainRibbon s={size === "sm" ? scale * 0.55 : scale} />
        </div>
      )}

      {/* NAME block — last name + rank-color underline at md+, plus
          a country line beneath when there's no side wordmark to
          carry the country signal (i.e. only at sm where the wordmark
          is off — but at sm we also drop the country line because the
          flag tile + top strip already cover it, and the name block
          needs to stay tight to fit between the rating and the stat
          band). At sm: surname only, no underline. */}
      <div
        className="absolute z-[3]"
        style={{
          left: contentLeft + 8 * scale,
          right: frame + 8 * scale,
          top: size === "sm"
            // sm: surname sits ~24px above the stat band, leaving 4-6px
            // breathing room between the bottom of the rating and the
            // top of the surname.
            ? `calc(100% - ${56 * scale}px)`
            // md+: full name block above the stat band
            : `calc(100% - ${100 * scale}px)`,
        }}
      >
        <div
          className="font-display"
          style={{
            fontSize: size === "sm" ? Math.min(16, 15 * scale) : Math.min(28, 22 * scale),
            lineHeight: 0.9,
            color: "var(--paper)",
            letterSpacing: "0.005em",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {player.shortName}
        </div>
        {/* Underline + country line — md+ only. At sm we keep the name
            tight (just the surname) so the rating + flag carry the
            visual weight above the ability stat band. */}
        {size !== "sm" && (
          <>
            <div
              style={{
                marginTop: 3 * scale,
                height: Math.max(1, 1.5 * scale),
                background: tColor,
                width: "40%",
              }}
            />
            {/* Country line only renders when the wordmark stripe is
                OFF (never at md+ today since hasWordmark is true).
                Future-proof so a "no wordmark" md+ variant still has a
                country fallback. The Player type doesn't carry club
                data at WC time so we don't substitute a club name. */}
            {!hasWordmark && (
              <div
                className="mono"
                style={{
                  fontSize: 8 * scale,
                  fontWeight: 600,
                  color: "rgba(246,246,238,0.7)",
                  letterSpacing: "0.16em",
                  marginTop: 4 * scale,
                  textTransform: "uppercase",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {player.nationality}
              </div>
            )}
          </>
        )}
      </div>

      {/* BOTTOM STAT BAND — tier-tinted, ink text. The strongest signal
          on the card and the move that gives it the diecut/scoreboard
          identity. Hidden at sm where the type would compress below
          legibility. */}
      {showStats && (
        <div
          className="absolute z-10 grid grid-cols-6"
          style={{
            left: frame,
            right: frame,
            bottom: frame,
            height: 30 * scale,
            background: tColor,
            color: "var(--ink)",
          }}
        >
          {getStatDisplay(player).map((stat, i) => (
            <div
              key={stat.label}
              className="flex flex-col items-center justify-center"
              style={{
                borderRight: i < 5 ? "1px solid rgba(11,11,12,0.18)" : "none",
                padding: `${2 * scale}px 0`,
              }}
              title={stat.fullName}
            >
              <span
                className="mono"
                style={{
                  fontSize: 7.5 * scale,
                  fontWeight: 800,
                  letterSpacing: "0.04em",
                }}
              >
                {stat.label}
              </span>
              <span
                className="font-display tab"
                style={{
                  fontSize: 14 * scale,
                  lineHeight: 0.95,
                  marginTop: 1 * scale,
                  textTransform: "none",
                }}
              >
                {stat.value}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* LISTED — thin diagonal banner cutting end-to-end across the
          bottom-right corner, both ends clipped/folded by the card's
          right + bottom edges (matches the Messi mock the user
          referenced — clean banner, not a corner badge). The strip
          is intentionally LONG (extends past both right and bottom
          edges) so the visible chord reads as a continuous flow
          rather than a stuck-on chip. Vertical padding is minimal so
          the price has minimal halo above/below. */}
      {showPrice && price !== undefined && (() => {
        const isMini = size === "sm"
        const stripFont = (isMini ? 11 : 14) * scale
        // Top padding > bottom padding because Anton (display font)
        // sits a hair high in its line box — equal padding looked
        // bottom-heavy on screen.
        const stripPadTop = (isMini ? 2.25 : 3.25) * scale
        const stripPadBottom = (isMini ? 1.25 : 2) * scale
        // After rotation the visible chord's midpoint sits a few px
        // LEFT of the strip's geometric centre. Adding right-side
        // padding nudges the centred text leftward into the visible
        // midpoint so the price reads on-axis with the corner.
        const stripPadRight = (isMini ? 16 : 26) * scale
        // Explicit width — controls how far the banner extends past
        // each card edge. Long enough to guarantee both ends fold.
        const stripWidth = (isMini ? 140 : 220) * scale
        const stripRight = (isMini ? -46 : -72) * scale
        const stripBottom = (isMini ? 18 : 28) * scale
        const stripShadow = (isMini ? 1.5 : 2) * scale
        const label = isMini
          ? `LISTED · $${price.toFixed(0)}`
          : `LISTED · $${price.toFixed(2)}`
        return (
          <div
            className="absolute z-[25] pointer-events-none flex items-center justify-center"
            style={{
              bottom: stripBottom,
              right: stripRight,
              width: stripWidth,
              paddingTop: stripPadTop,
              paddingBottom: stripPadBottom,
              paddingRight: stripPadRight,
              background: "var(--signal)",
              color: "var(--ink)",
              transform: "rotate(-32deg)",
              boxShadow: `${stripShadow}px ${stripShadow}px 0 var(--ink)`,
            }}
          >
            <span
              className="font-display tab"
              style={{
                fontSize: stripFont,
                letterSpacing: "0.04em",
                textTransform: "none",
                whiteSpace: "nowrap",
                lineHeight: 1,
                fontWeight: 800,
              }}
            >
              {label}
            </span>
          </div>
        )
      })()}

      {/* LOCKED / INJURED / SOLD — full-card dim + rotated stamp
          centre-card. Stamp colour signals the state (LOCKED blue,
          INJURED amber, SOLD danger-red). Renders ABOVE the foil and
          frame so a World Class card can't shimmer through a stamp. */}
      {stamp && (
        <>
          <div
            aria-hidden
            className="absolute pointer-events-none z-[28]"
            style={{
              inset: frame,
              background: "rgba(11,11,12,0.55)",
            }}
          />
          <div
            className="absolute z-[29] text-center pointer-events-none"
            style={{
              top: "40%",
              left: "50%",
              transform: "translate(-50%, -50%) rotate(-8deg)",
              background: stamp.color,
              color: "var(--ink)",
              padding: `${6 * scale}px ${14 * scale}px`,
              border: `${2 * scale}px solid var(--ink)`,
              boxShadow: `${3 * scale}px ${3 * scale}px 0 var(--ink)`,
              minWidth: 100 * scale,
            }}
          >
            <div
              className="font-display"
              style={{ fontSize: 22 * scale, lineHeight: 1, letterSpacing: "0.005em" }}
            >
              {stamp.label}
            </div>
            <div
              className="mono"
              style={{
                fontSize: 8.5 * scale,
                fontWeight: 800,
                letterSpacing: "0.12em",
                marginTop: 2 * scale,
              }}
            >
              {stamp.sub}
            </div>
          </div>
        </>
      )}

      {/* Hover sheen — quiet hint for clickable cards. */}
      <div className="absolute inset-0 bg-white/0 group-hover:bg-white/5 transition-colors duration-150 pointer-events-none" />

      {/* Silence unused-prop lints: card is accepted for future per-mint
          rendering (mint-number ribbons, acquired timestamps) — surfaced
          via the top strip's `№ XXXX` cert string above. */}
      {card ? null : null}
    </Tag>
  )
}
