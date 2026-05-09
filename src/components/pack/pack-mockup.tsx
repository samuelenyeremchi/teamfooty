"use client"

// Pack mockup — pre-rendered PNG approach.
//
// Earlier attempts at a layered CSS composite (pack-blank.png + masked
// fill + multiply blend + percentage-positioned text) didn't survive
// real responsive sizing — the supplied pack-blank.png had the
// transparency-checker pattern baked in (no alpha) which the multiply
// blend turned into a grey halo around the wrapper. Now we just embed
// the finished design as a single transparent PNG and let Framer
// animate the whole thing as one element.
//
// The image was authored in claude-design with all decoration baked in
// (foil texture, ghosted "26", silhouette, italic-serif "Zero" lockup,
// printed top + bottom labels). Transparent background so it drops
// straight onto whatever scrim the pack-opening flow renders behind it.
//
// Variants:
//   newsprint — Season Zero free starter pack (auto-opens 2h after
//               claim). Uses /brand/cream_pack.png.
//   knockout  — post-group-stage drop (TODO: needs its own pre-rendered
//               PNG; until then the variant just falls back to the
//               newsprint asset).
//   gold      — WC winners reward pack. Single design across every
//               winner tier (WINNER / 2-3 / 4-10 / TOP 1% / TOP 10%);
//               tier is communicated via a badge overlay rendered by
//               the consumer (see ClaimPack). Uses
//               /brand/gold_pack.png.

import { cn } from "@/lib/utils"

export type PackVariant = "newsprint" | "knockout" | "gold"

interface PackMockupProps {
  variant?: PackVariant
  /** Width class (or any sizing utility). Defaults to w-72. */
  className?: string
}

const VARIANT_SRC: Record<PackVariant, string> = {
  newsprint: "/brand/cream_pack.png",
  // Knockout image not yet authored — re-use newsprint until claude-
  // design ships the violet variant. When that asset lands, swap to
  // /brand/purple_pack.png (or whatever name lands in public/brand).
  knockout: "/brand/cream_pack.png",
  gold: "/brand/gold_pack.png",
}

const VARIANT_ALT: Record<PackVariant, string> = {
  newsprint: "Season Zero starter pack — 11 player cards",
  knockout: "Knockout drop pack — 11 player cards",
  gold: "WC winners pack — sealed until next season's kickoff",
}

export function PackMockup({ variant = "newsprint", className }: PackMockupProps) {
  return (
    <img
      src={VARIANT_SRC[variant]}
      alt={VARIANT_ALT[variant]}
      draggable={false}
      className={cn("block max-w-full h-auto select-none", className ?? "w-72")}
    />
  )
}
