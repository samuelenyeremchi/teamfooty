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
// The image ships as a pre-rendered asset with all decoration baked in
// (foil texture, ghosted "26", silhouette, italic-serif "Zero" lockup,
// printed top + bottom labels). Transparent background so it drops
// straight onto whatever scrim the pack-opening flow renders behind it.
//
// Variants:
//   newsprint — the Starter Pack. Uses /brand/cream_pack.png.
//   booster   — Transfer / UCL boosters. No dedicated asset yet, so it
//               falls back to newsprint; swap the src when one lands.
//   gold      — reward pack for competition finishers. One design
//               across every tier (WINNER / 2-3 / 4-10 / TOP 1% /
//               TOP 10%); the tier is a badge overlay the consumer
//               renders (see ClaimPack).
//   clear     — blank silhouette for a product that isn't purchasable
//               right now (the Transfer Booster outside its Thursday
//               window).
//
// The `practice` and `knockout` variants are gone with the practice
// tournament and the World Cup bracket. `practice` was also the
// DEFAULT, so every Starter Pack in the app was rendering pre-launch
// rehearsal art. So was the `NEXT_PUBLIC_PACK_VARIANT` env var that
// existed to flip between them on a date in June.

import { cn } from "@/lib/utils"

export type PackVariant = "newsprint" | "booster" | "gold" | "clear"

interface PackMockupProps {
  /** Defaults to the Starter Pack's art. Set explicitly for anything
   *  else (gold for rewards, clear for a locked product). */
  variant?: PackVariant
  /** Width class (or any sizing utility). Defaults to w-72. */
  className?: string
}

const VARIANT_SRC: Record<PackVariant, string> = {
  newsprint: "/brand/cream_pack.png",
  // No booster asset authored yet — newsprint stands in. Swap when one
  // lands; the variant exists so the call sites don't have to change
  // twice.
  booster: "/brand/cream_pack.png",
  gold: "/brand/gold_pack.png",
  // Blank silhouette, for a product that exists but can't be bought
  // right now.
  clear: "/brand/clear_pack.png",
}

const VARIANT_ALT: Record<PackVariant, string> = {
  newsprint: "Starter Pack — 11 player cards",
  booster: "Booster pack",
  gold: "Reward pack — sealed until season end",
  clear: "Pack art placeholder",
}

/** The Starter Pack's art, and the fallback for any call site that
 *  doesn't name a variant. */
export function getDefaultPackVariant(): PackVariant {
  return "newsprint"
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
