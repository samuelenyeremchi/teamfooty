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
//   practice  — Pre-WC practice tournament era. Uses /brand/practice_pack.png.
//               Default for free starter pack claims until WC kickoff.
//   newsprint — Season Zero free starter pack (auto-opens 2h after
//               claim) once WC '26 begins. Uses /brand/cream_pack.png.
//   knockout  — post-group-stage drop (TODO: needs its own pre-rendered
//               PNG; until then the variant just falls back to the
//               newsprint asset).
//   gold      — WC winners reward pack. Single design across every
//               winner tier (WINNER / 2-3 / 4-10 / TOP 1% / TOP 10%);
//               tier is communicated via a badge overlay rendered by
//               the consumer (see ClaimPack). Uses
//               /brand/gold_pack.png.
//
// Default variant for free pack claims is controlled by the
// `NEXT_PUBLIC_PACK_VARIANT` env var so the operator can flip from
// practice → newsprint on the WC kickoff date without code edits.
// Set to "newsprint" in Vercel env on or before June 11, 2026.

import { cn } from "@/lib/utils"

export type PackVariant = "practice" | "newsprint" | "knockout" | "gold" | "clear"

interface PackMockupProps {
  /** When omitted, falls back to the default variant from
   *  NEXT_PUBLIC_PACK_VARIANT (or "practice" pre-WC). Set explicitly
   *  for non-claim surfaces (gold for winners' rewards, etc.). */
  variant?: PackVariant
  /** Width class (or any sizing utility). Defaults to w-72. */
  className?: string
}

const VARIANT_SRC: Record<PackVariant, string> = {
  practice: "/brand/practice_pack.png",
  newsprint: "/brand/cream_pack.png",
  // Knockout image not yet authored — re-use newsprint until claude-
  // design ships the violet variant. When that asset lands, swap to
  // /brand/purple_pack.png (or whatever name lands in public/brand).
  knockout: "/brand/cream_pack.png",
  gold: "/brand/gold_pack.png",
  // Blank silhouette — used by the /shop "coming soon" locked
  // sections (Europe Booster, Transfer Booster) so unreleased
  // products read as generic pack-shaped slots without committing
  // to a final design direction.
  clear: "/brand/clear_pack.png",
}

const VARIANT_ALT: Record<PackVariant, string> = {
  practice: "WC '26 practice pack — 11 player cards",
  newsprint: "Season Zero starter pack — 11 player cards",
  knockout: "Knockout drop pack — 11 player cards",
  gold: "WC winners pack — sealed until next season's kickoff",
  clear: "Coming-soon pack — design TBA",
}

/** Default pack variant for free pack claims. Operator-controlled via
 *  NEXT_PUBLIC_PACK_VARIANT — set "practice" pre-WC, "newsprint" once
 *  the tournament opens on June 11, 2026. Anything else falls back
 *  to practice. */
export function getDefaultPackVariant(): PackVariant {
  const env = process.env.NEXT_PUBLIC_PACK_VARIANT
  if (env === "newsprint" || env === "knockout" || env === "gold") return env
  return "practice"
}

export function PackMockup({ variant, className }: PackMockupProps) {
  const v = variant ?? getDefaultPackVariant()
  return (
    <img
      src={VARIANT_SRC[v]}
      alt={VARIANT_ALT[v]}
      draggable={false}
      className={cn("block max-w-full h-auto select-none", className ?? "w-72")}
    />
  )
}
