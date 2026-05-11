"use client"

// StatStripCell — the 3-cell metrics strip at the top of the
// marketplace (Season Pool / 24hr Vol / 24hr Sales).
//
// Uniform 2-line layout regardless of label length so "Season Pool"
// and "24hr Vol" don't push the value rows to different baselines.
// The eyebrow row reserves space for two lines via min-h; values are
// pinned to the bottom.
//
// Optional `badge` slot renders a small pill under the value — used to
// surface the Season Zero / mock-USDC disclaimer beneath the pool
// number without redesigning the strip. Sits below the value so the
// eyebrow row stays clean and the disclaimer reads as a footnote
// attached to the figure, not a competing label.

import type { ReactNode } from "react"

export function StatStripCell({
  label, value, tone, badge,
}: {
  label: string
  value: string
  tone?: "brand"
  badge?: ReactNode
}) {
  return (
    <div className="bg-surface-raised px-3 py-3 md:px-[18px] md:py-[14px] flex flex-col justify-between min-h-[78px] md:min-h-[88px]">
      <div className="eyebrow text-[9px] leading-tight">{label}</div>
      <div>
        <div
          className="serif tab text-[18px] md:text-2xl leading-none mt-1.5"
          style={{ color: tone === "brand" ? "var(--brand)" : "var(--text-primary)" }}
        >
          {value}
        </div>
        {badge && <div className="mt-1.5">{badge}</div>}
      </div>
    </div>
  )
}
