"use client"

import { useState, useEffect } from "react"
import { useAppStore } from "@/lib/store"
import { CoachMarks } from "./coach-marks"

/**
 * Decides whether to render the first-run coach marks. Reads onboarding
 * state + userId from the Zustand store; hides itself once either the
 * state says "already onboarded" or the component's own "finished" flag
 * flips after dismiss.
 *
 * Mounted once at the (app) layout.
 */
export function OnboardingGate() {
  const userId = useAppStore((s) => s.userId)
  const onboardingCompleted = useAppStore((s) => s.onboardingCompleted)
  const isAuthenticated = useAppStore((s) => s.isAuthenticated)
  const [dismissed, setDismissed] = useState(false)

  // Reset the dismissed flag if the user signs out + signs back in, or
  // otherwise triggers an auth-state change. Prevents carrying a stale
  // "dismissed" from a previous session into the next account's UX.
  useEffect(() => {
    if (!isAuthenticated) setDismissed(false)
  }, [isAuthenticated])

  if (!isAuthenticated) return null
  if (dismissed) return null

  return (
    <CoachMarks
      userId={userId}
      hasCompletedOnboarding={onboardingCompleted}
      onFinished={() => {
        setDismissed(true)
        // Optimistically reflect the completion in the store so other
        // surfaces that also gate on this (referrals, tooltips, etc.)
        // don't re-trigger before the server round-trip lands.
        useAppStore.setState({ onboardingCompleted: true })
      }}
    />
  )
}
