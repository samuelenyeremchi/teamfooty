"use client"

// /profile — the user's progression hub.
//
// Post-IA-pivot, Profile is *identity + progression*, not asset
// inventory. Cards and Forge moved to /cards; what stays here:
//
//   1. Identity bar — avatar, display name, share button.
//   2. TfBalanceBlock — $TF balance + streak position + achievements
//      count. The "what have you earned" pane.
//   3. ProfileCompMosaic — per-comp standings (Points / Cards / Pool /
//      Tier), comp dropdown drives the figures.
//   4. StreakDetail — milestone preview rail (Day 3/7/14/21/30 with
//      $TF rewards).
//   5. AchievementsGallery — unlocked vs locked tiles from the
//      seeded catalog.
//   6. EarningsSection — settlements history.
//   7. RewardsTab — sealed reward packs (top-N tournament finishes).
//
// The legacy `?tab=forge` and `?tab=rewards` query params are
// still honoured: `?tab=forge` redirects to /cards?tab=forge so
// sidebar deep-links keep working without a 404; `?tab=rewards`
// scrolls to the Rewards section.

import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { RewardsTab } from "@/components/profile/rewards-tab"
import { ProfileCompMosaic } from "@/components/profile/comp-mosaic"
import { EarningsSection } from "@/components/profile/earnings-section"
import { AchievementsGallery } from "@/components/profile/achievements-gallery"
import { StreakDetail } from "@/components/profile/streak-detail"
import { TfBalanceBlock } from "@/components/wallet/tf-balance-block"
import { Button } from "@/components/ui/button"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect } from "react"
import { ShareProfileButton } from "@/components/profile/share-profile-button"
import { getStarterSlotKeys } from "@/lib/formations"
import { UserAvatar } from "@/components/ui/user-avatar"

export default function ProfilePage() {
  return (
    <Suspense fallback={null}>
      <ProfilePageInner />
    </Suspense>
  )
}

function ProfilePageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { isAuthenticated, login, isDemoMode, displayName } = useAuth()
  const { hasClaimed, cards, squad, userPoints, userId, avatarUrl } = useAppStore()

  // Back-compat: any deep-link to /profile?tab=forge from older
  // surfaces (sidebar nav before the swap, notification deep-links,
  // bookmarks) should land on /cards now. Replace the URL so the
  // user sees their forge state on the new route without a flash
  // of profile content.
  useEffect(() => {
    if (searchParams.get("tab") === "forge") {
      router.replace("/cards?tab=forge")
    }
  }, [searchParams, router])

  if (!isAuthenticated) {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-20 text-center">
        <div className="text-6xl mb-6">&#128100;</div>
        <h2 className="text-3xl font-black text-foreground mb-4">Sign in</h2>
        <p className="text-muted mb-8">Sign in to view your profile, achievements, and rewards.</p>
        <Button size="lg" onClick={login}>Sign in</Button>
      </div>
    )
  }

  const starterSlots = getStarterSlotKeys((squad.formationId as string) || "1-3-3-1")
  const squadAny = squad as Record<string, unknown>
  const startersAssigned = starterSlots.filter((s) => squadAny[s] != null).length
  const benchSlots = (squad.bench as (string | null)[]) || []
  const benchFilled = benchSlots.filter(Boolean).length

  return (
    <>
      {/* Identity bar + progression strip. Same hero background
          treatment the pre-pivot Profile had, repurposed for the
          progression-focused content. */}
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
        {/* Identity row — avatar, display name, share button.
            Replaces the implicit "you're on your own profile"
            inference with an explicit small header. */}
        <div className="flex items-center gap-3 mb-5">
          <UserAvatar src={avatarUrl} name={displayName} size="md" />
          <div className="flex-1 min-w-0">
            <p className="font-display text-xl md:text-2xl text-text-primary tracking-tight truncate">
              {displayName ?? "Manager"}
            </p>
            {isDemoMode && <p className="eyebrow mt-0.5">Demo mode</p>}
          </div>
          <ShareProfileButton userId={userId} />
        </div>

        {/* Progression strip — $TF balance + streak + achievements. */}
        <TfBalanceBlock />

        {/* Per-comp standings mosaic — Points / Cards / Pool / Tier. */}
        <div className="mt-5 md:mt-7">
          <ProfileCompMosaic
            cards={cards}
            startersAssigned={startersAssigned}
            benchFilled={benchFilled}
            userPoints={userPoints}
          />
        </div>
      </div>

      <div className="px-5 md:px-10 pt-6 pb-16 space-y-6 md:space-y-8">

        {/* Empty-state nudge for users with no cards yet — they're
            on Profile but haven't started playing. Route them to
            Shop to claim. */}
        {!hasClaimed && (
          <div className="bg-gradient-to-r from-primary/10 to-primary/5 border border-primary/30 rounded-lg p-6 text-center">
            <h3 className="text-xl font-black text-foreground mb-1">Start playing</h3>
            <p className="text-muted text-sm mb-4">Claim your free pack to unlock achievements and start earning $TF.</p>
            <Button onClick={() => router.push("/shop")} size="lg">
              Go to Shop
            </Button>
          </div>
        )}

        {/* Streak detail + Achievements gallery. The two progression
            surfaces that didn't exist pre-pivot. */}
        <StreakDetail />
        <AchievementsGallery />

        {/* Earnings — settlement payout history (in $TF). Empty
            pre-tournament; populates as comps settle. */}
        <EarningsSection />

        {/* Rewards — sealed packs from finished tournaments. Empty
            until distribute-prizes runs after a tournament final;
            claimed packs land here and stay sealed until next
            season's kickoff. */}
        <section className="bg-card border border-card-border rounded-lg p-5 md:p-6">
          <h2 className="font-display text-xl md:text-2xl text-text-primary tracking-tight mb-3">
            Rewards
          </h2>
          <RewardsTab />
        </section>

        {/* If the user has cards but hasn't completed their squad,
            steer them to /team. Same nudge that lived on the old
            profile. */}
        {cards.length > 0 && startersAssigned < 8 && (
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => router.push("/team")}
          >
            {startersAssigned > 0 ? "Finish your squad →" : "Build your squad →"}
          </Button>
        )}
      </div>
    </>
  )
}
