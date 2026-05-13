"use client"

import { useEffect, useState } from "react"
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import { formatTf } from "@/lib/tf-display"

// Profile portfolio header.
//
// Mobile (single column, two rows):
//   ┌──────────────┬──────────────┐
//   │ PORTFOLIO    │ CASH         │
//   │ $X           │ $X           │
//   │ cards + cash │ USDC balance │
//   │ [Deposit]    │ [Withdraw]   │
//   └──────────────┴──────────────┘
//   ┌─────────────────────────────┐
//   │ $TF · NNN $TF               │
//   └─────────────────────────────┘
//
// Desktop (single row, three cells inline):
//   PORTFOLIO | CASH | $TF Balance
//   $X        | $X   | NNN $TF
//   sub       | sub  | sub
//   [Dep]     | [Wd] |
//
// Portfolio = floor value of owned cards + cash (the user's total
// withdrawable real-money position). Cash is the USDC trading
// balance specifically. $TF is the closed-loop in-game currency —
// it sits on its own row on mobile so the constrained width doesn't
// cramp the other two cells, and the "777 ≈ $1" footnote lives in
// /rules and /how-to-play, not here. Deposit / Withdraw stay grayed
// roadmap signposts until the cash rails ship.

interface PortfolioData {
  cardsFloor: number
  cash: number
  total: number
}

export function PortfolioBlock() {
  const { userId, tfBalance } = useAppStore()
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
    <div className="mt-3 space-y-4 md:space-y-0 md:grid md:grid-cols-3 md:gap-6 md:items-start">
      {/* Row 1 on mobile, cell 1 on desktop — Portfolio + Cash share
          the top row on mobile so the deposit/withdraw pair stays
          balanced. On desktop they collapse into the three-column
          grid. */}
      <div className="grid grid-cols-2 gap-3 md:contents">
        <PortfolioCell
          label="Portfolio"
          value={data ? formatUsd(data.total) : null}
          sub="cards floor + cash"
          accent
          action={{
            label: "Deposit",
            icon: <ArrowDownToLine className="w-3.5 h-3.5" strokeWidth={2} />,
            disabled: true,
            disabledHint: "Cash deposits ship with Season 26/27",
          }}
        />
        <PortfolioCell
          label="Cash"
          value={data ? formatUsd(data.cash) : null}
          sub="USDC balance"
          align="right"
          action={{
            label: "Withdraw",
            icon: <ArrowUpFromLine className="w-3.5 h-3.5" strokeWidth={2} />,
            disabled: true,
            disabledHint: "Cash withdrawals ship with Season 26/27",
          }}
        />
      </div>

      {/* Row 2 on mobile, cell 3 on desktop. Inline label + value on
          mobile (since the row is full-width and would be awkward as
          a single tall cell); standard label-over-value on desktop
          to match the other two. */}
      <div className="md:contents">
        <div className="md:hidden flex items-baseline justify-between px-1 py-2 border-t border-border-subtle/40 pt-3">
          <span className="mono text-[10px] text-muted tracking-widest uppercase">$TF</span>
          <span className="font-display tab text-xl text-foreground">
            {tfBalance != null ? formatTf(tfBalance) : "—"}
          </span>
        </div>
        <div className="hidden md:flex md:flex-col md:gap-3 md:items-end md:text-right md:min-w-0">
          <div className="min-w-0">
            <p className="mono text-[10px] text-muted tracking-widest uppercase">$TF Balance</p>
            {tfBalance != null ? (
              <p className="font-display tab text-3xl leading-none mt-1 text-foreground truncate">
                {formatTf(tfBalance)}
              </p>
            ) : (
              <p className="font-display tab text-3xl leading-none mt-1 text-muted/50">—</p>
            )}
            <p className="mono text-[9px] text-muted/70 tracking-wider mt-1.5">In-game currency</p>
          </div>
        </div>
      </div>
    </div>
  )
}

function PortfolioCell({
  label, value, sub, accent, align, action,
}: {
  label: string
  value: string | null
  sub: string
  accent?: boolean
  align?: "right"
  action: {
    label: string
    icon: React.ReactNode
    disabled: boolean
    disabledHint?: string
  }
}) {
  const alignment = align === "right" ? "items-end text-right" : ""

  return (
    <div className={cn("flex flex-col gap-3 min-w-0", alignment)}>
      <div className="min-w-0">
        <p className="mono text-[10px] text-muted tracking-widest uppercase truncate">{label}</p>
        {value != null ? (
          <p
            className={cn(
              "font-display tab text-2xl md:text-3xl leading-none mt-1 truncate",
              accent ? "text-primary" : "text-foreground",
            )}
          >
            {value}
          </p>
        ) : (
          <p className="font-display tab text-2xl md:text-3xl leading-none mt-1 text-muted/50">—</p>
        )}
        <p className="mono text-[9px] text-muted/70 tracking-wider mt-1.5 truncate">{sub}</p>
      </div>
      <button
        type="button"
        disabled={action.disabled}
        title={action.disabled ? action.disabledHint : undefined}
        aria-disabled={action.disabled}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition-colors w-fit",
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
