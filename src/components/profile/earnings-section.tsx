"use client"

// Profile Earnings sub-section. Lists every settlement the user has
// received this season, grouped by stage. Per design spec round 4:
//
// EARNINGS THIS SEASON
// $14.20 test USDC across 6 settlements
//
// Group stage payouts:
//   Vicente's Patience      Top 3% · #84      $4.50
//   Cristiano's Verdict     Top 8% · #142     $2.50
//   ...
// GROUP STAGE TOTAL                          $14.20
//
// Final stage payouts:
//   (locked until final settles)
//
// Each row tappable → opens settlement detail modal.

import { useEffect, useState } from "react"
import { Trophy } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { EmptyState } from "@/components/ui/empty-state"
import { SettlementDetailModal, type SettlementDetail } from "./settlement-detail-modal"
import { cn, formatCurrency } from "@/lib/utils"

interface EarningsResponse {
  items: SettlementDetail[]
  totals: { group: number; final: number; season: number }
}

export function EarningsSection() {
  const { userId } = useAppStore()
  const [data, setData] = useState<EarningsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<SettlementDetail | null>(null)

  useEffect(() => {
    if (!userId) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    fetch(`/api/user-earnings?userId=${userId}`)
      .then((r) => r.json())
      .then((d: EarningsResponse) => {
        if (cancelled) return
        setData(d)
      })
      .catch(() => { if (!cancelled) setData(null) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [userId])

  const groupItems = data?.items.filter((i) => i.phase === "group") ?? []
  const finalItems = data?.items.filter((i) => i.phase === "final") ?? []

  if (!userId) return null

  return (
    <>
      <section className="space-y-4">
        <div>
          <p className="eyebrow eyebrow-acid">Earnings this season</p>
          <p className="font-display text-3xl text-text-primary mt-1.5">
            {data ? formatCurrency(data.totals.season) : "$0.00"}
            <span className="mono text-[10px] text-muted ml-2 tracking-[0.06em]">
              {data ? `across ${data.items.length} settlement${data.items.length === 1 ? "" : "s"}` : ""}
            </span>
          </p>
        </div>

        {loading ? (
          <div className="text-muted text-sm py-4">Loading…</div>
        ) : data && data.items.length === 0 ? (
          <EmptyState
            icon={<Trophy />}
            title="Settlements arrive at end of group stage"
            description="Top 10% of each comp's leaderboard earn test-USDC. Stay above the floor."
            size="sm"
            tone="calm"
          />
        ) : (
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
                <span className={cn(
                  "serif tab text-base shrink-0",
                  item.amountUsdc > 0 ? "text-primary" : "text-muted",
                )}>
                  {item.amountUsdc > 0 ? formatCurrency(item.amountUsdc) : "—"}
                </span>
              </button>
            )
          })}
          <div className="px-4 py-2.5 bg-surface-raised flex items-baseline justify-between">
            <p className="mono uppercase text-[10px] text-text-secondary tracking-[0.14em] font-semibold">
              {label.replace(" payouts", " total")}
            </p>
            <p className="serif tab text-text-primary">
              {formatCurrency(total)}
            </p>
          </div>
        </>
      )}
    </div>
  )
}
