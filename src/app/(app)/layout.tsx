"use client"

import { Navbar } from "@/components/ui/navbar"
import { Sidebar } from "@/components/ui/sidebar"
import { RightRail } from "@/components/ui/right-rail"
import { ErrorBoundary } from "@/components/ui/error-boundary"
import { OfflineIndicator } from "@/components/ui/offline-indicator"
import { ServiceWorkerNavigator } from "@/components/notifications/sw-navigator"
import { OnboardingGate } from "@/components/onboarding/onboarding-gate"
import { AgeGate } from "@/components/onboarding/age-gate"
import { GeoBanner } from "@/components/onboarding/geo-banner"
import { WelcomeBack } from "@/components/onboarding/welcome-back"
import { RoundLockBanner } from "@/components/onboarding/round-lock-banner"
import { ToastContainer } from "@/components/ui/toast-container"
import { AuthSyncProvider } from "@/lib/auth-sync"
import { isPrivyConfigured } from "@/lib/env"

export default function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    // Flex row on desktop (sticky left rail + main), column on mobile
    // (Navbar renders its own fixed top/bottom chrome).
    <div className="min-h-screen flex flex-col md:flex-row">
      <a href="#main-content" className="skip-link">Skip to content</a>

      {isPrivyConfigured() && <AuthSyncProvider />}
      <OfflineIndicator />
      <ServiceWorkerNavigator />
      <AgeGate />
      <GeoBanner />
      <OnboardingGate />
      <WelcomeBack />
      <ToastContainer />

      {/* Desktop persistent left rail + mobile-only right drawer (both
          mounted by Sidebar; the rail uses `hidden md:flex` and the
          drawer uses `md:hidden`). */}
      <Sidebar />

      {/* Mobile chrome — top bar + bottom tab bar (both `md:hidden`). */}
      <Navbar />

      {/* Top bar clearance on mobile only (52px). Bottom tab bar clearance
          on mobile only (90px including iOS safe-area). Desktop has no
          top/bottom chrome — the sidebar alone governs horizontal layout. */}
      <main
        id="main-content"
        className="flex-1 min-w-0 pt-[52px] md:pt-0 pb-[90px] md:pb-0"
      >
        <RoundLockBanner />
        <ErrorBoundary>
          {children}
        </ErrorBoundary>
      </main>

      {/* Desktop-only right context rail. Live event feed + pinned
          ONE-THING decision card. Hidden below lg (≥1024px) so mobile
          and tablet keep the existing single-column flow. */}
      <RightRail />
    </div>
  )
}
