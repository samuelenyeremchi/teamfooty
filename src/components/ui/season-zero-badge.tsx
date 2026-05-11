// Season-Zero / mock-USDC disclaimer pip.
//
// WC '26 is "Season Zero" — the prize pool value is a PREVIEW of the
// 2026/27 cash-payout mechanic. During WC '26 the pool pays out in
// exclusive packs + Elite cards, not cash. The dollar figures shown
// app-wide are accounting (mock USDC) until S26/27.
//
// This badge sits next to a prize-pool figure so the user has an
// immediate visual cue that the $ value isn't a withdrawable balance.
// Tone is intentionally subtle (muted track + thin border) — we don't
// want to scream MOCK in the middle of every UI, just nudge the
// reader to the disclosure below.
//
// Variants:
//   * default (size="sm")  — eyebrow-ish, sits inline next to "Prize Pool"
//   * compact (size="xs")  — single token, used in tight scoreboard rows

import { cn } from "@/lib/utils"

interface SeasonZeroBadgeProps {
  /** Display variant. xs for inside tight stat tiles, sm for headers. */
  size?: "xs" | "sm"
  /** Custom label override. Defaults to "S0 · MOCK USDC". */
  label?: string
  className?: string
}

export function SeasonZeroBadge({
  size = "sm",
  label = "S0 · MOCK USDC",
  className,
}: SeasonZeroBadgeProps) {
  return (
    <span
      title="Season Zero — WC '26 pays out in exclusive packs + Elite cards, not cash. Cash payouts start with the 2026/27 club season."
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
