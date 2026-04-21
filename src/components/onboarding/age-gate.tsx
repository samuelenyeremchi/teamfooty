"use client"

import { useState } from "react"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { Button } from "@/components/ui/button"

/**
 * First-login age gate + free-to-play acknowledgement.
 *
 * Renders a dismissible modal (though it HAS to be checked + accepted —
 * can't Esc / backdrop-close until the checkboxes are ticked). Writes
 * `users.age_confirmed_at` + `users.tos_accepted_at` via the /api/user
 * `accept-terms` action, then flips local store state so the modal
 * doesn't re-render for this session.
 *
 * No hard block on continued usage — if the user closes the tab without
 * accepting, they see the modal again on next login. Launch-week legal
 * posture per the sprint plan: informational only.
 */
export function AgeGate() {
  const userId = useAppStore((s) => s.userId)
  const termsAcceptedAt = useAppStore((s) => s.termsAcceptedAt)
  const isAuthenticated = useAppStore((s) => s.isAuthenticated)

  const authFetch = useAuthFetch()

  const [ageOk, setAgeOk] = useState(false)
  const [tosOk, setTosOk] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Gate only shows if the user is signed in AND the server hasn't given us
  // a timestamp yet. `termsAcceptedAt` null = server returned null (not yet
  // accepted); undefined = never synced — hide until we know.
  if (!isAuthenticated || !userId) return null
  if (termsAcceptedAt) return null

  const canSubmit = ageOk && tosOk && !submitting

  const handleAccept = async () => {
    if (!canSubmit) return
    setSubmitting(true)
    setError(null)
    try {
      const r = await authFetch("/api/user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "accept-terms", userId }),
      })
      const data = await r.json().catch(() => null)
      if (!r.ok || !data?.success) {
        setError(data?.error || "Couldn't save. Try again.")
        setSubmitting(false)
        return
      }
      // Optimistically flip store so the modal unmounts before the next
      // /api/user round-trip.
      useAppStore.setState({ termsAcceptedAt: data.acceptedAt ?? new Date().toISOString() })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error")
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-center justify-center px-4 text-left"
      role="dialog"
      aria-modal="true"
      aria-labelledby="age-gate-title"
    >
      <div className="max-w-md w-full bg-card border border-card-border rounded-2xl p-6 shadow-2xl text-left">
        <h2 id="age-gate-title" className="text-foreground font-black text-xl mb-1">
          Before you play
        </h2>
        <p className="text-muted text-sm mb-5">
          TeamFooty is a fantasy football game. Two quick confirmations so you know what you&rsquo;re stepping into.
        </p>

        <label className="flex items-start gap-3 mb-3 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={ageOk}
            onChange={(e) => setAgeOk(e.target.checked)}
            className="mt-1 w-4 h-4 accent-primary shrink-0"
            aria-label="I am 18 or older"
          />
          <span className="text-foreground text-sm leading-snug">
            I am <strong>18 years or older</strong>.
          </span>
        </label>

        <label className="flex items-start gap-3 mb-5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={tosOk}
            onChange={(e) => setTosOk(e.target.checked)}
            className="mt-1 w-4 h-4 accent-primary shrink-0"
            aria-label="I understand Season Zero is free-to-play"
          />
          <span className="text-foreground text-sm leading-snug">
            I understand <strong>Season Zero (WC 2026) is free-to-play</strong>. Rewards are exclusive packs + guaranteed Elite cards — <strong>no cash prizes</strong> during the World Cup. The $ value shown in-app is a preview of the 2026/27 club-season mechanic; nothing pays out in cash during WC 2026.
          </span>
        </label>

        {error && (
          <p className="text-state-danger text-xs mb-3" role="alert">{error}</p>
        )}

        <Button
          onClick={handleAccept}
          disabled={!canSubmit}
          className="w-full"
        >
          {submitting ? "Saving…" : "Accept and continue"}
        </Button>

        <p className="text-muted text-[11px] leading-snug mt-3">
          You can still browse the app if you close this — we&rsquo;ll ask again next time you sign in.
        </p>
      </div>
    </div>
  )
}
