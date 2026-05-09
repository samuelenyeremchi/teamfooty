"use client"

// Pack mockup — pure-CSS recreation of claude-design's "Pack Designs"
// v2. The original design layered a `pack-blank.png` foil texture under
// the colored fill, but the exported asset had a transparency-checker
// pattern baked in (no alpha channel) which looked broken inside the
// app. We get the foil look with pure CSS instead — the mask still
// defines the wrapper shape, and gradients approximate the wrinkle +
// edge-curl highlights.
//
// Layer stack:
//   1. .wrapper-fill — colored fill clipped to the pack silhouette via
//                      pack-mask-loose.png alpha. Variant-specific
//                      gradients + decorations live here.
//   2. .wrinkle-highlights — subtle radial-gradient sheen + edge-curl
//                            shadows, also masked, sitting above the
//                            fill via mix-blend-mode for depth without
//                            tinting the colors.
//   3. .layout — copy + silhouette, padding inset 19% / 14% / 19%
//                keeps everything inside the wrapper bounds.
//
// Variants:
//   newsprint — off-white paper stock, ghosted "26" numeral, dark ink.
//               The Season Zero starter pack (free claim).
//   knockout  — violet gradient, diagonal weave, outlined "11" numeral.
//               The post-group-stage knockout drop reward.

import { cn } from "@/lib/utils"

export type PackVariant = "newsprint" | "knockout"

interface PackMockupProps {
  variant?: PackVariant
  /** Optional class for the outer square (sizes the pack). Defaults to w-72. */
  className?: string
}

const TOP_LABEL = "TEAMFOOTY · WORLD CUP '26"
const BOTTOM_LABEL = "11-CARD STARTER"

const MASK_STYLE = {
  WebkitMaskImage: "url('/brand/pack-mask-loose.png')",
  maskImage: "url('/brand/pack-mask-loose.png')",
  WebkitMaskSize: "contain",
  maskSize: "contain",
  WebkitMaskPosition: "center",
  maskPosition: "center",
  WebkitMaskRepeat: "no-repeat",
  maskRepeat: "no-repeat",
} as const

export function PackMockup({ variant = "newsprint", className }: PackMockupProps) {
  const isNewsprint = variant === "newsprint"

  return (
    <div
      className={cn(
        "relative aspect-square",
        "[isolation:isolate]",
        className ?? "w-72",
      )}
    >
      {/* Wrapper fill — colored base clipped to the pack silhouette. */}
      <div
        className="absolute inset-0"
        style={{
          ...MASK_STYLE,
          zIndex: 1,
          background: isNewsprint
            ? "#f5f1e6"
            : "radial-gradient(ellipse at 70% 20%, rgba(192,132,252,0.55), transparent 55%), radial-gradient(ellipse at 20% 90%, rgba(124,58,237,0.55), transparent 60%), linear-gradient(180deg, #1a112e 0%, #0c0a14 100%)",
        }}
      >
        {/* Variant-specific decorations sit inside the fill so they
            inherit the same mask and don't bleed outside the wrapper. */}
        {isNewsprint ? (
          <>
            {/* Faint print grid */}
            <div
              className="absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(rgba(0,0,0,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(0,0,0,0.045) 1px, transparent 1px)",
                backgroundSize: "32px 32px",
              }}
            />
            {/* Ghosted "26" numeral */}
            <div
              className="absolute inset-x-0 text-center"
              style={{
                top: "30%",
                fontFamily: "var(--font-editorial), 'Times New Roman', serif",
                fontStyle: "italic",
                fontSize: "38%",
                lineHeight: 0.9,
                letterSpacing: "-0.06em",
                color: "rgba(10,12,15,0.07)",
              }}
            >
              26
            </div>
          </>
        ) : (
          <>
            {/* Diagonal weave */}
            <div
              className="absolute inset-0"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(135deg, rgba(255,255,255,0.05) 0 1px, transparent 1px 9px)",
              }}
            />
            {/* Outlined "11" numeral */}
            <div
              className="absolute inset-x-0 text-center"
              style={{
                top: "28%",
                fontFamily: "var(--font-editorial), 'Times New Roman', serif",
                fontStyle: "italic",
                fontSize: "42%",
                lineHeight: 0.9,
                letterSpacing: "-0.06em",
                color: "transparent",
                WebkitTextStroke: "1.2px rgba(192,132,252,0.5)",
              }}
            >
              11
            </div>
          </>
        )}
      </div>

      {/* Foil sheen — wrinkle approximation via radial highlights and a
          soft inner edge shadow. Same mask so it stays inside the bag.
          Multiply for newsprint (darkens highlights into a paper-grain
          look), screen for the dark knockout pack (brightens). */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          ...MASK_STYLE,
          zIndex: 2,
          mixBlendMode: isNewsprint ? "multiply" : "screen",
          background: isNewsprint
            ? `radial-gradient(ellipse at 30% 25%, rgba(255,255,255,0.6), transparent 45%),
               radial-gradient(ellipse at 75% 70%, rgba(0,0,0,0.07), transparent 55%),
               linear-gradient(95deg, transparent 35%, rgba(0,0,0,0.04) 50%, transparent 65%)`
            : `radial-gradient(ellipse at 30% 25%, rgba(255,255,255,0.18), transparent 45%),
               radial-gradient(ellipse at 75% 70%, rgba(255,255,255,0.06), transparent 55%)`,
        }}
      />

      {/* Layout — copy + silhouette. Padding insets from the square
          edges; matches the wrapper bounds because pack-mask-loose.png
          covers the full square minus the natural pack curl. */}
      <div
        className="absolute inset-0 grid"
        style={{
          gridTemplateRows: "auto 1fr auto",
          padding: "13% 16%",
          zIndex: 4,
        }}
      >
        {/* Top eyebrow */}
        <div
          className="text-center whitespace-nowrap"
          style={{
            fontFamily: "var(--font-mono-text), ui-monospace, monospace",
            fontSize: "clamp(8px, 2.6%, 13px)",
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            fontWeight: 600,
            color: isNewsprint ? "#0a0c0f" : "#d8b8ff",
          }}
        >
          {TOP_LABEL}
        </div>

        {/* Silhouette stage */}
        <div className="relative flex items-center justify-center min-h-0">
          <div
            className="w-[52%] h-[86%]"
            style={{
              backgroundImage: "url('/brand/silhouette.png')",
              backgroundPosition: "center",
              backgroundSize: "contain",
              backgroundRepeat: "no-repeat",
              filter: isNewsprint
                ? "brightness(0)"
                : "invert(56%) sepia(89%) saturate(1100%) hue-rotate(240deg) brightness(1) contrast(1)",
              opacity: isNewsprint ? 0.88 : 0.95,
            }}
          />
        </div>

        {/* Bottom block: SEASON / Zero / rule / 11-CARD STARTER */}
        <div
          className="flex flex-col items-center text-center"
          style={{ gap: "1%" }}
        >
          <div
            style={{
              fontFamily: "var(--font-mono-text), ui-monospace, monospace",
              fontSize: "clamp(7px, 2.2%, 11px)",
              letterSpacing: "0.26em",
              textTransform: "uppercase",
              fontWeight: 500,
              color: isNewsprint ? "#3a3f4a" : "#d8b8ff",
            }}
          >
            Season
          </div>
          <div
            style={{
              fontFamily: "var(--font-editorial), 'Times New Roman', serif",
              fontStyle: "italic",
              fontSize: "clamp(28px, 11.5%, 56px)",
              lineHeight: 0.95,
              letterSpacing: "-0.02em",
              margin: "0",
              color: isNewsprint ? "#0a0c0f" : "#fff",
            }}
          >
            Zero
          </div>
          <div
            style={{
              width: "12%",
              maxWidth: "32px",
              height: "1px",
              margin: "1.5% 0",
              opacity: isNewsprint ? 0.5 : 1,
              background: isNewsprint ? "#0a0c0f" : "#c084fc",
            }}
          />
          <div
            className="whitespace-nowrap"
            style={{
              fontFamily: "var(--font-mono-text), ui-monospace, monospace",
              fontSize: "clamp(7px, 2.2%, 11px)",
              letterSpacing: "0.22em",
              textTransform: "uppercase",
              fontWeight: 600,
              color: isNewsprint ? "#3a3f4a" : "#d8b8ff",
            }}
          >
            {BOTTOM_LABEL}
          </div>
        </div>
      </div>
    </div>
  )
}
