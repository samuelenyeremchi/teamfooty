"use client"

// Listing and buying, from the user's own wallet.
//
// Both halves of a marketplace trade are pull-based, which means each
// side has to grant an approval before anything can move:
//
//   seller   setApprovalForAll on the cards contract, once ever
//   buyer    a USDG allowance to the market, per purchase
//
// Nothing here is escrow. The card stays in the seller's wallet until
// someone buys it, and `TeamFootyMarket.buy` moves the card and splits
// the payment in a single transaction. If either approval has lapsed
// the call reverts and nobody is out of pocket.
//
// ── Chain first, database second ──
//
// The server has no way to move a card — that was the whole point of
// deleting `adminTransfer` — so it cannot commit a trade and make the
// chain agree afterwards. The transaction happens, then the app is
// told about it and verifies the event. Every function here returns
// only after the receipt is in, and hands the hash to the API.
//
// The window between "bought on-chain" and "recorded in the app" is
// the dangerous one: the buyer holds the token and the app still shows
// the seller owning it. `settle` retries a not-yet-visible receipt,
// and a failure past that point is reported with the hash rather than
// swallowed, because the card is real and someone has to reconcile it.

import { useCallback, useState } from "react"
import { useChainWallet, WalletError, toWalletError } from "./use-chain-wallet"
import { CONTRACTS, ACTIVE_CHAIN } from "./contracts"
import { createPublicClient, http, keccak256, toBytes, type PublicClient } from "viem"
import { usdgToUnits } from "./chain-payments"

type AuthFetch = (input: string, init?: RequestInit) => Promise<Response>

export type TradeStage =
  | "idle"
  | "approving"
  | "awaiting-signature"
  | "confirming"
  | "recording"
  | "done"
  | "error"

let readClient: PublicClient | null = null
function getReadClient(): PublicClient {
  if (!readClient) {
    readClient = createPublicClient({
      chain: ACTIVE_CHAIN,
      transport: http(ACTIVE_CHAIN.rpcUrls.default.http[0]),
    }) as PublicClient
  }
  return readClient
}

export interface UseMarketTrade {
  stage: TradeStage
  error: string | null
  /** List a card. Handles the one-time cards approval, calls `list`,
   *  then records the listing id the contract assigned. */
  listCard: (args: {
    cardId: string
    tokenId: number
    priceUsdg: number
    userId: string
    durationDays?: number
  }) => Promise<{ listingId: string } | null>
  /** Buy a listing. Approves the exact price, calls `buy`, then
   *  records the sale. */
  buyCard: (args: {
    cardId: string
    listingId: string
    priceUsdg: number
    userId: string
  }) => Promise<{ tradeId?: string } | null>
  /** Whether a listing would fill right now — the seller may have
   *  moved the card or revoked their approval since listing. */
  isFillable: (listingId: string) => Promise<boolean>
  reset: () => void
}

export function useMarketTrade(authFetch: AuthFetch): UseMarketTrade {
  const wallet = useChainWallet()
  const [stage, setStage] = useState<TradeStage>("idle")
  const [error, setError] = useState<string | null>(null)

  const fail = useCallback((message: string): null => {
    setError(message)
    setStage("error")
    return null
  }, [])

  const reset = useCallback(() => {
    setStage("idle")
    setError(null)
  }, [])

  const isFillable = useCallback(async (listingId: string): Promise<boolean> => {
    if (CONTRACTS.market.address === "0x0000000000000000000000000000000000000000") return false
    try {
      return (await getReadClient().readContract({
        address: CONTRACTS.market.address,
        abi: CONTRACTS.market.abi,
        functionName: "isFillable",
        args: [BigInt(listingId)],
      })) as boolean
    } catch {
      // A read failure is not a claim that the listing is dead. Assume
      // fillable and let the transaction be the judge — greying out a
      // good listing because an RPC blipped is worse.
      return true
    }
  }, [])

  const listCard = useCallback(
    async ({
      cardId,
      tokenId,
      priceUsdg,
      userId,
      durationDays,
    }: {
      cardId: string
      tokenId: number
      priceUsdg: number
      userId: string
      durationDays?: number
    }) => {
      setError(null)
      const market = CONTRACTS.market.address
      if (market === "0x0000000000000000000000000000000000000000") {
        return fail("The marketplace isn't live on this deployment yet.")
      }
      if (!wallet.address) return fail("Connect a wallet first.")

      try {
        // ---- One-time cards approval ----
        //
        // `list` checks it up front, so an unapproved seller gets a
        // revert rather than a listing nobody can fill. Granted once
        // and reused for every future listing.
        setStage("approving")
        const approved = (await getReadClient().readContract({
          address: CONTRACTS.playerCards.address,
          abi: CONTRACTS.playerCards.abi,
          functionName: "isApprovedForAll",
          args: [wallet.address, market],
        })) as boolean

        if (!approved) {
          const client = await wallet.getWalletClientForWrite()
          const hash = await client.writeContract({
            address: CONTRACTS.playerCards.address,
            abi: CONTRACTS.playerCards.abi,
            functionName: "setApprovalForAll",
            args: [market, true],
            account: client.account!,
            chain: ACTIVE_CHAIN,
          })
          await getReadClient().waitForTransactionReceipt({ hash })
        }

        // ---- List ----
        setStage("awaiting-signature")
        const client = await wallet.getWalletClientForWrite()
        const hash = await client.writeContract({
          address: market,
          abi: CONTRACTS.market.abi,
          functionName: "list",
          args: [BigInt(tokenId), 1n, usdgToUnits(priceUsdg)],
          account: client.account!,
          chain: ACTIVE_CHAIN,
        })

        setStage("confirming")
        const receipt = await getReadClient().waitForTransactionReceipt({ hash })
        if (receipt.status !== "success") return fail("The listing transaction reverted.")

        // The listing id comes off the event rather than the return
        // value: `list` returns it, but a receipt carries logs, not
        // return data.
        const listingId = extractListingId(receipt.logs, market)
        if (listingId === null) {
          return fail("Your card was listed but we couldn't read the listing id. Refresh and try again.")
        }

        setStage("recording")
        const res = await authFetch("/api/marketplace", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "confirm-listing",
            userId,
            cardId,
            listingId: listingId.toString(),
            txHash: hash,
            price: priceUsdg,
            ...(durationDays !== undefined ? { durationDays } : {}),
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) return fail(data.error ?? "Listed on-chain but not recorded. Refresh and try again.")

        setStage("done")
        return { listingId: listingId.toString() }
      } catch (err) {
        const we = err instanceof WalletError ? err : toWalletError(err)
        if (we.code === "rejected") {
          setStage("idle")
          return null
        }
        return fail(we.message)
      }
    },
    [authFetch, fail, wallet],
  )

  const buyCard = useCallback(
    async ({
      cardId,
      listingId,
      priceUsdg,
      userId,
    }: {
      cardId: string
      listingId: string
      priceUsdg: number
      userId: string
    }) => {
      setError(null)
      const market = CONTRACTS.market.address
      if (market === "0x0000000000000000000000000000000000000000") {
        return fail("The marketplace isn't live on this deployment yet.")
      }
      if (!wallet.address) return fail("Connect a wallet first.")

      const price = usdgToUnits(priceUsdg)

      try {
        // Catch a dead listing before asking for a signature. The
        // seller may have moved the card or revoked their approval.
        if (!(await isFillable(listingId))) {
          return fail("That listing isn't available any more.")
        }

        setStage("approving")
        await wallet.approveUsdg(market, price)

        setStage("awaiting-signature")
        const client = await wallet.getWalletClientForWrite()
        // maxPrice is the listed price exactly. A listing re-priced
        // between the page load and this transaction should fail
        // rather than fill at whatever it became.
        const hash = await client.writeContract({
          address: market,
          abi: CONTRACTS.market.abi,
          functionName: "buy",
          args: [BigInt(listingId), price],
          account: client.account!,
          chain: ACTIVE_CHAIN,
        })

        setStage("confirming")
        const receipt = await getReadClient().waitForTransactionReceipt({ hash })
        if (receipt.status !== "success") return fail("The purchase reverted — you haven't been charged.")

        // ---- Record it ----
        //
        // Past this point the buyer owns the token. A failure here is
        // a bookkeeping problem, not a lost purchase, and the message
        // says so — telling someone their purchase failed when they
        // are holding the card is the worst thing this flow can do.
        setStage("recording")
        for (let attempt = 0; attempt < 3; attempt++) {
          const res = await authFetch("/api/marketplace", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "settle-purchase",
              userId,
              cardId,
              listingId: listingId.toString(),
              txHash: hash,
            }),
          })
          const data = await res.json().catch(() => ({}))

          if (res.ok) {
            setStage("done")
            return { tradeId: data.tradeId as string | undefined }
          }
          if (res.status === 202 && attempt < 2) {
            await new Promise((r) => setTimeout(r, 4000))
            continue
          }
          return fail(
            data.error ??
              `The card is yours on-chain but we couldn't record it. Keep this: ${hash}`,
          )
        }

        return fail(`The card is yours on-chain but we couldn't record it yet. Keep this: ${hash}`)
      } catch (err) {
        const we = err instanceof WalletError ? err : toWalletError(err)
        if (we.code === "rejected") {
          setStage("idle")
          return null
        }
        return fail(we.message)
      }
    },
    [authFetch, fail, isFillable, wallet],
  )

  return { stage, error, listCard, buyCard, isFillable, reset }
}

const LISTED_TOPIC = keccak256(toBytes("Listed(uint256,address,uint256,uint256,uint256)"))

/**
 * The listing id from a `Listed` event in the receipt.
 *
 * Matched on the event signature, not on shape. `Sold` also comes from
 * this contract with four topics and a listing id in topic 1, so "the
 * first four-topic log from the market" would happily read a sale as a
 * listing.
 */
function extractListingId(
  logs: readonly { address: string; topics: readonly string[] }[],
  market: string,
): bigint | null {
  for (const log of logs) {
    if (log.address.toLowerCase() !== market.toLowerCase()) continue
    if (log.topics[0]?.toLowerCase() !== LISTED_TOPIC.toLowerCase()) continue
    if (log.topics.length < 4) continue
    try {
      return BigInt(log.topics[1])
    } catch {
      continue
    }
  }
  return null
}

export function tradeStageLabel(stage: TradeStage): string | null {
  switch (stage) {
    case "approving":
      return "Approving…"
    case "awaiting-signature":
      return "Confirm in your wallet"
    case "confirming":
      return "Waiting for confirmation…"
    case "recording":
      return "Almost there…"
    default:
      return null
  }
}
