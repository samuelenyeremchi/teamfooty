"use client"

// Cards-tab wallet strip: what the user's cards are worth, and what
// they actually hold.
//
// ── The number this used to show ──
//
// "Cash / USDG balance" rendered `users.balance` — a faucet-funded
// in-app ledger from the pre-USDG design, presented as though it were
// the user's real holdings. It was never spendable and never
// withdrawable; the Deposit and Withdraw buttons under it have always
// been disabled, which is the tell.
//
// It now reads the wallet, the same way the funding step does. That is
// the balance a pack purchase actually spends, so it is the only one
// worth showing.
//
// Points live on /profile, deliberately apart: they are a loyalty
// ledger with no exit, and putting them beside a real balance would
// imply an exchange rate that doesn't exist.
//
// Mobile: two columns, action button below each cell.
// Desktop: same two columns; gets more horizontal breathing room.

import { useEffect, useState } from "react"
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { useChainWallet } from "@/lib/use-chain-wallet"
import { unitsToUsdg } from "@/lib/chain-payments"
import { cn, formatUsdg } from "@/lib/utils"

interface PortfolioData {
  cardsFloor: number
  cash: number
  total: number
}

export function CardWalletBlock() {
  const { userId } = useAppStore()
  const wallet = useChainWallet()
  const [data, setData] = useState<PortfolioData | null>(null)
  const [usdg, setUsdg] = useState<number | null>(null)

  // On-chain balance. Polled rather than fetched once because the user
  // can top up in another tab and come back expecting to see it.
  useEffect(() => {
    if (!wallet.address) return
    let cancelled = false
    const read = async () => {
      try {
        const units = await wallet.usdgBalance()
        if (!cancelled) setUsdg(unitsToUsdg(units))
      } catch {
        // Leave the last known value. Showing zero because one RPC
        // call missed would tell someone their money has gone.
      }
    }
    void read()
    const t = setInterval(() => void read(), 30_000)
    return () => {
      cancelled = true
      clearInterval(t)
    }
  }, [wallet])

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
        value={data ? formatUsdg(data.cardsFloor) : null}
        sub="Floor value of owned cards"
        accent
        action={{
          label: "Deposit",
          icon: <ArrowDownToLine className="w-3.5 h-3.5" strokeWidth={2} />,
          disabled: true,
          // There is nothing to deposit INTO. Cards and USDG both sit
          // in the user's own wallet; funding it is a transfer from
          // wherever they hold USDG, not an action this app performs.
          disabledHint: "Send USDG to your wallet address to top up",
        }}
      />
      <WalletCell
        label="USDG"
        value={usdg === null ? null : formatUsdg(usdg)}
        sub="In your wallet"
        align="right"
        action={{
          label: "Withdraw",
          icon: <ArrowUpFromLine className="w-3.5 h-3.5" strokeWidth={2} />,
          disabled: true,
          // Same reason. The funds are already the user's, in an
          // address only they control.
          disabledHint: "Your USDG is already in your own wallet",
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

