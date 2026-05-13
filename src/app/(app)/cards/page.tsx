"use client"

// /cards — the user's asset-management hub.
//
// Post-IA-pivot home for Collection + Forge. Lifted out of /profile
// so the real-money / property side (cards + cash) lives separately
// from the closed-loop / progression side ($TF + achievements +
// rewards). That split mirrors the regulatory framing: Cards are
// tradeable property; Profile is in-game progression.
//
// Layout:
//   1. CardWalletBlock — Card Portfolio (cards floor USD) + Cash
//      (USDC trading balance) + grayed Deposit/Withdraw buttons.
//      The real-money state of the user's account.
//   2. Empty state + claim CTA when the user has no cards yet.
//   3. Tab switcher: Collection / Forge (was a three-tab strip on
//      /profile; Rewards moved to /profile, Forge follows the
//      cards-as-assets framing here).
//   4. Collection grid — sorted by rank, rank-count chips header,
//      Share button, Referral panel under the grid.
//   5. ForgeTab — burn / combine / retire, with the ticket picker
//      that already integrates with shop-purchased tickets.
//   6. Edit-squad CTA when squad has empty starters (kept where the
//      user is staring at their cards already).

import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { CompositeCardModal } from "@/components/ui/composite-card-modal"
import { ForgeTab } from "@/components/profile/forge-tab"
import { CardWalletBlock } from "@/components/wallet/card-wallet-block"
import { Button } from "@/components/ui/button"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useState, useEffect } from "react"
import { PlayerCard } from "@/types"
import { cn } from "@/lib/utils"
import { ShareProfileButton } from "@/components/profile/share-profile-button"
import { ReferralPanel } from "@/components/profile/referral-panel"
import { getStarterSlotKeys } from "@/lib/formations"

export default function CardsPage() {
  return (
    <Suspense fallback={null}>
      <CardsPageInner />
    </Suspense>
  )
}

function CardsPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { isAuthenticated, login } = useAuth()
  const { hasClaimed, cards, squad, userId } = useAppStore()
  const [selectedCard, setSelectedCard] = useState<PlayerCard | null>(null)

  // ?tab=forge deep-links into the Forge sub-tab (used by the
  // sidebar's Forge nav entry and by the legacy /burn redirect).
  const tabFromUrl: "collection" | "forge" =
    searchParams.get("tab") === "forge" ? "forge" : "collection"
  const [tab, setTab] = useState<"collection" | "forge">(tabFromUrl)
  useEffect(() => { setTab(tabFromUrl) }, [tabFromUrl])

  if (!isAuthenticated) {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-20 text-center">
        <h2 className="text-3xl font-black text-foreground mb-4">Sign in</h2>
        <p className="text-muted mb-8">Sign in to view your collection and Forge.</p>
        <Button size="lg" onClick={login}>Sign in</Button>
      </div>
    )
  }

  const starterSlots = getStarterSlotKeys((squad.formationId as string) || "1-3-3-1")
  const squadAny = squad as Record<string, unknown>
  const startersAssigned = starterSlots.filter((s) => squadAny[s] != null).length
  const worldClassCount = cards.filter((c) => c.player.rank === "world-class").length
  const eliteCount = cards.filter((c) => c.player.rank === "elite").length
  const firstTeamCount = cards.filter((c) => c.player.rank === "first-team").length
  const squadPlayerCount = cards.filter((c) => c.player.rank === "squad-player").length

  return (
    <>
      {/* Wallet strip — Card Portfolio + Cash. Anchors the top so
          the asset metrics read first; the collection grid below
          is the detail view of what those numbers describe. */}
      <div
        className="px-5 md:px-10 pt-5 md:pt-6 pb-6 border-b border-border-subtle"
        style={{
          background: `
            radial-gradient(80% 60% at 20% 0%, rgba(34,197,94,0.08) 0%, transparent 50%),
            radial-gradient(50% 60% at 90% 0%, rgba(245,182,66,0.06) 0%, transparent 60%),
            linear-gradient(180deg, var(--surface-raised) 0%, var(--surface-base) 100%)
          `,
        }}
      >
        <CardWalletBlock />
      </div>

      <div className="px-5 md:px-10 pt-6 pb-16">

        {/* No-cards state — pre-claim users land here from the mobile
            bottom-nav "Cards" tap. Steers them to /shop. */}
        {!hasClaimed && (
          <div className="bg-gradient-to-r from-primary/10 to-primary/5 border border-primary/30 rounded-lg p-6 mb-8 text-center">
            <h3 className="text-xl font-black text-foreground mb-1">Claim your free pack</h3>
            <p className="text-muted text-sm mb-4">11 random player cards — one per account.</p>
            <div className="flex justify-center gap-4 text-xs text-muted mb-4">
              <span className="text-yellow-400 font-bold">2% World Class</span>
              <span className="text-purple-400 font-bold">8% Elite</span>
              <span className="text-blue-400 font-bold">25% First Team</span>
            </div>
            <Button onClick={() => router.push("/shop")} size="lg">
              Go to Shop
            </Button>
          </div>
        )}

        {/* Tab switcher — Collection / Forge. Only renders once the
            user has cards; before that, /cards is just the empty
            wallet + claim CTA above. */}
        {cards.length > 0 && (
          <div className="flex gap-1 bg-card border border-card-border rounded-md p-1 mb-6">
            <button
              onClick={() => setTab("collection")}
              className={cn(
                "flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all",
                tab === "collection" ? "bg-primary text-brand-foreground" : "text-muted hover:text-foreground",
              )}
            >
              Collection
            </button>
            <button
              onClick={() => setTab("forge")}
              className={cn(
                "flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all",
                tab === "forge" ? "bg-red-600 text-foreground" : "text-muted hover:text-foreground",
              )}
            >
              Forge
            </button>
          </div>
        )}

        {/* Collection tab */}
        {tab === "collection" && cards.length > 0 && (
          <div className="mb-8">
            <div className="flex items-center justify-between mb-3 gap-2">
              <div className="flex gap-1.5 text-[10px] sm:text-xs overflow-x-auto min-w-0">
                {worldClassCount > 0 && (
                  <span className="bg-yellow-500/10 text-yellow-400 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-lg font-bold whitespace-nowrap">
                    {worldClassCount} WC
                  </span>
                )}
                {eliteCount > 0 && (
                  <span className="bg-purple-500/10 text-purple-400 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-lg font-bold whitespace-nowrap">
                    {eliteCount} Elite
                  </span>
                )}
                {firstTeamCount > 0 && (
                  <span className="bg-blue-500/10 text-blue-400 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-lg font-bold whitespace-nowrap">
                    {firstTeamCount} FT
                  </span>
                )}
                {squadPlayerCount > 0 && (
                  <span className="bg-slate-500/10 text-slate-400 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-lg font-bold whitespace-nowrap">
                    {squadPlayerCount} SP
                  </span>
                )}
              </div>
              <ShareProfileButton userId={userId} />
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
              {[...cards]
                .sort((a, b) => {
                  const order = { "world-class": 0, "elite": 1, "first-team": 2, "squad-player": 3 }
                  return order[a.player.rank] - order[b.player.rank]
                })
                .map((card, i) => (
                  <div key={card.id} className="card-reveal" style={{ animationDelay: `${i * 60}ms` }}>
                    <PlayerCardComponent
                      player={card.player}
                      card={card}
                      size="sm"
                      isCaptain={squad.captainCardId === card.id}
                      showPrice={card.isListed && card.listPrice != null}
                      price={card.listPrice ?? undefined}
                      onClick={() => setSelectedCard(card)}
                    />
                  </div>
                ))}
            </div>

            {/* Referral pitch sits below the grid — secondary content
                that benefits from the user having spent attention on
                their actual inventory first. */}
            {hasClaimed && (
              <div className="mt-6">
                <ReferralPanel userId={userId} />
              </div>
            )}
          </div>
        )}

        {/* Forge tab */}
        {tab === "forge" && cards.length > 0 && (
          <ForgeTab cards={cards} userId={userId} />
        )}

        {/* Contextual "finish your squad" CTA when starters aren't
            all assigned. Same logic as /profile pre-pivot. */}
        {cards.length > 0 && startersAssigned < 8 && (
          <div className="mb-20 sm:mb-0">
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => router.push("/team")}
            >
              {startersAssigned > 0 ? "Finish your squad →" : "Build your squad →"}
            </Button>
          </div>
        )}

        {selectedCard && (
          <CompositeCardModal
            card={selectedCard}
            onClose={() => setSelectedCard(null)}
          />
        )}
      </div>
    </>
  )
}
