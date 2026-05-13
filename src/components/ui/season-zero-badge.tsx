// $TF rewards-pool disclosure pip.
//
// Sits next to a rewards-pool figure so the user has an immediate
// visual cue that the value is in-game currency, not fiat. $TF is
// non-tradable, non-withdrawable, and only spendable in the in-app
// Store — never redeemable for cash through the operator. Users
// realize cash value by selling pack-pulled cards on the secondary
// marketplace.
//
// Tone is intentionally subtle (muted track + thin border) — the goal
// is reassurance / clarification, not a warning. The full economy
// explanation lives on /how-to-play.
//
// Component name kept as `SeasonZeroBadge` for import compatibility
// across surfaces that already mount it; the label + tooltip carry
// the new framing. Will rename in a follow-up sweep.
//
// Variants:
//   * default (size="sm") — eyebrow, sits inline next to "Rewards Pool"
//   * compact (size="xs") — single token for tight scoreboard rows

import { cn } from "@/lib/utils"

interface SeasonZeroBadgeProps {
  /** Display variant. xs for inside tight stat tiles, sm for headers. */
  size?: "xs" | "sm"
  /** Custom label override. Defaults to "$TF · IN-GAME". */
  label?: string
  className?: string
}

export function SeasonZeroBadge({
  size = "sm",
  label = "$TF · IN-GAME",
  className,
}: SeasonZeroBadgeProps) {
  return (
    <span
      title="$TF is in-game currency (777 $TF = $1 store credit). Spendable on packs, Forge tickets, and tournament entries. Not redeemable for cash — you realize cash value by selling cards on the marketplace."
      className={cn(
        "mono uppercase tracking-[0.12em] border border-border-subtle rounded-sm",
        "text-text-quaternary bg-surface-elevated/50",
        size === "xs"
          ? "text-[8px] px-1 py-[1px]"
          : "text-[9px] px-1.5 py-0.5",
        className,
      )}
    >
      {label}
    </span>
  )
}
