"use client"

// StatStripCell — the 3-cell metrics strip at the top of the
// marketplace (Season Pool / 24hr Vol / 24hr Sales).
//
// Uniform 2-line layout regardless of label length so "Season Pool"
// and "24hr Vol" don't push the value rows to different baselines.
// The eyebrow row reserves space for two lines via min-h; values are
// pinned to the bottom.

export function StatStripCell({
  label, value, tone,
}: {
  label: string
  value: string
  tone?: "brand"
}) {
  return (
    <div className="bg-surface-raised px-3 py-3 md:px-[18px] md:py-[14px] flex flex-col justify-between min-h-[78px] md:min-h-[88px]">
      <div className="eyebrow text-[9px] leading-tight">{label}</div>
      <div
        className="serif tab text-[18px] md:text-2xl leading-none mt-1.5"
        style={{ color: tone === "brand" ? "var(--brand)" : "var(--text-primary)" }}
      >
        {value}
      </div>
    </div>
  )
}
