"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import {
  X as XIcon,
  Package,
  Users as UsersIcon,
  ArrowLeftRight,
  Trophy,
  Wallet,
  ChevronLeft,
  ChevronRight,
  type LucideIcon,
} from "lucide-react"
import { useAuthFetch } from "@/lib/auth-fetch"
import { FundWallet } from "./fund-wallet"
import { PACK_SKUS } from "@/lib/packs"
import { formatUsdg } from "@/lib/utils"
import { ACTIVE_CHAIN } from "@/lib/contracts"

// Minimum horizontal drag (px) before we count a swipe as a page-change
// intent. Tuned to feel forgiving but not fire on scroll jitter.
const SWIPE_THRESHOLD = 48

/**
 * First-run coach marks. Sequential "what matters" cards that orient a
 * brand-new user to the game loop. Shows only when
 * users.onboarding_completed_at is null. Completes (or dismisses) by
 * POSTing to /api/user with action="complete-onboarding" — timestamp
 * writes are idempotent, so double-submits don't matter.
 *
 * ── Why funding comes first ──
 *
 * The old first step was "claim your free pack", which was one button
 * away. Packs are bought now, and the money moves under the user's own
 * signature, so between signing in and owning a card there is a step
 * that happens somewhere else entirely: getting USDG onto this chain.
 *
 * Leading with it is not ceremony. It is the only part of onboarding
 * that can strand someone — every other step is a link inside this app
 * — and discovering it at the checkout, after picking a pack, is the
 * worst possible moment. The step also watches the balance, so it
 * completes itself the moment funds land.
 *
 * Layout:
 *   - Progress dots at the TOP, close X top-right
 *   - Centered icon puck, title, body (or a custom panel)
 *   - Primary CTA (deep-links to the target page, or advances)
 *   - Back (bottom-left) / Next (bottom-right) secondary nav
 */

interface Step {
  title: string
  body: string
  /** Deep-link CTA. Omit for a step whose primary action is just
   *  "carry on" — the funding step, which has nowhere to send you. */
  cta?: { label: string; href: string }
  Icon: LucideIcon
  /** Tint token applied to the icon puck. Maps to one of the rank /
   *  position / brand CSS variables so it themes cleanly. */
  tint: string
  /** Extra panel rendered under the body. */
  render?: (ctx: { advance: () => void }) => React.ReactNode
}

const STARTER = PACK_SKUS.starter

const STEPS: Step[] = [
  {
    Icon: Wallet,
    tint: "var(--brand)",
    title: "Fund your wallet",
    body: `Cards are bought with USDG on ${ACTIVE_CHAIN.name}. Send some to the address below — nothing here is free, and nothing here is expensive.`,
    render: ({ advance }) => <FundWallet onFunded={advance} />,
  },
  {
    Icon: Package,
    tint: "var(--rank-firstteam)",
    title: "Buy a Starter Pack",
    body: `${STARTER.cards} player cards for ${formatUsdg(STARTER.price)}, one per account. Every position covered, so you can field a full squad the moment you open it.`,
    cta: { label: "Go to the shop", href: "/shop" },
  },
  {
    Icon: UsersIcon,
    tint: "var(--rank-elite)",
    title: "Six competitions, one collection",
    body: "Every card works in every comp. Build a lineup for Pep's Madness across the top five leagues and Carlo's Stoicism in the UCL, then pick specialists for the four stat comps. Stat picks are pre-filled — adjust them on TEAM.",
    cta: { label: "Set up my team", href: "/team" },
  },
  {
    Icon: ArrowLeftRight,
    tint: "var(--rank-worldclass)",
    title: "Trade for fit, not rating",
    body: "A busy keeper at a mid-table club outscores a clean-sheet keeper in Thibaut's Wall. Cards stay in your own wallet and sell peer-to-peer — you sign the trade, not us.",
    cta: { label: "Browse the market", href: "/marketplace" },
  },
  {
    Icon: Trophy,
    tint: "var(--rank-worldclass)",
    title: "Play for the pool",
    body: "Top finishers in each competition split its USDG prize pool, funded by 90% of every marketplace fee. Points accrue separately for showing up — streaks, achievements, milestones — and never expire.",
    cta: { label: "Read the rules", href: "/rules" },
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

  /** Move to the next step, or finish on the last one. Passed to step
   *  panels so the funding step can advance itself when money lands. */
  const advance = useCallback(() => {
    setStep((s) => (s < STEPS.length - 1 ? s + 1 : s))
  }, [])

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
  const isFirst = step === 0
  const isLast = step === STEPS.length - 1
  const { Icon } = current

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-step-title"
    >
      <div
        className="bg-card border border-card-border rounded-xl shadow-2xl max-w-md w-full px-6 pt-5 pb-6 relative"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {/* Top bar — progress dots centered, close-X on the right.
            Dots moved here from the bottom per onboarding UX norm; the
            eye naturally hits "where am I" before content. */}
        <div className="flex items-center justify-center relative mb-6">
          <div className="flex gap-1.5" role="tablist" aria-label="Onboarding progress">
            {STEPS.map((_, i) => (
              <button
                key={i}
                type="button"
                role="tab"
                aria-selected={i === step}
                aria-label={`Step ${i + 1} of ${STEPS.length}`}
                onClick={() => setStep(i)}
                className={`h-1.5 rounded-full transition-all ${
                  i === step ? "w-8 bg-primary" : "w-1.5 bg-foreground/15 hover:bg-foreground/30"
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => finish()}
            aria-label="Skip onboarding"
            className="absolute right-0 top-1/2 -translate-y-1/2 text-muted hover:text-foreground transition-colors p-1 -m-1"
          >
            <XIcon className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Centered icon puck — slightly smaller than the old w-20 emoji,
            tint varies per step so the four steps feel distinct. */}
        <div className="flex justify-center mb-5">
          <div
            className="w-14 h-14 rounded-xl flex items-center justify-center"
            style={{ backgroundColor: `color-mix(in oklch, ${current.tint} 18%, transparent)` }}
            aria-hidden
          >
            <Icon className="w-7 h-7" strokeWidth={1.75} style={{ color: current.tint }} />
          </div>
        </div>

        {/* Centered title + body */}
        <h2
          id="onboarding-step-title"
          className="font-display text-foreground text-2xl font-bold leading-tight mb-3 text-center tracking-tight"
        >
          {current.title}
        </h2>

        <p className="text-muted text-sm leading-relaxed mb-6 text-center px-2">
          {current.body}
        </p>

        {/* Custom panel, for the steps whose content is more than prose. */}
        {current.render && (
          <div className="mb-6">{current.render({ advance })}</div>
        )}

        {/* Primary CTA. Steps with a link land the user on the actual
            page and end onboarding there; a step without one just moves
            on, because leaving the flow to do nothing would be worse
            than staying in it. */}
        <button
          type="button"
          onClick={() => (current.cta ? finish(current.cta.href) : advance())}
          className="w-full bg-primary hover:bg-brand-emphasis text-primary-foreground font-semibold py-3 rounded-md transition-colors mb-4"
        >
          {current.cta?.label ?? (isLast ? "Done" : "Next")}
        </button>

        {/* Split secondary nav — Back on the left, Next on the right.
            Both stay visible across steps so the spacing doesn't jump;
            first step disables Back rather than hiding it. */}
        <div className="flex items-center justify-between text-sm">
          <button
            type="button"
            onClick={() => setStep(step - 1)}
            disabled={isFirst}
            className="inline-flex items-center gap-1 text-muted hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            aria-label="Previous step"
          >
            <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
            Back
          </button>
          <button
            type="button"
            onClick={() => (isLast ? finish() : setStep(step + 1))}
            className="inline-flex items-center gap-1 text-muted hover:text-foreground transition-colors"
            aria-label={isLast ? "Finish onboarding" : "Next step"}
          >
            {isLast ? "Done" : "Next"}
            <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </div>
  )
}
