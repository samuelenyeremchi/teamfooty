"use client"

import { Navbar } from "@/components/ui/navbar"
import { ErrorBoundary } from "@/components/ui/error-boundary"
import { OfflineIndicator } from "@/components/ui/offline-indicator"
import { ServiceWorkerNavigator } from "@/components/notifications/sw-navigator"
import { OnboardingGate } from "@/components/onboarding/onboarding-gate"
import { AgeGate } from "@/components/onboarding/age-gate"
import { GeoBanner } from "@/components/onboarding/geo-banner"
import { AuthSyncProvider } from "@/lib/auth-sync"
import { isPrivyConfigured } from "@/lib/env"

export default function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen">
      {/* Only mount AuthSyncProvider when Privy is configured */}
      {isPrivyConfigured() && <AuthSyncProvider />}
      <OfflineIndicator />
      <ServiceWorkerNavigator />
      {/* AgeGate blocks UI until the 18+ / free-to-play notice is
          acknowledged. OnboardingGate only fires AFTER that, since the
          gate flips termsAcceptedAt which the next /api/user sync reads. */}
      <AgeGate />
      <GeoBanner />
      <OnboardingGate />
      <Navbar />
      <main className="pt-16 pb-20 md:pb-8">
        <ErrorBoundary>
          {children}
        </ErrorBoundary>
      </main>
    </div>
  )
}
