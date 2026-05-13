"use client"

// Profile Earnings sub-section. Lists every $TF settlement the user
// has received this season, grouped by stage.
//
// EARNINGS THIS SEASON
// 11,029 $TF across 6 settlements
//
// Group stage payouts:
//   Vicente's Patience      Top 3% · #84      3,500 $TF
//   Cristiano's Verdict     Top 8% · #142     1,940 $TF
//   ...
// GROUP STAGE TOTAL                          11,029 $TF
//
// Final stage payouts:
//   (locked until final settles)
//
// Each row tappable → opens settlement detail modal.
//
// The underlying API serves USD-denominated `amountUsdc` field
// because that's what the marketplace fee accrued in; we display
// it in $TF (×777) per the regulatory shield. The "Usdc" suffix
// in field names is legacy and will be renamed in a follow-up.

import { useEffect, useState } from "react"
import { useAppStore } from "@/lib/store"
import { SettlementDetailModal, type SettlementDetail } from "./settlement-detail-modal"
import { compAccent, DEFAULT_COMP_ID } from "@/lib/competitions-meta"
import { cn } from "@/lib/utils"
import { TF_PER_USD, formatTf } from "@/lib/tf-display"

interface EarningsResponse {
  items: SettlementDetail[]
  totals: { group: number; final: number; season: number }
}

export function EarningsSection() {
  const { userId } = useAppStore()
  const [data, setData] = useState<EarningsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  // Track fetch failure separately from null data so the UI can
  // distinguish "no settlements yet" (data exists, items empty) from
  // "couldn't load" (data null + error true). Without this the
  // component used to render the same eyebrow+zero state in both
  // cases, hiding network failures from the user.
  const [error, setError] = useState(false)
  const [selected, setSelected] = useState<SettlementDetail | null>(null)

  useEffect(() => {
    if (!userId) return  // component renders null in this case, loading state irrelevant
    let cancelled = false
    fetch(`/api/user-earnings?userId=${userId}`)
      .then((r) => r.json())
      .then((d: EarningsResponse) => {
        if (cancelled) return
        setData(d)
        setError(false)
      })
      .catch(() => { if (!cancelled) { setData(null); setError(true) } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [userId])

  const groupItems = data?.items.filter((i) => i.phase === "group") ?? []
  const finalItems = data?.items.filter((i) => i.phase === "final") ?? []

  if (!userId) return null

  return (
    <>
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <p className="eyebrow eyebrow-acid">Earnings this season</p>
          <p className="serif tab text-xl text-text-primary">
            {data ? formatTf(Math.floor(data.totals.season * TF_PER_USD), { compact: true }) : "0 $TF"}
          </p>
        </div>

        {loading ? (
          <div className="text-muted text-sm py-2">Loading earnings…</div>
        ) : error ? (
          <div className="bg-state-danger/10 border border-state-danger/20 rounded-md px-3 py-2 text-state-danger text-sm">
            Couldn&apos;t load earnings.{" "}
            <button
              type="button"
              className="underline underline-offset-2 hover:opacity-80"
              onClick={() => window.location.reload()}
            >
              Retry
            </button>
          </div>
        ) : data && data.items.length > 0 && (
          <>
            <StageBlock
              label="Group stage payouts"
              items={groupItems}
              total={data?.totals.group ?? 0}
              onSelect={setSelected}
            />
            <StageBlock
              label="Final stage payouts"
              items={finalItems}
              total={data?.totals.final ?? 0}
              onSelect={setSelected}
              empty="(locked until final settles)"
            />
          </>
        )}
      </section>
      <SettlementDetailModal detail={selected} onClose={() => setSelected(null)} />
    </>
  )
}

function StageBlock({
  label, items, total, onSelect, empty,
}: {
  label: string
  items: SettlementDetail[]
  total: number
  onSelect: (item: SettlementDetail) => void
  empty?: string
}) {
  return (
    <div className="rounded-md border border-border-subtle bg-surface-elevated overflow-hidden">
      <div className="px-4 py-2.5 border-b border-border-subtle/60 bg-surface-raised">
        <p className="mono uppercase text-[10px] text-muted tracking-[0.14em]">{label}</p>
      </div>
      {items.length === 0 ? (
        <div className="px-4 py-4 text-muted text-xs italic">
          {empty || "No payouts yet."}
        </div>
      ) : (
        <>
          {items.map((item) => {
            const topPct = item.totalEntries > 0
              ? Math.max(1, Math.round((item.rank / item.totalEntries) * 100))
              : null
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item)}
                className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-foreground/5 transition-colors border-b border-border-subtle/40 last:border-b-0"
              >
                {/* Per-comp accent dot — visually maps the row to
                    the same comp colour used on the dashboard
                    carousel + settlement modal. */}
                <span
                  aria-hidden
                  className="shrink-0"
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    background: compAccent(item.compId ?? DEFAULT_COMP_ID),
                  }}
                />
                <div className="flex-1 min-w-0">
                  <p className="text-text-primary text-sm font-semibold truncate">
                    {item.compName}
                  </p>
                  <p className="mono text-[10px] text-muted tracking-[0.06em] mt-0.5">
                    #{item.rank.toLocaleString()}
                    {topPct != null && ` · top ${topPct}%`}
                    {" · "}
                    {item.placesPaid > 0 ? `top ${item.placesPaid.toLocaleString()} paid` : "outside paying"}
                  </p>
                </div>
                <span
                  className="font-display tab text-base shrink-0"
                  style={
                    item.amountUsdc > 0
                      ? { color: compAccent(item.compId ?? DEFAULT_COMP_ID) }
                      : undefined
                  }
                >
                  <span className={cn(item.amountUsdc > 0 ? "" : "text-muted")}>
                    {item.amountUsdc > 0 ? formatTf(Math.floor(item.amountUsdc * TF_PER_USD)) : "—"}
                  </span>
                </span>
              </button>
            )
          })}
          <div className="px-4 py-2.5 bg-surface-raised flex items-baseline justify-between">
            <p className="mono uppercase text-[10px] text-text-secondary tracking-[0.14em] font-semibold">
              {label.replace(" payouts", " total")}
            </p>
            <p className="serif tab text-text-primary">
              {formatTf(Math.floor(total * TF_PER_USD), { compact: true })}
            </p>
          </div>
        </>
      )}
    </div>
  )
}
