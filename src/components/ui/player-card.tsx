"use client"

import { useEffect, useRef, useState } from "react"
import { Player, PlayerCard as PlayerCardType, PlayerRank, RANK_LABELS, getStatDisplay } from "@/types"
import { cn } from "@/lib/utils"
import { getNationGradient } from "@/lib/nation-colors"

// v3 STADIUM card chrome — brutalist sportswear × broadcast scoreboard.
// Square corners, thick tier-color frame with corner registration marks,
// big tabular Anton rating, mono position chip, halftone overlay, and a
// tier-tinted bottom stat band (ink-on-acid). Shape preserved (63:88)
// and props unchanged so every caller in the app keeps working.

function rankColor(rank: PlayerRank): string {
  switch (rank) {
    case "world-class":  return "var(--rank-worldclass)"
    case "elite":        return "var(--rank-elite)"
    case "first-team":   return "var(--rank-firstteam)"
    case "squad-player": return "var(--rank-squad)"
    default:             return "var(--text-muted)"
  }
}

// One-letter tier badge in the top strip — T1 / T2 / T3 / T4. Reads as a
// graded-card cert at a glance without spelling out "world class" twice.
function tierLetter(rank: PlayerRank): string {
  return ({ "world-class": "T1", "elite": "T2", "first-team": "T3", "squad-player": "T4" } as const)[rank]
}

// Foil treatment per rank. Keeps the rank differentiation visual, not
// just chromatic.
function rankFinishClass(rank: PlayerRank): string | null {
  switch (rank) {
    case "world-class":  return "card-foil-worldclass"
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
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    if (typeof window === "undefined") return
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    setReduced(mq.matches)
    const onChange = () => setReduced(mq.matches)
    mq.addEventListener?.("change", onChange)
    return () => mq.removeEventListener?.("change", onChange)
  }, [])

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
}: PlayerCardProps) {
  const nation = getNationGradient(player.nationalityCode)
  const rank = player.rank
  const finish = rankFinishClass(rank)
  const tColor = rankColor(rank)
  const scale = SIZE_SCALE[size]
  const showStats = size !== "sm"
  const isWC = rank === "world-class"
  // Tilt + foil parallax. Returns identity values when disabled or when
  // the user prefers reduced motion — handlers stay attached but the
  // applied transform is rotateX(0) rotateY(0) so the card just sits.
  const tilt = useTilt(tiltable, rank)
  const foilOpacity = TILT_INTENSITY[rank].foilOpacity

  // Frame thickness scales with card size; thicker on lg/xl so the
  // sticker/diecut feel holds, thinner on sm so the rating still has
  // room to breathe.
  const frame = Math.max(2, Math.round(2.5 * scale))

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
      ref={tilt.ref as React.RefObject<HTMLButtonElement & HTMLDivElement>}
      onMouseMove={tiltable ? tilt.onMouseMove : undefined}
      onMouseLeave={tiltable ? tilt.onMouseLeave : undefined}
      style={{
        animationDelay: `${animationDelay}ms`,
        // perspective + rotation only when tiltable; identity transform
        // otherwise so we don't pay the GPU cost on catalogue cards.
        ...(tiltable
          ? {
              transform: `perspective(900px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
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
      {/* Bg plate — ink black with subtle nation tint visible only at
          the top so the rating is not fighting a saturated wash. */}
      <div
        className="absolute inset-0"
        style={{
          background: `
            radial-gradient(110% 50% at 50% 0%, ${nation.from}55 0%, transparent 60%),
            linear-gradient(180deg, #131315 0%, #0b0b0c 60%)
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

      {/* Halftone dot grid overlay on the card chrome. */}
      <div
        className="tex-halftone absolute pointer-events-none"
        style={{ inset: frame, opacity: 0.55, mixBlendMode: "screen" }}
        aria-hidden
      />

      {/* Rank-specific finish overlay (kept from v2 — World Class foil
          adds the iridescent sheen the Stadium prototype calls a "WC
          sweep"). */}
      {finish && <div className={cn("absolute inset-0 pointer-events-none", finish)} aria-hidden />}

      {/* World Class diagonal foil sweep — only on the highest tier. */}
      {isWC && (
        <div
          className="absolute pointer-events-none"
          style={{
            inset: frame,
            background: "linear-gradient(115deg, transparent 35%, rgba(241,196,15,0.18) 50%, transparent 65%)",
            mixBlendMode: "screen",
          }}
          aria-hidden
        />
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
            background: `radial-gradient(circle at ${tilt.px}% ${tilt.py}%, rgba(255,255,255,${foilOpacity}) 0%, transparent 45%)`,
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

      {/* Corner registration marks — sportswear/print signature. */}
      {([
        ["tl", { left: frame + 4 * scale, top: frame + 4 * scale }],
        ["tr", { right: frame + 4 * scale, top: frame + 4 * scale }],
        ["bl", { left: frame + 4 * scale, bottom: frame + 36 * scale }],
        ["br", { right: frame + 4 * scale, bottom: frame + 36 * scale }],
      ] as const).map(([k, pos]) => (
        <svg
          key={k}
          aria-hidden
          className="absolute z-10 pointer-events-none"
          style={{ ...pos, width: 10 * scale, height: 10 * scale }}
          viewBox="0 0 14 14"
        >
          <path d="M0 7 H14 M7 0 V14" stroke={tColor} strokeWidth="0.7" />
          <circle cx="7" cy="7" r="2.5" fill="none" stroke={tColor} strokeWidth="0.7" />
        </svg>
      ))}

      {/* TOP STRIP — tier letter chip + RANK label + mint cert. */}
      <div
        className="absolute z-10 flex items-center justify-between"
        style={{
          top: frame,
          left: frame,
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
            {tierLetter(rank)}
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
        <span
          className="mono tab"
          style={{ fontSize: 7.5 * scale, color: "rgba(246,246,238,0.65)", letterSpacing: "0.08em" }}
        >
          {mintLabel}
        </span>
      </div>

      {/* GIANT RATING — Anton tabular with offset shadow. Sized to
          ~30% of card width via fontSize 56*scale; far smaller than the
          prototype's 130*scale, but still the dominant element. */}
      <div
        className="absolute z-[3]"
        style={{ left: frame + 8 * scale, top: 32 * scale }}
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
            textShadow: `${1.5 * scale}px ${1.5 * scale}px 0 ${tColor}, ${3 * scale}px ${3 * scale}px 0 var(--ink)`,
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

      {/* POS chip + flag, top-right column. */}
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
          {player.position}
        </span>
        <span style={{ fontSize: 16 * scale, lineHeight: 1 }} aria-hidden>
          {getFlagEmoji(player.nationalityCode)}
        </span>
      </div>

      {/* Captain stamp — rotated yellow square with hard ink shadow.
          Displaces the position chip slightly when both render; chip
          stays beneath. Same idea as the prototype but smaller so the
          rating remains the hero. */}
      {isCaptain && (
        <div
          className="absolute z-20 flex items-center justify-center"
          style={{
            top: 30 * scale,
            right: 8 * scale,
            width: 22 * scale,
            height: 22 * scale,
            background: "#f1c40f",
            color: "var(--ink)",
            fontFamily: "var(--font-mono-text), ui-monospace, monospace",
            fontWeight: 800,
            fontSize: 13 * scale,
            transform: "rotate(8deg)",
            boxShadow: `${2 * scale}px ${2 * scale}px 0 var(--ink)`,
          }}
          aria-label="Captain"
        >
          C
        </div>
      )}

      {/* NAME block — last name, tier-color underline, nation · club. */}
      <div
        className="absolute z-[3]"
        style={{
          left: frame + 8 * scale,
          right: frame + 8 * scale,
          top: showStats ? `calc(100% - ${100 * scale}px)` : `calc(100% - ${50 * scale}px)`,
        }}
      >
        <div
          className="font-display"
          style={{
            fontSize: Math.min(28, 22 * scale),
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
        <div
          style={{
            marginTop: 3 * scale,
            height: Math.max(1, 1.5 * scale),
            background: tColor,
            width: "32%",
          }}
        />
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

      {/* Price overlay — overrides the bottom band when the card is a
          marketplace listing. Acid lime + ink text matches the rest of
          the new system. */}
      {showPrice && price !== undefined && (
        <div
          className="absolute z-20 text-center"
          style={{
            left: frame,
            right: frame,
            bottom: frame,
            background: "var(--signal)",
            padding: `${5 * scale}px`,
          }}
        >
          <span
            className="mono tab"
            style={{
              fontSize: 11 * scale,
              fontWeight: 800,
              color: "var(--ink)",
              letterSpacing: "0.04em",
            }}
          >
            ${price.toFixed(2)}
          </span>
        </div>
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
