"use client"

// Cards-tab wallet strip: Card Portfolio (cards floor) + Cash (USDC
// trading balance) side-by-side, with grayed Deposit/Withdraw
// buttons under each. The two together represent the user's
// real-money asset position on the platform — what they could
// actually liquidate if they sold their cards on the marketplace
// and pulled the cash out.
//
// Lives on /cards (post-IA-pivot) instead of /profile. $TF balance
// is shown separately on /profile because $TF is a different
// ledger (closed-loop in-game currency, not real-money) and
// muddling them at the layout level would muddle the regulatory
// framing.
//
// Mobile: two columns, action button below each cell.
// Desktop: same two columns; gets more horizontal breathing room.

import { useEffect, useState } from "react"
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { cn } from "@/lib/utils"

interface PortfolioData {
  cardsFloor: number
  cash: number
  total: number
}

export function CardWalletBlock() {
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
      .catch(() => { /* non-fatal */ })
    return () => { cancelled = true }
  }, [userId])

  return (
    <div className="grid grid-cols-2 gap-3 md:gap-6">
      <WalletCell
        label="Card Portfolio"
        value={data ? formatUsd(data.cardsFloor) : null}
        sub="Floor value of owned cards"
        accent
        action={{
          label: "Deposit",
          icon: <ArrowDownToLine className="w-3.5 h-3.5" strokeWidth={2} />,
          disabled: true,
          disabledHint: "Cash deposits ship with Season 26/27",
        }}
      />
      <WalletCell
        label="Cash"
        value={data ? formatUsd(data.cash) : null}
        sub="USDC trading balance"
        align="right"
        action={{
          label: "Withdraw",
          icon: <ArrowUpFromLine className="w-3.5 h-3.5" strokeWidth={2} />,
          disabled: true,
          disabledHint: "Cash withdrawals ship with Season 26/27",
        }}
      />
    </div>
  )
}

function WalletCell({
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
