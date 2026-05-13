"use client"

import { useEffect, useState } from "react"
import { useAppStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import { formatTf } from "@/lib/tf-display"

// Profile header pair: Card Portfolio (USD) + $TF Balance.
//
// One row. Card Portfolio anchored left = floor value of owned cards
// at marketplace prices (real money — this is the cash-exit path
// when users list cards for sale). $TF anchored right = in-game
// currency earned through gameplay (closed-loop, not redeemable for
// fiat through the operator).
//
// Two separate ledgers shown side by side because they are legally
// distinct: card value is property the user owns and can sell;
// $TF is store credit that lives inside the game. Combining them
// into a single "Portfolio Total" would muddle the regulatory
// framing we're explicitly relying on.
//
// No Deposit/Withdraw buttons. Those imply an operator-mediated
// cash rail that doesn't exist in the pivoted model — cash exit is
// user-to-user via the marketplace, surfaced inside the marketplace
// UI itself rather than here.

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
    <div className="mt-3 flex items-start justify-between gap-6">
      <PortfolioCell
        label="Card Portfolio"
        value={data ? formatUsd(data.cardsFloor) : null}
        sub="Floor value of owned cards"
        accent
      />
      <PortfolioCell
        label="$TF Balance"
        value={tfBalance != null ? formatTf(tfBalance) : null}
        sub="In-game currency · 777 $TF ≈ $1 store"
        align="right"
      />
    </div>
  )
}

function PortfolioCell({
  label, value, sub, accent, align,
}: {
  label: string
  value: string | null
  sub: string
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
    </div>
  )
}

function formatUsd(n: number): string {
  const rounded = Math.round(n * 100) / 100
  if (Number.isInteger(rounded)) return `$${rounded.toLocaleString()}`
  return `$${rounded.toFixed(2)}`
}
