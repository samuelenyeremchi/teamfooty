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
    // Single column at every breakpoint — desktop now uses an inline
    // top-bar primary nav (in Navbar) instead of a left rail. The
    // mobile right-drawer Sidebar is overlay-only, mounted as a
    // sibling for portal-style stacking.
    <div className="min-h-screen flex flex-col">
      <a href="#main-content" className="skip-link">Skip to content</a>

      {isPrivyConfigured() && <AuthSyncProvider />}
      <OfflineIndicator />
      <ServiceWorkerNavigator />
      <AgeGate />
      <GeoBanner />
      <OnboardingGate />
      <WelcomeBack />
      <ToastContainer />

      {/* Top chrome — renders on every breakpoint. Mobile bottom-tab
          bar lives inside Navbar (md:hidden). */}
      <Navbar />

      {/* Mobile-only right-edge drawer. Hidden on md+ via internal
          `md:hidden`. Desktop's analogous surface is the UserMenu
          dropdown anchored in the top bar. */}
      <Sidebar />

      {/* Top bar is 52px on mobile, 56px on desktop. Bottom tab bar
          is 90px (mobile only, includes 34px iOS safe-area). */}
      <main
        id="main-content"
        className="flex-1 min-w-0 pt-[52px] md:pt-[56px] pb-[90px] md:pb-0"
      >
        <RoundLockBanner />
        <ErrorBoundary>
          {children}
        </ErrorBoundary>
      </main>
    </div>
  )
}
