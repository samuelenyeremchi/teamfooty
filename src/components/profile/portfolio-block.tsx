"use client"

import { useEffect, useState } from "react"
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { cn } from "@/lib/utils"

// Portfolio + Cash on the profile.
//
// One row — Portfolio anchored left, Cash flush to the right edge.
// No divider between the two; they read as a header pair, not as a
// 2-cell table. Deposit / Withdraw buttons sit beneath their value
// (greyed during Season 0; they preview the S26/27 cash rail).

interface PortfolioData {
  cardsFloor: number
  cash: number
  total: number
}

export function PortfolioBlock() {
  const { userId } = useAppStore()
  const [data, setData] = useState<PortfolioData | null>(null)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    fetch(`/api/portfolio?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: PortfolioData) => {
        if (!cancelled) setData(d)
      })
      .catch(() => {
        // Non-fatal — block stays at "—" placeholders.
      })
    return () => { cancelled = true }
  }, [userId])

  return (
    <div className="mt-3 flex items-start justify-between gap-6">
      <PortfolioCell
        label="Portfolio"
        value={data ? formatUsd(data.total) : null}
        sub="cards floor + cash"
        action={{
          label: "Deposit",
          icon: <ArrowDownToLine className="w-3.5 h-3.5" strokeWidth={2} />,
          disabled: true,
          disabledHint: "Deposits open in Season 1 (2026/27)",
        }}
        accent
      />
      <PortfolioCell
        label="Cash"
        value={data ? formatUsd(data.cash) : null}
        sub="mock USDC"
        action={{
          label: "Withdraw",
          icon: <ArrowUpFromLine className="w-3.5 h-3.5" strokeWidth={2} />,
          disabled: true,
          disabledHint: "Withdrawals open in Season 1 (2026/27)",
        }}
        align="right"
      />
    </div>
  )
}

function PortfolioCell({
  label, value, sub, action, accent, align,
}: {
  label: string
  value: string | null
  sub: string
  action: {
    label: string
    icon: React.ReactNode
    disabled: boolean
    disabledHint: string
  }
  accent?: boolean
  align?: "right"
}) {
  return (
    <div className={cn("flex flex-col gap-3", align === "right" && "items-end text-right")}>
      <div>
        <p className="mono text-[10px] text-muted tracking-widest uppercase">{label}</p>
        {value != null ? (
          <p className={cn("font-display tab text-2xl md:text-3xl leading-none mt-1", accent ? "text-primary" : "text-foreground")}>
            {value}
          </p>
        ) : (
          <p className="font-display tab text-2xl md:text-3xl leading-none mt-1 text-muted/50">—</p>
        )}
        <p className="mono text-[9px] text-muted/70 tracking-wider mt-1.5">{sub}</p>
      </div>
      <button
        type="button"
        disabled={action.disabled}
        title={action.disabled ? action.disabledHint : undefined}
        aria-disabled={action.disabled}
        className={cn(
          "flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold transition-colors",
          action.disabled
            ? "bg-card-border/40 text-muted/50 cursor-not-allowed"
            : "bg-primary text-primary-foreground hover:bg-brand-emphasis",
        )}
      >
        {action.icon}
        {action.label}
      </button>
    </div>
  )
}

function formatUsd(n: number): string {
  const rounded = Math.round(n * 100) / 100
  if (Number.isInteger(rounded)) return `$${rounded.toLocaleString()}`
  return `$${rounded.toFixed(2)}`
}
