"use client"

// Profile Earnings sub-section. Lists every USDG settlement the user
// has received, newest first, grouped by competition.
//
//   SEASON EARNINGS
//   1,412.00 USDG across 6 settlements
//
//   Pep's Madness          Top 3% · #84      450.00 USDG
//   Cristiano's Verdict    Top 8% · #142     249.00 USDG
//   ...
//   SEASON TOTAL                          1,412.00 USDG
//
// The `amountUsdc` field name is historical — settlements are USDG
// now. Renaming it touches the settlement pipeline and the
// prize_distributions schema, so it is left for a dedicated sweep
// rather than smuggled into this one.

import { useEffect, useState } from "react"
import { useAppStore } from "@/lib/store"
import { SettlementDetailModal, type SettlementDetail } from "./settlement-detail-modal"
import { compAccent, DEFAULT_COMP_ID } from "@/lib/competitions-meta"
import { cn } from "@/lib/utils"
import { formatUsdg } from "@/lib/utils"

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

  // Settlements used to arrive in two phases — a group-stage
  // instalment and a final one — because the World Cup paid out twice.
  // A club season settles once, at the end, so the split is gone and
  // every item is listed together, newest first.
  //
  // `phase` survives on historical rows and is still shown per
  // settlement in the detail modal; it just no longer divides the
  // page into a populated block and a permanently empty one captioned
  // "(locked until final settles)".
  const allItems = data?.items ?? []
  const allTotal = (data?.totals.group ?? 0) + (data?.totals.final ?? 0)

  if (!userId) return null

  return (
    <>
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <p className="eyebrow eyebrow-acid">Earnings this season</p>
          <p className="serif tab text-xl text-text-primary">
            {data ? formatUsdg(data.totals.season, { compact: true }) : "0 USDG"}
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
              label="Season payouts"
              items={allItems}
              total={allTotal}
              onSelect={setSelected}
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
                    {item.amountUsdc > 0 ? formatUsdg(item.amountUsdc) : "—"}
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
              {formatUsdg(total, { compact: true })}
            </p>
          </div>
        </>
      )}
    </div>
  )
}
