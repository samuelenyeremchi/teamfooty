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
//   newsprint — Season Zero starter pack (free claim). Uses
//               /brand/pack_cream.png.
//   knockout  — post-group-stage drop (TODO: needs its own pre-rendered
//               PNG; until then the variant just falls back to the
//               newsprint asset).
//   elite     — end-of-tournament reward pack for top finishers
//               (Elite Bundle / Elite Card tiers). Uses
//               /brand/pack_gold.png.

import { cn } from "@/lib/utils"

export type PackVariant = "newsprint" | "knockout" | "elite"

interface PackMockupProps {
  variant?: PackVariant
  /** Width class (or any sizing utility). Defaults to w-72. */
  className?: string
}

const VARIANT_SRC: Record<PackVariant, string> = {
  newsprint: "/brand/pack_cream.png",
  // Knockout image not yet authored — re-use newsprint until claude-
  // design ships the violet variant. When that asset lands, swap to
  // /brand/pack_purple.png (or whatever name lands in public/brand).
  knockout: "/brand/pack_cream.png",
  elite: "/brand/pack_gold.png",
}

const VARIANT_ALT: Record<PackVariant, string> = {
  newsprint: "Season Zero starter pack — 11 player cards",
  knockout: "Knockout drop pack — 11 player cards",
  elite: "Elite winners pack — guaranteed Elite card",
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
