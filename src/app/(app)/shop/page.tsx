"use client"

// /shop — where packs are bought.
//
// Three SKUs, all paid, nothing free:
//
//   Starter Pack      11 cards, 5 USDG, once per account
//   UCL Pack          11 cards, 5 USDG, once per account, UCL clubs only
//   Transfer Booster  4 cards, 3 USDG, Thursdays, capped supply
//
// ── Buying is three steps, not one ──
//
// The old flow was a button that called an API and got cards back.
// That worked because the cards were free. They aren't: the server
// holds no privileged role on USDG and cannot pull funds, so the money
// has to move under the user's own signature.
//
//   quote   the server reserves the slot and says what to pay
//   pay     the user signs a USDG transfer in their wallet
//   claim   the server verifies the hash on-chain and deals the cards
//
// `usePackPurchase` owns all three. The only thing this page has to
// get right is what it shows between them, and one thing it must never
// do is lose a payment: if the claim doesn't land, the transaction
// hash is still worth a pack, so the hook keeps it and the banner at
// the top of this page offers to redeem it.
//
// Why this is its own surface rather than part of the marketplace: the
// marketplace is a continuous economy, pack drops are occasional
// events. Different cadence, different pitch.

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { useAuthFetch } from "@/lib/auth-fetch"
import { Pack } from "@/types"
import { PackOpening } from "@/components/pack/pack-opening"
import { PackSection } from "@/components/shop/pack-section"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/ui/page-header"
import { PACK_SKUS, isPackOnSale, packClosesAt, type PackSkuId } from "@/lib/packs"
import { usePackPurchase, stageLabel, type IssuedPack } from "@/lib/use-pack-purchase"
import { isDropOpen, dropOpensAt } from "@/lib/week-key"
import { formatUsdg, LAUNCH_AT } from "@/lib/utils"
import { useNowMs } from "@/lib/use-now"

export default function ShopPage() {
  const router = useRouter()
  const authFetch = useAuthFetch()
  const { isAuthenticated, login } = useAuth()
  const { userId, openPack, absorbPack } = useAppStore()

  const purchase = usePackPurchase(authFetch)
  const [showOpening, setShowOpening] = useState(false)
  const [localPack, setLocalPack] = useState<Pack | null>(null)
  const [activeSku, setActiveSku] = useState<PackSkuId | null>(null)
  const [owned, setOwned] = useState<Set<PackSkuId>>(new Set())

  // Intro packs close for good at the end of the launch window.
  //
  // Hidden rather than shown as a tombstone: someone arriving in
  // October never saw the Starter and doesn't need two dead sections
  // explaining a deal they missed. What they need is the two ways in
  // that still work, which is what's left.
  //
  // Read through useNowMs so the shop actually closes on a page left
  // open across the boundary, instead of offering a pack the server
  // will refuse.
  const nowMs = useNowMs()
  const now = new Date(nowMs)
  const starterOpen = isPackOnSale(PACK_SKUS.starter, LAUNCH_AT, now)
  const uclOpen = isPackOnSale(PACK_SKUS.ucl, LAUNCH_AT, now)

  /** "Closes in 3 days" while that's true and worth saying. */
  const closingNote = (sku: PackSkuId): string | undefined => {
    const closesAt = packClosesAt(PACK_SKUS[sku], LAUNCH_AT)
    if (!closesAt) return undefined
    const msLeft = closesAt.getTime() - nowMs
    if (msLeft <= 0) return undefined
    const days = Math.ceil(msLeft / (24 * 60 * 60 * 1000))
    if (days > 7) return undefined
    return days === 1 ? "Closes today — last chance" : `Closes in ${days} days`
  }

  // Which SKUs this account has already bought. Read from the server
  // rather than inferred from local state — the once-per-account rule
  // is enforced by an index, and the shop should agree with it before
  // the user finds out by being refused.
  useEffect(() => {
    if (!isAuthenticated || !userId) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await authFetch(`/api/pack/owned?userId=${userId}`)
        if (!res.ok) return
        const data = (await res.json()) as { skus?: PackSkuId[] }
        if (!cancelled && Array.isArray(data.skus)) setOwned(new Set(data.skus))
      } catch {
        // A failed read leaves every SKU buyable; the server refuses
        // the ones that aren't. Better than greying out a pack the
        // user can actually have.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [authFetch, isAuthenticated, userId])

  const handleBuy = async (sku: PackSkuId) => {
    if (!isAuthenticated) {
      login()
      return
    }
    if (!userId) return

    setActiveSku(sku)
    const issued = await purchase.buy(sku, userId)
    if (issued) {
      await deliver(issued)
      setOwned((prev) => new Set(prev).add(sku))
    }
  }

  const handleResume = async () => {
    const issued = await purchase.resumePending()
    if (issued) await deliver(issued)
  }

  /** Hand the cards to the store — which puts them in the collection,
   *  retries any unfinished mint and seeds stat-comp picks — then open
   *  them. */
  const deliver = async (issued: IssuedPack) => {
    const result = await absorbPack(issued.cards, authFetch)
    if (result.pack) {
      setLocalPack(result.pack)
      setShowOpening(true)
    }
  }

  const handleOpenComplete = () => {
    openPack()
    setShowOpening(false)
    purchase.reset()
    setActiveSku(null)
    router.push("/team")
  }

  if (showOpening && localPack) {
    return <PackOpening pack={localPack} onComplete={handleOpenComplete} />
  }

  if (!isAuthenticated) {
    return (
      <>
        <PageHeader
          breadcrumb="Pack store"
          title="Shop"
          subtitle={
            starterOpen || uclOpen
              ? "Starter packs, UCL packs, Thursday transfer drops."
              : "Thursday transfer drops. Everything else comes from the marketplace."
          }
        />
        <div className="px-5 md:px-10 pt-6 pb-16 max-w-2xl mx-auto text-center">
          <p className="text-muted text-sm mb-5">Sign in to buy packs.</p>
          <Button size="lg" onClick={login}>
            Sign in
          </Button>
        </div>
      </>
    )
  }

  const busy = ["quoting", "awaiting-signature", "confirming", "claiming"].includes(purchase.stage)
  const status = purchase.error ?? stageLabel(purchase.stage)

  // A payment made but not yet redeemed — from a closed tab, a dropped
  // connection, a reload mid-claim. It is worth exactly one pack, and
  // it is the user's money, so it gets the top of the page.
  const pending = purchase.pending

  const sublineFor = (sku: PackSkuId): string | null =>
    activeSku === sku ? status : null

  const dropOpen = isDropOpen()


  return (
    <>
      <PageHeader
        breadcrumb="Pack store"
        title="Shop"
        subtitle={
          starterOpen || uclOpen
            ? "Starter packs, UCL packs, Thursday transfer drops."
            : "Thursday transfer drops. Everything else comes from the marketplace."
        }
      />
      <div className="px-5 md:px-10 pt-6 pb-16 max-w-3xl mx-auto flex flex-col gap-5">
        {pending && !showOpening && (
          <div className="rounded-lg border border-rank-worldclass/40 bg-rank-worldclass/5 p-4 text-sm">
            <p className="font-bold mb-1">You have a pack waiting</p>
            <p className="text-muted mb-3">
              A payment went through but the cards weren&apos;t dealt. Nothing is lost — redeem it
              now.
            </p>
            <Button size="sm" onClick={handleResume} disabled={busy}>
              {busy ? "Redeeming…" : "Redeem my pack"}
            </Button>
          </div>
        )}

        {starterOpen && (
        <PackSection
          eyebrow={closingNote("starter") ?? "Starter pack"}
          title={PACK_SKUS.starter.label}
          description={PACK_SKUS.starter.description}
          state={owned.has("starter") ? "claimed" : "active"}
          variant="newsprint"
          ctaLabel={
            owned.has("starter")
              ? "Bought"
              : `Buy · ${formatUsdg(PACK_SKUS.starter.price)}`
          }
          ctaDisabled={busy}
          onCta={() => handleBuy("starter")}
          subline={sublineFor("starter")}
          meta={<PullRates />}
        />
        )}

        {uclOpen && (
        <PackSection
          eyebrow={closingNote("ucl") ?? "Booster pack"}
          title={PACK_SKUS.ucl.label}
          description={PACK_SKUS.ucl.description}
          state={owned.has("ucl") ? "claimed" : "active"}
          variant="booster"
          ctaLabel={owned.has("ucl") ? "Bought" : `Buy · ${formatUsdg(PACK_SKUS.ucl.price)}`}
          ctaDisabled={busy}
          onCta={() => handleBuy("ucl")}
          subline={sublineFor("ucl")}
          meta={<PullRates />}
        />
        )}

        {/* The Transfer Booster recurs rather than expiring, so outside
            its Thursday window the section stays visible with the next
            drop time — the cadence is part of the product. That is the
            opposite of the intro packs above, which close for good and
            disappear. */}
        <PackSection
          eyebrow="Mini-pack · Thursdays"
          title={PACK_SKUS.transfer.label}
          description={PACK_SKUS.transfer.description}
          state={dropOpen ? "active" : "locked"}
          variant="clear"
          lockedTag={`Next drop ${dropOpensAt().toUTCString().slice(0, 16)}`}
          ctaLabel={`Buy · ${formatUsdg(PACK_SKUS.transfer.price)}`}
          ctaDisabled={busy}
          onCta={() => handleBuy("transfer")}
          subline={sublineFor("transfer")}
          meta={<PullRates />}
        />
      </div>
    </>
  )
}

/** Pull rates are identical across every SKU — a pack's premium is its
 *  player pool, not better odds. Shown on all three so nobody has to
 *  take that on trust. */
function PullRates() {
  return (
    <div className="flex gap-1.5 text-[10px] flex-wrap justify-center md:justify-start">
      <span className="bg-rank-worldclass/10 text-rank-worldclass px-2 py-0.5 rounded-full font-bold">
        2% World Class
      </span>
      <span className="bg-rank-elite/10 text-rank-elite px-2 py-0.5 rounded-full font-bold">
        8% Elite
      </span>
      <span className="bg-rank-firstteam/10 text-rank-firstteam px-2 py-0.5 rounded-full font-bold">
        25% First Team
      </span>
    </div>
  )
}
