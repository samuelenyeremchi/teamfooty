"use client"

// Buying a pack, end to end.
//
//   quote   server reserves the slot and says what to pay
//   pay     the user signs a USDG transfer from their own wallet
//   claim   server verifies the hash on-chain and deals the cards
//
// Three steps because there is no custody: the server holds no
// privileged role on USDG and cannot pull funds, so the money has to
// move under the user's own signature, and the server can only react
// to it afterwards.
//
// ── The part that matters: the payment hash must survive ──
//
// Between "paid" and "claimed" the user has spent real money and holds
// nothing. If the claim request fails — a dropped connection, a closed
// tab, a server restart — the hash is the only proof they paid, and it
// is worth exactly one pack.
//
// So it is written to localStorage the instant the transfer confirms,
// before the claim is even attempted, and only cleared once the cards
// come back. `resumePending()` picks it up on the next page load. That
// storage write is not a nicety; it is the difference between a
// recoverable hiccup and a stranger being charged for nothing.

import { useCallback, useState } from "react"
import { useChainWallet, WalletError } from "./use-chain-wallet"
import type { PackSkuId } from "./packs"

const PENDING_KEY = "teamfooty:pending-pack-purchase"

export type PurchaseStage =
  | "idle"
  | "quoting"
  | "awaiting-signature"
  | "confirming"
  | "claiming"
  | "done"
  | "error"

export interface PendingPurchase {
  purchaseId: string
  sku: PackSkuId
  txHash: string
  userId: string
  at: number
}

export interface PackQuote {
  purchaseId: string
  sku: { id: PackSkuId; label: string; cards: number; description: string }
  payment: {
    priceUsdg: number
    amountUnits: string
    decimals: number
    token: `0x${string}`
    to: `0x${string}`
    chainId: number
    from: `0x${string}`
  }
  remaining: number | null
}

export interface IssuedPack {
  sku: PackSkuId
  cards: Array<{ id: string; playerId: string; mintNumber: number }>
}

type AuthFetch = (input: string, init?: RequestInit) => Promise<Response>

function readPending(): PendingPurchase | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(PENDING_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as PendingPurchase
    if (!parsed?.purchaseId || !parsed?.txHash) return null
    return parsed
  } catch {
    // A corrupt entry is worse than none — it would block every future
    // purchase attempt on a resume that can never succeed.
    return null
  }
}

function writePending(p: PendingPurchase | null): void {
  if (typeof window === "undefined") return
  try {
    if (p) window.localStorage.setItem(PENDING_KEY, JSON.stringify(p))
    else window.localStorage.removeItem(PENDING_KEY)
  } catch {
    // Private browsing, quota, a locked-down profile. The purchase can
    // still complete in this tab; only recovery after a reload is lost.
  }
}

export interface UsePackPurchase {
  stage: PurchaseStage
  error: string | null
  /** Set once the cards come back. */
  pack: IssuedPack | null
  /** A payment made but not yet redeemed, from a previous session. */
  pending: PendingPurchase | null
  buy: (sku: PackSkuId, userId: string) => Promise<IssuedPack | null>
  /** Redeem a payment left over from a previous session. */
  resumePending: () => Promise<IssuedPack | null>
  reset: () => void
}

export function usePackPurchase(authFetch: AuthFetch): UsePackPurchase {
  const wallet = useChainWallet()
  const [stage, setStage] = useState<PurchaseStage>("idle")
  const [error, setError] = useState<string | null>(null)
  const [pack, setPack] = useState<IssuedPack | null>(null)
  const [pending, setPending] = useState<PendingPurchase | null>(() => readPending())

  const fail = useCallback((message: string): null => {
    setError(message)
    setStage("error")
    return null
  }, [])

  /**
   * Redeem a confirmed payment.
   *
   * Retries once on a 202. The server answers 202 when the transaction
   * isn't visible to its node yet, which is common for a few seconds
   * after a block — retrying beats telling the user their payment
   * failed when it plainly didn't.
   */
  const claim = useCallback(
    async (purchaseId: string, txHash: string, userId: string): Promise<IssuedPack | null> => {
      setStage("claiming")

      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await authFetch("/api/pack", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, purchaseId, txHash }),
        })
        const data = await res.json().catch(() => ({}))

        if (res.ok) {
          writePending(null)
          setPending(null)
          const issued = data.pack as IssuedPack
          setPack(issued)
          setStage("done")
          return issued
        }

        if (res.status === 202 && attempt < 2) {
          await new Promise((r) => setTimeout(r, 4000))
          continue
        }

        // A 202 that ran out of retries keeps the pending record: the
        // payment is real and still redeemable later. Everything else
        // is a decision the server has made about this payment, and
        // holding onto it would just re-fail on every page load.
        if (res.status !== 202) {
          writePending(null)
          setPending(null)
        }
        return fail(data.error ?? `Couldn't claim your pack (${res.status}).`)
      }

      return fail("Your payment went through but the pack hasn't been dealt yet. It'll be waiting when you come back.")
    },
    [authFetch, fail],
  )

  const buy = useCallback(
    async (sku: PackSkuId, userId: string): Promise<IssuedPack | null> => {
      setError(null)
      setPack(null)

      // Never start a second purchase over an unredeemed payment. The
      // old one is worth a pack; starting fresh abandons it.
      const existing = readPending()
      if (existing) {
        setPending(existing)
        return claim(existing.purchaseId, existing.txHash, existing.userId)
      }

      setStage("quoting")
      let quote: PackQuote
      try {
        const res = await authFetch("/api/pack/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, sku }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) return fail(data.error ?? `Couldn't reserve that pack (${res.status}).`)
        quote = data as PackQuote
      } catch (err) {
        return fail(err instanceof Error ? err.message : "Couldn't reach the server.")
      }

      if (!quote.payment.to) {
        return fail("Packs aren't on sale yet.")
      }

      // The wallet the server expects. A mismatch would produce a
      // payment that verifies as wrong_sender — better to say so before
      // the money moves than after.
      if (wallet.address && wallet.address.toLowerCase() !== quote.payment.from.toLowerCase()) {
        return fail(
          "Your connected wallet isn't the one on your account. Switch to " +
            `${quote.payment.from.slice(0, 6)}…${quote.payment.from.slice(-4)} and try again.`,
        )
      }

      const amount = BigInt(quote.payment.amountUnits)

      setStage("awaiting-signature")
      let txHash: `0x${string}`
      try {
        txHash = await wallet.payUsdg(quote.payment.to, amount)
      } catch (err) {
        const we = err instanceof WalletError ? err : null
        if (we?.code === "rejected") {
          setStage("idle")
          setError(null)
          return null
        }
        return fail(we?.message ?? (err instanceof Error ? err.message : "The payment failed."))
      }

      // Written before the claim is attempted. See the note at the top:
      // from here until the cards arrive, this string is the user's
      // only evidence that they paid.
      const record: PendingPurchase = {
        purchaseId: quote.purchaseId,
        sku,
        txHash,
        userId,
        at: Date.now(),
      }
      writePending(record)
      setPending(record)

      setStage("confirming")
      return claim(quote.purchaseId, txHash, userId)
    },
    [authFetch, claim, fail, wallet],
  )

  const resumePending = useCallback(async (): Promise<IssuedPack | null> => {
    const p = readPending()
    if (!p) return null
    setPending(p)
    setError(null)
    return claim(p.purchaseId, p.txHash, p.userId)
  }, [claim])

  const reset = useCallback(() => {
    setStage("idle")
    setError(null)
    setPack(null)
  }, [])

  return { stage, error, pack, pending, buy, resumePending, reset }
}

/** Copy for each stage, so the button and the status line don't
 *  disagree about what is happening. */
export function stageLabel(stage: PurchaseStage): string | null {
  switch (stage) {
    case "quoting":
      return "Reserving your pack…"
    case "awaiting-signature":
      return "Confirm the payment in your wallet"
    case "confirming":
      return "Waiting for the payment to confirm…"
    case "claiming":
      return "Dealing your cards…"
    default:
      return null
  }
}
