"use client"

import { Hero } from "@/components/landing/hero"
import { HowItWorks } from "@/components/landing/how-it-works"
import { Features } from "@/components/landing/features"
import { Footer } from "@/components/landing/footer"
import { Dashboard } from "@/components/dashboard/dashboard"
import { Navbar } from "@/components/ui/navbar"
import { OnboardingGate } from "@/components/onboarding/onboarding-gate"
import { isPrivyConfigured } from "@/lib/env"
import { AuthSyncProvider } from "@/lib/auth-sync"
import { useAuth } from "@/lib/auth"

function HomeContent() {
  const { isAuthenticated, login } = useAuth()

  // Authenticated users see the dashboard. OnboardingGate piggybacks on
  // this branch so the first-run walkthrough fires on the page new users
  // actually land on after sign-up — not buried behind a /profile click.
  if (isAuthenticated) {
    return (
      <div className="min-h-screen">
        <a href="#main-content" className="skip-link">Skip to content</a>
        <OnboardingGate />
        <Navbar />
        <main id="main-content" className="pt-16 pb-20 md:pb-8">
          <Dashboard />
        </main>
      </div>
    )
  }

  // Guests see the landing page. Marketplace/Leaderboard links trigger
  // sign-in instead of navigating to the auth wall — no rage-clicks.
  return (
    <>
      <a href="#main-content" className="skip-link">Skip to content</a>
      <main id="main-content" className="min-h-screen">
        <nav aria-label="Main" className="fixed top-0 left-0 right-0 z-40 bg-background/60 backdrop-blur-xl border-b border-card-border/50">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="flex items-center justify-between h-16">
              <span className="text-xl font-black text-foreground">
                Team<span className="text-primary">Footy</span>
              </span>
              <div className="hidden sm:flex items-center gap-6 text-sm text-muted">
                <a href="#how-it-works" className="hover:text-foreground transition-colors">How it works</a>
                <button
                  type="button"
                  onClick={login}
                  className="hover:text-foreground transition-colors"
                  title="Sign in to browse the marketplace"
                >
                  Marketplace
                </button>
                <button
                  type="button"
                  onClick={login}
                  className="hover:text-foreground transition-colors"
                  title="Sign in to view the leaderboard"
                >
                  Leaderboard
                </button>
              </div>
              <button
                type="button"
                onClick={login}
                className="bg-primary text-primary-foreground px-5 py-2 rounded-md font-semibold text-sm hover:bg-brand-emphasis transition-colors btn-glow"
              >
                Get started
              </button>
            </div>
          </div>
        </nav>
        <Hero />
        <HowItWorks />
        <Features />
        <Footer />
      </main>
    </>
  )
}

export default function Home() {
  return (
    <>
      {isPrivyConfigured() && <AuthSyncProvider />}
      <HomeContent />
    </>
  )
}
