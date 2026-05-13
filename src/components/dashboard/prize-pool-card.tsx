"use client"

// Rewards Pool disclosure card. Sits below Quick Actions in the
// right rail so the contribution disclosure is adjacent to the
// actions that fund it (browse / barter / forge).
//
// Pool denominated in $TF (closed-loop in-game currency). Distributed
// to top finishers at season-end as $TF + exclusive non-tradable
// cards — never as cash. Component name kept as `PrizePoolCard` for
// import compatibility; will rename in a follow-up sweep.

import { TF_PER_USD, formatTf } from "@/lib/tf-display"
import { SeasonZeroBadge } from "@/components/ui/season-zero-badge"

export function PrizePoolCard({ prizePool }: { prizePool: number | string }) {
  // `prizePool` arrives as a USD accrual (5% of marketplace fees). We
  // multiply by 777 to display in $TF — the unit users actually
  // receive at season-end.
  const tfAmount = Math.floor((Number(prizePool) || 0) * TF_PER_USD)

  return (
    <section
      className="rounded-lg border border-border-subtle p-5 flex flex-col"
      style={{ background: "linear-gradient(180deg, var(--surface-raised) 0%, var(--surface-elevated) 100%)" }}
    >
      <div className="eyebrow eyebrow-acid">Rewards Pool</div>
      <div className="serif tab text-[44px] leading-none mt-2 text-text-primary">
        {formatTf(tfAmount, { compact: true })}
      </div>
      <div className="mt-2">
        <SeasonZeroBadge size="xs" />
      </div>
      <p className="text-[14px] text-muted mt-2.5 leading-snug">
        5% of every marketplace trade converts to $TF at the 777:1 rate and feeds the pool. Top finishers split it at season-end, plus Forge tickets and packs.
      </p>
      <div className="mt-4 pt-4 border-t border-border-subtle">
        <div className="flex justify-between items-baseline">
          <span className="text-[12px] text-muted">Your contribution</span>
          <span className="mono tab text-[14px] text-text-primary">0 $TF</span>
        </div>
        <div className="flex justify-between items-baseline mt-2.5">
          <span className="text-[12px] text-muted">Top 10%</span>
          <span className="mono tab text-[14px] text-primary">$TF + tickets + packs</span>
        </div>
      </div>
    </section>
  )
}
