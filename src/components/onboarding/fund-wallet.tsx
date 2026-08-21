"use client"

// Getting USDG into the wallet.
//
// This step didn't exist before, because packs were free. It is now the
// first real thing a new player has to do, and it is the only step in
// onboarding that can leave someone stuck: everything else is a button
// in this app, and this one is a bridge or an exchange somewhere else.
//
// ── What this deliberately does not do ──
//
// No embedded on-ramp, no fiat checkout, no "buy crypto here" widget.
// The audience already holds stablecoins somewhere; what they need is
// the destination address, the chain, and the amount — not to be walked
// through a KYC flow they've done ten times.
//
// So: the address, big and copyable. The chain, named, because sending
// USDG to the right address on the wrong network is the single most
// expensive mistake available here. The balance, live, so the moment
// funds land the step completes itself.

import { useCallback, useEffect, useRef, useState } from "react"
import { Check, Copy, Wallet } from "lucide-react"
import { useChainWallet } from "@/lib/use-chain-wallet"
import { unitsToUsdg } from "@/lib/chain-payments"
import { ACTIVE_CHAIN, addressExplorerUrl } from "@/lib/contracts"
import { PACK_SKUS } from "@/lib/packs"
import { formatUsdg } from "@/lib/utils"
import { Button } from "@/components/ui/button"

/** How often to re-read the balance while this is on screen. Funds
 *  arrive from somewhere else, so there is nothing to react to — a poll
 *  is the only signal. */
const BALANCE_POLL_MS = 10_000

export interface FundWalletProps {
  /** Called the first time the balance covers the cheapest pack. */
  onFunded?: () => void
}

export function FundWallet({ onFunded }: FundWalletProps) {
  const wallet = useChainWallet()
  const [balance, setBalance] = useState<bigint | null>(null)
  const [copied, setCopied] = useState(false)

  const cheapest = Math.min(...Object.values(PACK_SKUS).map((s) => s.price))

  const refresh = useCallback(async () => {
    if (!wallet.address) return null
    try {
      const next = await wallet.usdgBalance()
      setBalance(next)
      return next
    } catch {
      // A failed read leaves the last known balance on screen. Showing
      // zero because one RPC call missed would tell someone their money
      // hasn't arrived when it has.
      return null
    }
  }, [wallet])

  // `onFunded` fires exactly once, on the transition into funded. Held
  // in a ref rather than state: `funded` stays true across every
  // subsequent poll, and a state flag would need its own effect to
  // clear, which is a re-render for something nothing renders.
  const announced = useRef(false)

  useEffect(() => {
    let cancelled = false

    const tick = async () => {
      const next = await refresh()
      if (cancelled || next === null) return
      if (!announced.current && unitsToUsdg(next) >= cheapest) {
        announced.current = true
        onFunded?.()
      }
    }

    void tick()
    const t = setInterval(() => void tick(), BALANCE_POLL_MS)
    return () => {
      cancelled = true
      clearInterval(t)
    }
    // `onFunded` is a dependency rather than a ref: the caller passes a
    // stable useCallback, so this doesn't churn, and latching it in a
    // ref would be hiding a re-subscription problem that doesn't exist.
  }, [refresh, cheapest, onFunded])

  const funded = balance !== null && unitsToUsdg(balance) >= cheapest

  const copy = useCallback(async () => {
    if (!wallet.address) return
    try {
      await navigator.clipboard.writeText(wallet.address)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard is permission-gated in some contexts. The address is
      // on screen and selectable, so this is a convenience, not the
      // only way through.
    }
  }, [wallet.address])

  if (!wallet.address) {
    return (
      <div className="text-center text-sm text-muted py-6">
        <Wallet className="mx-auto mb-3 opacity-50" size={28} />
        Setting up your wallet…
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4 text-sm">
      <div>
        <div className="eyebrow mb-1.5">Your wallet</div>
        <button
          onClick={copy}
          className="w-full flex items-center gap-2 rounded-md bg-surface-elevated px-3 py-2.5 font-mono text-xs text-left hover:bg-surface-elevated/80 transition"
          aria-label="Copy wallet address"
        >
          <span className="flex-1 truncate">{wallet.address}</span>
          {copied ? (
            <Check size={14} className="shrink-0 text-rank-worldclass" />
          ) : (
            <Copy size={14} className="shrink-0 opacity-60" />
          )}
        </button>
        <p className="mt-1.5 text-[11px] text-muted">
          Send <strong>USDG on {ACTIVE_CHAIN.name}</strong>. Another network won&apos;t arrive.
        </p>
      </div>

      <div className="rounded-md border border-hairline px-3 py-2.5 flex items-baseline justify-between">
        <span className="eyebrow">Balance</span>
        <span
          className={
            funded ? "font-bold tabular-nums text-rank-worldclass" : "font-bold tabular-nums"
          }
        >
          {balance === null ? "…" : formatUsdg(unitsToUsdg(balance))}
        </span>
      </div>

      {funded ? (
        <p className="text-[11px] text-rank-worldclass">
          You&apos;re funded. Packs start at {formatUsdg(cheapest)}.
        </p>
      ) : (
        <p className="text-[11px] text-muted">
          You need at least {formatUsdg(cheapest)} to buy a pack. Bridge or swap USDG to{" "}
          {ACTIVE_CHAIN.name} and send it to the address above — the balance updates on its own.
        </p>
      )}

      <div className="flex items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => void refresh()}>
          Refresh
        </Button>
        <a
          href={addressExplorerUrl(wallet.address)}
          target="_blank"
          rel="noreferrer"
          className="text-[11px] text-muted underline underline-offset-2 hover:text-foreground"
        >
          View on explorer
        </a>
      </div>
    </div>
  )
}
