"use client"

import { Navbar } from "@/components/ui/navbar"
import { Sidebar } from "@/components/ui/sidebar"
import { ErrorBoundary } from "@/components/ui/error-boundary"
import { OfflineIndicator } from "@/components/ui/offline-indicator"
import { ServiceWorkerNavigator } from "@/components/notifications/sw-navigator"
import { OnboardingGate } from "@/components/onboarding/onboarding-gate"
import { AgeGate } from "@/components/onboarding/age-gate"
import { GeoBanner } from "@/components/onboarding/geo-banner"
import { WelcomeBack } from "@/components/onboarding/welcome-back"
import { LockBannerLive } from "@/components/ui/lock-banner"
import { ToastContainer } from "@/components/ui/toast-container"
import { AuthSyncProvider } from "@/lib/auth-sync"
import { PlayerOverlayProvider } from "@/lib/player-overlay-context"
import { isPrivyConfigured } from "@/lib/env"

export default function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // PlayerOverlayProvider wraps the authenticated tree so every
  // PlayerCardComponent render — team page, marketplace browse
  // rows, composite modal, collection grid, anywhere — can
  // auto-resolve INJURED / SUSPENDED overlays from
  // /api/player-status without each surface plumbing it manually.
  // Mounting at the layout means a single fetch per session.
  return (
    <PlayerOverlayProvider>
    {/* Flex row on desktop (sticky left rail + main), column on mobile
        (Navbar renders its own fixed top/bottom chrome). */}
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
          matches the navbar's intrinsic height (56px tabs + dynamic
          env(safe-area-inset-bottom)) so Android collapses to 56px
          while iOS keeps its home-indicator buffer. Desktop has no
          top/bottom chrome — the sidebar alone governs horizontal layout. */}
      <main
        id="main-content"
        className="flex-1 min-w-0 pt-[52px] md:pt-0 pb-[calc(56px+env(safe-area-inset-bottom))] md:pb-0"
      >
        {/* Sticky persistent lock countdown — renders only when within
            the visibility window (T-48h before MD1 + between rounds).
            Sticks to the top of main so it stays visible as users
            scroll. Mobile: this means it sits flush under the fixed
            navbar; desktop: at the top of the content column. */}
        <div className="sticky top-0 z-30">
          <LockBannerLive />
        </div>
        <ErrorBoundary>
          {children}
        </ErrorBoundary>
      </main>
    </div>
    </PlayerOverlayProvider>
  )
}
