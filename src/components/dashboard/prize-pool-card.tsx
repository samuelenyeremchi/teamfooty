"use client"

// Prize Pool disclosure card. Sits below Quick Actions in the right
// rail so the contribution disclosure is adjacent to the actions
// that fund it (browse / barter / forge).
//
// Season Zero (WC2026) ships in cards-only — the $ figure is a
// preview. The contribution + tier rows render the same in both
// authenticated and anonymous views; data hooks live up the tree
// (the parent passes `prizePool` from usePrizePool).

import { formatCurrency } from "@/lib/utils"
import { SeasonZeroBadge } from "@/components/ui/season-zero-badge"

export function PrizePoolCard({ prizePool }: { prizePool: number | string }) {
  return (
    <section
      className="rounded-lg border border-border-subtle p-5 flex flex-col"
      style={{ background: "linear-gradient(180deg, var(--surface-raised) 0%, var(--surface-elevated) 100%)" }}
    >
      <div className="flex items-center gap-2">
        <div className="eyebrow eyebrow-acid">Prize Pool</div>
        <SeasonZeroBadge size="xs" />
      </div>
      <div className="serif tab text-[44px] leading-none mt-2 text-text-primary">
        {formatCurrency(Number(prizePool) || 0)}
      </div>
      <p className="text-[14px] text-muted mt-2.5 leading-snug">
        5% of every trade feeds the pool. S0 pays out in packs + Elite
        cards; cash payouts begin with the 2026/27 club season.
      </p>
      <div className="mt-4 pt-4 border-t border-border-subtle">
        <div className="flex justify-between items-baseline">
          <span className="text-[12px] text-muted">Your contribution</span>
          <span className="mono tab text-[14px] text-text-primary">$0.00</span>
        </div>
        <div className="flex justify-between items-baseline mt-2.5">
          <span className="text-[12px] text-muted">Top 1,000 tier</span>
          <span className="mono tab text-[14px] text-primary">5 Elite cards</span>
        </div>
        <div className="flex justify-between items-baseline mt-2.5">
          <span className="text-[12px] text-muted">Winner tier</span>
          <span className="text-[14px] text-text-primary">1-of-1 Elite card</span>
        </div>
      </div>
    </section>
  )
}
