"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useAuthFetch } from "@/lib/auth-fetch"

// Minimum horizontal drag (px) before we count a swipe as a page-change
// intent. Tuned to feel forgiving but not fire on scroll jitter.
const SWIPE_THRESHOLD = 48

/**
 * First-run coach marks. Four sequential "what matters" cards that orient
 * a brand-new user to the game loop. Shows only when users.onboarding_
 * completed_at is null. Completes (or dismisses) by POSTing to
 * /api/user with action="complete-onboarding" — timestamp writes are
 * idempotent so double-submits don't matter.
 *
 * Intentionally NOT tied to router navigation. Each step is a fat card
 * with a CTA that deep-links to the relevant page; clicking a CTA finishes
 * onboarding and routes in one shot.
 */

interface Step {
  emoji: string
  title: string
  body: string
  cta: { label: string; href: string }
}

const STEPS: Step[] = [
  {
    emoji: "🎴",
    title: "Claim your free pack",
    body: "11 player cards, one per account. This is your starting 11 — rare pulls are your headline cards, common pulls are your depth.",
    cta: { label: "Claim my pack →", href: "/profile" },
  },
  {
    emoji: "⚽",
    title: "Build your squad",
    body: "8 starters earn points, 3 bench players are your safety net. Pick a captain — their points get multiplied by 1.5×.",
    cta: { label: "Build squad →", href: "/team" },
  },
  {
    emoji: "📈",
    title: "Trade, barter, top the board",
    body: "Spot undervalued players. Swap cards directly or make offers on the marketplace. Barter is zero-fee — pure craft.",
    cta: { label: "Open marketplace →", href: "/marketplace" },
  },
  {
    emoji: "🏆",
    title: "Season Zero rewards",
    body: "Top performers earn exclusive packs + guaranteed Elite cards for next season. The Season Pool ticks up — watch it to see how the 2026/27 cash mechanic will work.",
    cta: { label: "See the rules →", href: "/rules" },
  },
]

interface CoachMarksProps {
  userId: string | null
  hasCompletedOnboarding: boolean | null
  /** Called after the user completes or dismisses. Parent can then stop mounting the component. */
  onFinished: () => void
}

export function CoachMarks({ userId, hasCompletedOnboarding, onFinished }: CoachMarksProps) {
  const router = useRouter()
  const authFetch = useAuthFetch()
  const [step, setStep] = useState(0)
  const [persisting, setPersisting] = useState(false)

  const finish = useCallback(async (href?: string) => {
    if (persisting) return
    setPersisting(true)
    // Fire-and-forget the persist — the UX shouldn't wait for network.
    // We optimistically dismiss; a retry on next visit is harmless (the
    // server update is idempotent via timestamp).
    if (userId) {
      authFetch("/api/user", {
        method: "POST",
        body: JSON.stringify({ action: "complete-onboarding", userId }),
      }).catch(() => {
        // Silently retry-on-next-mount if the network call fails.
      })
    }
    onFinished()
    if (href) router.push(href)
  }, [persisting, userId, authFetch, onFinished, router])

  // Keyboard navigation: Esc skips, Arrow keys cycle.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish()
      else if (e.key === "ArrowRight" && step < STEPS.length - 1) setStep(step + 1)
      else if (e.key === "ArrowLeft" && step > 0) setStep(step - 1)
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [step, finish])

  // Touch swipe: left swipe → next, right swipe → back. Only the starting
  // X matters; we compare against final X on touchend. Vertical scroll is
  // left alone (we never preventDefault on touchmove).
  const touchStartX = useRef<number | null>(null)
  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartX.current
    touchStartX.current = null
    if (start === null) return
    const endX = e.changedTouches[0]?.clientX
    if (endX === undefined) return
    const dx = endX - start
    if (Math.abs(dx) < SWIPE_THRESHOLD) return
    if (dx < 0 && step < STEPS.length - 1) setStep(step + 1)
    else if (dx > 0 && step > 0) setStep(step - 1)
  }

  // Respect server-side state: don't render if the user has already
  // completed onboarding, or while we're still loading that state.
  if (hasCompletedOnboarding !== false) return null
  if (!userId) return null

  const current = STEPS[step]
  const isLast = step === STEPS.length - 1

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 text-left"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-step-title"
    >
      <div
        className="bg-card border border-card-border rounded-2xl shadow-xl max-w-md w-full p-6 relative text-left"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {/* Skip */}
        <button
          type="button"
          onClick={() => finish()}
          className="absolute top-3 right-3 text-muted hover:text-foreground transition-colors text-xs"
          aria-label="Skip onboarding"
        >
          Skip
        </button>

        {/* Emoji */}
        <div className="text-5xl mb-3">{current.emoji}</div>

        <h2 id="onboarding-step-title" className="text-foreground text-2xl font-black leading-tight mb-2">
          {current.title}
        </h2>

        <p className="text-muted text-sm leading-relaxed mb-6">{current.body}</p>

        {/* CTA */}
        <button
          type="button"
          onClick={() => finish(current.cta.href)}
          className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold py-3 rounded-xl transition-colors mb-4"
        >
          {current.cta.label}
        </button>

        {/* Step dots + nav */}
        <div className="flex items-center justify-between">
          <div className="flex gap-1.5">
            {STEPS.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setStep(i)}
                aria-label={`Go to step ${i + 1}`}
                className={`h-1.5 rounded-full transition-all ${
                  i === step ? "w-6 bg-primary" : "w-1.5 bg-muted/40"
                }`}
              />
            ))}
          </div>
          <div className="flex gap-2 text-xs">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep(step - 1)}
                className="text-muted hover:text-foreground transition-colors"
              >
                ← Back
              </button>
            )}
            {!isLast && (
              <button
                type="button"
                onClick={() => setStep(step + 1)}
                className="text-muted hover:text-foreground transition-colors"
              >
                Next →
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
