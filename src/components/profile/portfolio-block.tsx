"use client"

import { useEffect, useState } from "react"
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import { formatTf } from "@/lib/tf-display"

// Profile header trio: Card Portfolio · Cash · $TF Balance.
//
// Three legally distinct ledgers, surfaced side by side so users can
// see at a glance how their account adds up:
//
//   1. Card Portfolio  — floor value of owned cards at marketplace
//                        prices. Real money; cash exit happens here
//                        when users list cards for sale.
//   2. Cash             — USDC balance for marketplace trading
//                        (Season Zero is faucet-funded; Season 1+
//                        will accept real USDC deposits). Deposit /
//                        Withdraw buttons stay greyed until the
//                        deposit / withdraw rails ship — they're
//                        roadmap signposts, not interactive yet.
//   3. $TF Balance      — closed-loop in-game currency earned via
//                        gameplay. Spendable on packs / Forge
//                        tickets / tournament entries; never
//                        redeemable for fiat through the operator.
//
// Combining them into a single total would muddle the regulatory
// framing — keep each in its own column.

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
    <div className="mt-3 grid grid-cols-3 items-start gap-3 md:gap-6">
      <PortfolioCell
        label="Card Portfolio"
        value={data ? formatUsd(data.cardsFloor) : null}
        sub="Floor value of owned cards"
        accent
      />
      <PortfolioCell
        label="Cash"
        value={data ? formatUsd(data.cash) : null}
        sub="USDC trading balance"
        align="center"
        action={{
          label: "Deposit",
          icon: <ArrowDownToLine className="w-3.5 h-3.5" strokeWidth={2} />,
          disabled: true,
          disabledHint: "Cash deposits ship with Season 26/27",
        }}
        secondaryAction={{
          label: "Withdraw",
          icon: <ArrowUpFromLine className="w-3.5 h-3.5" strokeWidth={2} />,
          disabled: true,
          disabledHint: "Cash withdrawals ship with Season 26/27",
        }}
      />
      <PortfolioCell
        label="$TF Balance"
        value={tfBalance != null ? formatTf(tfBalance) : null}
        sub="In-game currency · 777 ≈ $1 store"
        align="right"
      />
    </div>
  )
}

function PortfolioCell({
  label, value, sub, accent, align, action, secondaryAction,
}: {
  label: string
  value: string | null
  sub: string
  accent?: boolean
  align?: "right" | "center"
  action?: {
    label: string
    icon: React.ReactNode
    disabled: boolean
    disabledHint?: string
  }
  secondaryAction?: {
    label: string
    icon: React.ReactNode
    disabled: boolean
    disabledHint?: string
  }
}) {
  const alignment =
    align === "right" ? "items-end text-right" :
    align === "center" ? "items-center text-center" :
    ""

  return (
    <div className={cn("flex flex-col gap-3 min-w-0", alignment)}>
      <div className="min-w-0">
        <p className="mono text-[10px] text-muted tracking-widest uppercase truncate">{label}</p>
        {value != null ? (
          <p
            className={cn(
              "font-display tab text-xl md:text-3xl leading-none mt-1 truncate",
              accent ? "text-primary" : "text-foreground",
            )}
          >
            {value}
          </p>
        ) : (
          <p className="font-display tab text-xl md:text-3xl leading-none mt-1 text-muted/50">—</p>
        )}
        <p className="mono text-[9px] text-muted/70 tracking-wider mt-1.5 truncate">{sub}</p>
      </div>
      {(action || secondaryAction) && (
        <div className="flex gap-1.5">
          {action && <ActionButton {...action} />}
          {secondaryAction && <ActionButton {...secondaryAction} />}
        </div>
      )}
    </div>
  )
}

function ActionButton({
  label, icon, disabled, disabledHint,
}: {
  label: string
  icon: React.ReactNode
  disabled: boolean
  disabledHint?: string
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={disabled ? disabledHint : undefined}
      aria-disabled={disabled}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition-colors",
        disabled
          ? "bg-card-border/40 text-muted/50 cursor-not-allowed"
          : "bg-primary text-primary-foreground hover:bg-brand-emphasis",
      )}
    >
      {icon}
      {label}
    </button>
  )
}

function formatUsd(n: number): string {
  const rounded = Math.round(n * 100) / 100
  if (Number.isInteger(rounded)) return `$${rounded.toLocaleString()}`
  return `$${rounded.toFixed(2)}`
}
