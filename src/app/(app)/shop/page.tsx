"use client"

// /shop — single source of truth for pack acquisition.
//
// Three sections:
//   1. Starter Pack    — active. WC2026 free claim today; future S26/27
//                        starter purchase. Owns the full claim flow:
//                        button → /api/pack → PackOpening overlay →
//                        onComplete routes to /team.
//   2. Europe Booster  — locked. UCL pack for the 2026/27 UEFA season.
//   3. Transfer Booster — locked. Mid-season mini-pack tied to the
//                         European transfer windows.
//
// Why this is its own surface: the marketplace is a continuous
// economy (hundreds of listings, daily activity); pack drops are
// occasional events with 2-3 windows per year. Different cadence,
// different emotional pitch — keeping them separate stops the
// marketplace from being eaten by promotional pack chrome and
// stops shop from blurring into a generic "stuff you can buy" feed.
//
// Every "Claim free pack" CTA in the app routes here. /pack and the
// old /profile claim flow both redirect into this page so there's
// one canonical path for users.

import { useRouter } from "next/navigation"
import { useState } from "react"
import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { useAuthFetch } from "@/lib/auth-fetch"
import { Pack } from "@/types"
import { PackOpening } from "@/components/pack/pack-opening"
import { PackSection } from "@/components/shop/pack-section"
import { TicketSection } from "@/components/shop/ticket-section"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/ui/page-header"

export default function ShopPage() {
  const router = useRouter()
  const authFetch = useAuthFetch()
  const { isAuthenticated, login } = useAuth()
  const { hasClaimed, currentPack, claimPack, openPack } = useAppStore()

  const [showOpening, setShowOpening] = useState(false)
  const [localPack, setLocalPack] = useState<Pack | null>(currentPack)
  const [claiming, setClaiming] = useState(false)
  const [claimMsg, setClaimMsg] = useState<string | null>(null)

  // Claim flow lifted verbatim from the legacy /profile handler so the
  // user-visible behaviour (status messages, retry semantics, route
  // after open) doesn't shift. Only the host page changed.
  const handleClaim = async () => {
    if (!isAuthenticated) { login(); return }
    if (hasClaimed) return
    setClaiming(true)
    setClaimMsg("Generating your pack…")
    try {
      // The store's claimPack uses the server's userId. Privy's auth
      // sync may still be in flight on a fresh sign-in — wait briefly
      // for the userId to land before firing the claim.
      if (!useAppStore.getState().userId) {
        setClaimMsg("Setting up your account…")
        for (let i = 0; i < 10; i++) {
          await new Promise((r) => setTimeout(r, 500))
          if (useAppStore.getState().userId) break
        }
      }
      const result = await claimPack(authFetch)
      if (result.success && result.pack) {
        setLocalPack(result.pack)
        setClaimMsg(null)
        setShowOpening(true)
      } else {
        setClaimMsg(`Failed: ${result.error || "Unknown error"}`)
        setTimeout(() => setClaimMsg(null), 5000)
      }
    } catch (err) {
      setClaimMsg(`Error: ${err instanceof Error ? err.message : String(err)}`)
      setTimeout(() => setClaimMsg(null), 5000)
    } finally {
      setClaiming(false)
    }
  }

  const handleOpenComplete = () => {
    openPack()
    setShowOpening(false)
    setClaimMsg(null)
    // After opening, the natural next step is the team builder —
    // matches the old /profile flow.
    router.push("/team")
  }

  // Pack-opening overlay (full-bleed) takes over the page during the
  // sealed → reveal → competitions sequence.
  if (showOpening && localPack) {
    return <PackOpening pack={localPack} onComplete={handleOpenComplete} />
  }

  // Signed-out shoppers see a sign-in wall — claiming requires an
  // account (so the server can attach pack ownership + Privy wallet).
  if (!isAuthenticated) {
    return (
      <>
        <PageHeader breadcrumb="Pack store" title="Shop" subtitle="Claim packs, drop event packs, mini-pack drops." />
        <div className="px-5 md:px-10 pt-6 pb-16 max-w-2xl mx-auto text-center">
          <p className="text-muted text-sm mb-5">Sign in to claim your free starter pack.</p>
          <Button size="lg" onClick={login}>Sign in</Button>
        </div>
      </>
    )
  }

  // Starter pack state machine for the section's CTA.
  const starterState: "active" | "claimed" = hasClaimed ? "claimed" : "active"
  const starterCta = hasClaimed
    ? "Already claimed"
    : claiming
    ? "Generating…"
    : "Claim free pack"

  return (
    <>
      <PageHeader
        breadcrumb="Pack store"
        title="Shop"
        subtitle="Starter packs, booster drops, transfer-window mini-packs."
      />
      <div className="px-5 md:px-10 pt-6 pb-16 max-w-3xl mx-auto flex flex-col gap-5">

        {/* ---- 1. Starter Pack ----------------------------------------
            Active during WC2026 (free, one-per-account). Reactivates
            for paid purchase at S26/27 launch — same section, same
            slot, just changes from the free claim CTA to a
            store-checkout CTA. */}
        <PackSection
          eyebrow="Free starter pack"
          title="Starter Pack"
          description="11 player cards. One per account during Season Zero. Build your squad across all six competitions, then trade for fit."
          state={starterState}
          variant="practice"
          ctaLabel={starterCta}
          ctaDisabled={claiming}
          onCta={handleClaim}
          subline={claimMsg}
          meta={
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
          }
        />

        {/* ---- 2. Europe Booster (locked) ----------------------------
            Uses the "clear" pack variant (blank silhouette) so the
            unreleased product reads as a placeholder slot rather than
            a finished design we haven't committed to yet. */}
        <PackSection
          eyebrow="Booster pack"
          title="Europe Booster"
          description="UCL pack for the 2026/27 UEFA Champions League season. Every player on every UCL club, weighted by rank."
          state="locked"
          variant="clear"
        />

        {/* ---- 3. Transfer Booster (locked) -------------------------- */}
        <PackSection
          eyebrow="Mini-pack"
          title="Transfer Booster"
          description="Mid-season mini-pack drops during the European summer + January transfer windows. Refresh your squad with newly-signed players."
          state="locked"
          variant="clear"
        />

        {/* ---- 4. Forge tickets — TF-priced SKU row -------------------
            Three tiers (Wood/Bronze/Silver) slotting into Forge
            combines as virtual cards. The only product in the shop
            denominated in $TF rather than USD — sits as its own
            section so it reads as a distinct economy step. */}
        <TicketSection />
      </div>
    </>
  )
}
