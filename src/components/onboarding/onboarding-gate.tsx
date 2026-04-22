"use client"

import { useState } from "react"
import { useAppStore } from "@/lib/store"
import { CoachMarks } from "./coach-marks"

/**
 * Decides whether to render the first-run coach marks. Reads onboarding
 * state + userId from the Zustand store; hides itself once either the
 * state says "already onboarded" or the component's own "finished" flag
 * flips after dismiss.
 *
 * Sign-out handling is delegated to React by keying the inner component
 * on the userId. When the user signs out and back in (even as a different
 * account), React unmounts the old instance and mounts a fresh one with
 * `dismissed = false`. No ref-during-render dance, no cascade.
 */
export function OnboardingGate() {
  const userId = useAppStore((s) => s.userId)
  const isAuthenticated = useAppStore((s) => s.isAuthenticated)
  if (!isAuthenticated || !userId) return null
  // Keying on userId remounts the inner dismissable gate fresh whenever
  // the account changes, so stale `dismissed` state never carries over.
  return <OnboardingGateInner key={userId} userId={userId} />
}

function OnboardingGateInner({ userId }: { userId: string }) {
  const onboardingCompleted = useAppStore((s) => s.onboardingCompleted)
  const [dismissed, setDismissed] = useState(false)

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
