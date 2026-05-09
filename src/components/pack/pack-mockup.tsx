"use client"

// Pack mockup — composited from claude-design's "Pack Designs" v2.
//
// Three layers stacked at the same square aspect:
//   1. .pack-photo  — pack-blank.png (the foil/paper texture base, supplies
//                     wrinkles, highlights, edge curl). z=1.
//   2. .pack-art    — colored fill masked to the pack silhouette via
//                     pack-mask-loose.png; rendered with mix-blend-mode
//                     multiply so the photo's wrinkles + shadows tint the
//                     artwork naturally. Variant-specific gradients +
//                     decorations live here. z=2.
//   3. .pack-layout — copy + silhouette, padding inset 19% / 14% / 19%
//                     keeps everything inside the wrapper bounds. z=4.
//
// Variants:
//   newsprint — off-white paper stock, ghosted "26" numeral, dark ink.
//               The Season Zero starter pack (free claim).
//   knockout  — violet gradient, diagonal weave, outlined "11" numeral.
//               The post-group-stage knockout drop reward.
//
// Both use the same layout structure; only colors + decorations differ.

import { cn } from "@/lib/utils"

export type PackVariant = "newsprint" | "knockout"

interface PackMockupProps {
  variant?: PackVariant
  /** Optional class for the outer square (sizes the pack). Defaults to w-72. */
  className?: string
}

const TOP_LABEL = "TEAMFOOTY · WORLD CUP '26"
const BOTTOM_LABEL = "11-CARD STARTER"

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
      {/* Pack-art layer — colored fill clipped to the pack silhouette,
          multiplied with the photo below so wrinkles read through. */}
      <div
        className="absolute inset-0 overflow-hidden"
        style={{
          WebkitMaskImage: "url('/brand/pack-mask-loose.png')",
          maskImage: "url('/brand/pack-mask-loose.png')",
          WebkitMaskSize: "contain",
          maskSize: "contain",
          WebkitMaskPosition: "center",
          maskPosition: "center",
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          mixBlendMode: "multiply",
          zIndex: 2,
          background: isNewsprint
            ? "#f5f1e6"
            : "radial-gradient(ellipse at 70% 20%, rgba(192,132,252,0.55), transparent 55%), radial-gradient(ellipse at 20% 90%, rgba(124,58,237,0.55), transparent 60%), linear-gradient(180deg, #1a112e 0%, #0c0a14 100%)",
        }}
      >
        {/* Variant-specific decorations sit inside .pack-art so they
            inherit the same mask + multiply blend. */}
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
                top: "22%",
                fontFamily: "var(--font-editorial), 'Times New Roman', serif",
                fontStyle: "italic",
                fontSize: "184px",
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
                top: "22%",
                fontFamily: "var(--font-editorial), 'Times New Roman', serif",
                fontStyle: "italic",
                fontSize: "200px",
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

      {/* Pack-photo layer — the foil/paper texture base. */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage: "url('/brand/pack-blank.png')",
          backgroundSize: "contain",
          backgroundPosition: "center",
          backgroundRepeat: "no-repeat",
          zIndex: 1,
        }}
      />

      {/* Layout — copy + silhouette. Padding insets from the square
          edges; matches the wrapper bounds because pack-blank.png is
          centered + contained. */}
      <div
        className="absolute inset-0 grid"
        style={{
          gridTemplateRows: "auto 1fr auto",
          padding: "19% 14% 19%",
          zIndex: 4,
        }}
      >
        {/* Top eyebrow */}
        <div
          className="text-center"
          style={{
            fontFamily: "var(--font-mono-text), ui-monospace, monospace",
            fontSize: "13px",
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
        <div className="flex flex-col items-center text-center" style={{ gap: "4px" }}>
          <div
            style={{
              fontFamily: "var(--font-mono-text), ui-monospace, monospace",
              fontSize: "11px",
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
              fontSize: "56px",
              lineHeight: 0.95,
              letterSpacing: "-0.02em",
              margin: "1px 0 4px",
              color: isNewsprint ? "#0a0c0f" : "#fff",
            }}
          >
            Zero
          </div>
          <div
            style={{
              width: "32px",
              height: "1px",
              margin: "6px 0",
              opacity: isNewsprint ? 0.5 : 1,
              background: isNewsprint ? "#0a0c0f" : "#c084fc",
            }}
          />
          <div
            style={{
              fontFamily: "var(--font-mono-text), ui-monospace, monospace",
              fontSize: "11px",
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
