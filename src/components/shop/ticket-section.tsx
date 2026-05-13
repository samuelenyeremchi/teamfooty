"use client"

// Forge ticket SKU row on /shop. Three tiers (Wood/Bronze/Silver)
// rendered side-by-side as a tile grid below the Starter Pack and
// locked booster sections. Each tile shows:
//
//   - vertical TicketArt with the tier-specific tint
//   - tier label + Forge weight (so the user can map ticket → card
//     rank at a glance)
//   - current owned quantity ("× 3 owned") if they have any
//   - price in $TF
//   - Buy button (debits $TF, increments inventory, refreshes the
//     row in place)
//
// Tickets are spendable only in Forge combines — surface that
// directly under the section header so the meta is obvious before
// the user clicks Buy.

import { useCallback, useEffect, useState } from "react"
import { Flame, Loader2 } from "lucide-react"
import Link from "next/link"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import {
  TICKET_PRICES,
  TICKET_WEIGHT,
  formatTf,
  type TicketTier,
} from "@/lib/tf-display"
import { Button } from "@/components/ui/button"
import { TicketArt } from "./ticket-art"
import { cn } from "@/lib/utils"

interface InventoryResponse {
  inventory: { wood: number; bronze: number; silver: number }
}

interface PurchaseResponse {
  success: boolean
  newBalance?: number
  inventory?: { wood: number; bronze: number; silver: number }
  insufficient?: boolean
  error?: string
}

const TIER_META: Record<TicketTier, {
  label: string
  cardRank: string
  short: string
}> = {
  wood:   { label: "Wood Ticket",   cardRank: "Squad-tier",      short: "1× combine input · Squad" },
  bronze: { label: "Bronze Ticket", cardRank: "First-Team-tier", short: "1× combine input · First Team" },
  silver: { label: "Silver Ticket", cardRank: "Elite-tier",      short: "1× combine input · Elite" },
}

const TIERS: TicketTier[] = ["wood", "bronze", "silver"]

export function TicketSection() {
  const { userId, isAuthenticated, tfBalance, setTfBalance } = useAppStore()
  const authFetch = useAuthFetch()
  const [inventory, setInventory] = useState<InventoryResponse["inventory"] | null>(null)
  const [busy, setBusy] = useState<TicketTier | null>(null)
  const [errorTier, setErrorTier] = useState<TicketTier | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Initial inventory fetch when authenticated. authFetch (not
  // plain fetch) — the tickets endpoint is auth-gated.
  useEffect(() => {
    if (!isAuthenticated || !userId) {
      setInventory(null)
      return
    }
    let cancelled = false
    authFetch(`/api/tf/tickets?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: InventoryResponse) => {
        if (cancelled) return
        // Defensive: error responses ({ error: "..." }) have no
        // `inventory` field; fall back to a zero snapshot rather
        // than letting undefined render as "× undefined owned".
        setInventory(d?.inventory ?? { wood: 0, bronze: 0, silver: 0 })
      })
      .catch(() => {
        if (!cancelled) setInventory({ wood: 0, bronze: 0, silver: 0 })
      })
    return () => { cancelled = true }
  }, [userId, isAuthenticated, authFetch])

  const handleBuy = useCallback(async (tier: TicketTier) => {
    if (!userId || busy) return
    setBusy(tier)
    setErrorTier(null)
    setErrorMessage(null)
    try {
      const res = await authFetch("/api/tf/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, tier, quantity: 1 }),
      })
      const data: PurchaseResponse = await res.json()
      if (!res.ok || !data.success) {
        setErrorTier(tier)
        setErrorMessage(
          data.insufficient
            ? `Not enough $TF — ${formatTf(TICKET_PRICES[tier])} required`
            : data.error || "Purchase failed",
        )
        return
      }
      if (typeof data.newBalance === "number") setTfBalance(data.newBalance)
      if (data.inventory) setInventory(data.inventory)
    } finally {
      setBusy(null)
    }
  }, [userId, busy, authFetch, setTfBalance])

  return (
    <section
      className={cn(
        "relative overflow-hidden",
        "bg-surface-raised border border-border-subtle rounded-lg",
        "px-5 py-6 md:px-8 md:py-8",
      )}
    >
      <div className="mb-5 md:mb-6">
        <p className="mono uppercase text-[10px] tracking-[0.18em] text-primary font-semibold mb-1.5 inline-flex items-center gap-1.5">
          <Flame className="w-3 h-3" strokeWidth={2.4} aria-hidden />
          Forge tickets
        </p>
        <h2 className="font-display text-2xl md:text-3xl text-text-primary tracking-tight leading-tight">
          Buy with $TF
        </h2>
        <p className="text-text-secondary text-sm leading-relaxed mt-2 max-w-xl">
          Tickets act as virtual cards inside Forge combines, matching their tier&rsquo;s weight. Use them as substitutes when you don&rsquo;t have enough cards of a given rank — combine outcome is still chance-based (
          <Link href="/cards?tab=forge" className="underline decoration-dotted underline-offset-2 hover:text-text-primary">
            see Forge
          </Link>
          ).
        </p>
      </div>

      {/* Mobile: horizontal scroll-snap carousel — each tile is a
          full-width snap target so swiping flicks between Wood /
          Bronze / Silver with crisp positioning. On desktop the
          same children render as a 3-column grid; the snap utilities
          are no-ops without overflow.

          The `-mx-5 md:mx-0 px-5 md:px-0` pair lets the mobile
          scroll-track bleed to the screen edge so users can grab
          either end during swipe, while the desktop grid stays
          contained inside the section padding. */}
      <div
        className={cn(
          "flex gap-4 md:gap-5 overflow-x-auto md:overflow-visible",
          "snap-x snap-mandatory md:snap-none",
          "-mx-5 md:mx-0 px-5 md:px-0 pb-2 md:pb-0",
          "md:grid md:grid-cols-3",
          "scrollbar-thin",
        )}
      >
        {TIERS.map((tier) => {
          const owned = inventory?.[tier] ?? 0
          const meta = TIER_META[tier]
          const price = TICKET_PRICES[tier]
          const insufficientFunds =
            isAuthenticated && tfBalance != null && tfBalance < price

          return (
            <div
              key={tier}
              className={cn(
                "flex flex-col items-center gap-3 p-4 rounded-md",
                "border border-border-subtle bg-surface-base",
                // Mobile: each tile is ~85vw of the viewport so the
                // next tier peeks in as an affordance, scroll-snap
                // locks position when the user releases.
                "shrink-0 w-[80vw] max-w-[320px] md:w-auto md:max-w-none",
                "snap-center md:snap-align-none",
              )}
            >
              <TicketArt tier={tier} className="w-32 md:w-36" />
              <div className="text-center w-full">
                <p className="font-display text-base md:text-lg text-text-primary tracking-tight">
                  {meta.label}
                </p>
                <p className="mono uppercase text-[10px] tracking-[0.14em] text-muted mt-0.5">
                  Weight {TICKET_WEIGHT[tier]} · {meta.cardRank}
                </p>
                <p className="mono tab text-[14px] text-primary mt-3">
                  {formatTf(price)}
                </p>
              </div>

              {owned > 0 && (
                <span className="mono uppercase text-[10px] tracking-[0.14em] text-text-secondary bg-surface-elevated px-2 py-0.5 rounded-full">
                  × {owned} owned
                </span>
              )}

              <Button
                onClick={() => handleBuy(tier)}
                disabled={!isAuthenticated || busy != null || insufficientFunds}
                size="sm"
                className="w-full"
              >
                {busy === tier ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Buying…
                  </span>
                ) : insufficientFunds ? (
                  "Not enough $TF"
                ) : (
                  "Buy 1"
                )}
              </Button>

              {errorTier === tier && errorMessage && (
                <p className="text-state-danger text-[11px] text-center">{errorMessage}</p>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
