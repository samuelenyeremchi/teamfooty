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
    // Flex row on desktop: sticky sidebar + main. Column on mobile: the
    // Navbar renders its own fixed top/bottom chrome; main just needs to
    // clear those.
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Skip-link — first focusable element on the page. Lets keyboard
          users bypass the nav chrome and land directly in content. */}
      <a href="#main-content" className="skip-link">Skip to content</a>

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
      <WelcomeBack />
      <ToastContainer />

      {/* Desktop persistent left rail (hidden below md). */}
      <Sidebar />

      {/* Mobile chrome — top bar + bottom nav (both `md:hidden`). */}
      <Navbar />

      {/* `pt-[52px]` clears the glass-backed mobile top bar (new v2
          mobile chrome); desktop has no top bar so the sidebar alone
          governs horizontal layout. `pb-[90px]` clears the iOS-style
          mobile bottom tab bar (56px interactive + 34px safe-area
          strip); desktop gets `pb-0`. */}
      <main
        id="main-content"
        className="flex-1 min-w-0 pt-[52px] md:pt-0 pb-[90px] md:pb-0"
      >
        {/* Round-lock banner sits at the top of <main> so it pins
            below the mobile top chrome and above page content. Auto
            hides when >4h to next lock or once the active round
            settles. */}
        <RoundLockBanner />
        <ErrorBoundary>
          {children}
        </ErrorBoundary>
      </main>
    </div>
  )
}
