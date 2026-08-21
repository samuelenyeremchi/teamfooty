"use client"

// Rewards Pool disclosure card. Sits below Quick Actions in the
// right rail so the contribution disclosure is adjacent to the
// actions that fund it (browse / barter / forge).
//
// Pool denominated in USDG. Distributed
// to top finishers at season-end as USDG + exclusive non-tradable
// cards — never as cash. Component name kept as `PrizePoolCard` for
// import compatibility; will rename in a follow-up sweep.

import { formatUsdg } from "@/lib/utils"

export function PrizePoolCard({ prizePool }: { prizePool: number | string }) {
  // `prizePool` is the pool's USDG accrual. USDG is dollar-pegged, so
  // it renders as-is — no conversion step.
  const poolUsdg = Number(prizePool) || 0

  return (
    <section
      className="rounded-lg border border-border-subtle p-5 flex flex-col"
      style={{ background: "linear-gradient(180deg, var(--surface-raised) 0%, var(--surface-elevated) 100%)" }}
    >
      <div className="eyebrow eyebrow-acid">Rewards Pool</div>
      <div className="serif tab text-[44px] leading-none mt-2 text-text-primary">
        {formatUsdg(poolUsdg, { compact: true })}
      </div>
      <div className="mt-2">
      </div>
      <p className="text-[14px] text-muted mt-2.5 leading-snug">
        90% of every marketplace fee feeds this pool. Top finishers split it at season-end.
      </p>
      <div className="mt-4 pt-4 border-t border-border-subtle">
        <div className="flex justify-between items-baseline">
          <span className="text-[12px] text-muted">Your contribution</span>
          <span className="mono tab text-[14px] text-text-primary">0 USDG</span>
        </div>
        <div className="flex justify-between items-baseline mt-2.5">
          <span className="text-[12px] text-muted">Top 10%</span>
          <span className="mono tab text-[14px] text-primary">Share of pool</span>
        </div>
      </div>
    </section>
  )
}
