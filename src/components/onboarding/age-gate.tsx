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

  // Gate shows ONLY when the server has definitively told us the user
  // hasn't accepted yet (`termsAcceptedAt === null`). Any other value
  // means either:
  //   - undefined → we haven't heard back from /api/user yet this
  //     session; don't flash the modal on reload
  //   - string → user has already accepted; terminal
  if (!isAuthenticated || !userId) return null
  if (termsAcceptedAt !== null) return null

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
    // Bottom-sheet on mobile (items-end) → centred dialog on tablet+.
    // `not-italic` defensively blocks any inherited italic from a parent
    // `.serif` ancestor — same pattern HelpModal uses.
    <div
      className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:px-4 text-left not-italic"
      role="dialog"
      aria-modal="true"
      aria-labelledby="age-gate-title"
    >
      <div
        className="w-full max-w-md bg-card border border-border-subtle shadow-2xl text-left p-5 sm:p-6 rounded-t-2xl sm:rounded-xl overflow-hidden"
        style={{
          // Subtle brand-tinted radial in the corner so the modal reads
          // as welcoming / product rather than legal-form.
          backgroundImage:
            "radial-gradient(60% 40% at 100% 0%, rgba(34,197,94,0.08) 0%, transparent 60%), radial-gradient(40% 30% at 0% 100%, rgba(245,182,66,0.05) 0%, transparent 60%)",
        }}
      >
        <div className="eyebrow mb-2">Welcome to TeamFooty</div>
        <h2
          id="age-gate-title"
          className="font-display text-text-primary text-[28px] sm:text-[32px] leading-[1.1]"
        >
          Before you play
        </h2>
        <p className="text-muted text-[13px] leading-relaxed mt-2.5 mb-5">
          TeamFooty is a fantasy football game. Two quick confirmations so you
          know what you&rsquo;re stepping into.
        </p>

        {/* Check tiles — hairline bordered, brand-tinted when ticked. Beats
            a raw checkbox on mobile (bigger tap target, clearer state). */}
        <CheckTile
          checked={ageOk}
          onChange={setAgeOk}
          title="I am 18 years or older"
          sub="Required to play. You confirm here; we don't verify ID during Season Zero."
        />

        <div className="h-2.5" />

        <CheckTile
          checked={tosOk}
          onChange={setTosOk}
          title="Season Zero is free-to-play"
          sub={
            <>
              Rewards are exclusive packs + guaranteed Elite cards —{" "}
              <span className="text-text-primary font-medium">no cash prizes</span>{" "}
              during the World Cup. The $ value shown in-app is a preview of the
              2026/27 club-season mechanic; nothing pays out in cash during WC
              2026.
            </>
          }
        />

        {error && (
          <p className="text-state-danger text-xs mt-4" role="alert">
            {error}
          </p>
        )}

        <Button onClick={handleAccept} disabled={!canSubmit} className="w-full mt-5">
          {submitting ? "Saving…" : "Accept and continue"}
        </Button>

        <p className="text-muted text-[11px] leading-snug mt-3">
          By accepting, you agree to our{" "}
          <a
            href="/terms"
            target="_blank"
            rel="noopener noreferrer"
            className="text-text-primary underline underline-offset-2 hover:text-foreground"
          >
            Terms
          </a>{" "}
          and{" "}
          <a
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="text-text-primary underline underline-offset-2 hover:text-foreground"
          >
            Privacy Policy
          </a>
          .
        </p>
        <p className="text-muted text-[11px] leading-snug mt-2 mb-1 sm:mb-0">
          Closing without accepting just asks again next login — you can still
          browse the app either way.
        </p>
      </div>
    </div>
  )
}

// Check tile — hairline bordered tap target that flips to brand-tinted when
// ticked. Used twice in the age-gate; lifts out as its own component so the
// active-state styling stays in one place.
function CheckTile({
  checked,
  onChange,
  title,
  sub,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  title: string
  sub: React.ReactNode
}) {
  return (
    <label
      className="flex items-start gap-3 p-3.5 rounded-md border cursor-pointer select-none transition-colors"
      style={{
        background: checked ? "var(--brand-soft)" : "var(--surface-elevated)",
        borderColor: checked ? "rgba(34,197,94,0.35)" : "var(--border-subtle)",
      }}
    >
      <span
        className="mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 transition-colors"
        style={{
          background: checked ? "var(--brand)" : "transparent",
          borderColor: checked ? "var(--brand)" : "var(--border-soft)",
        }}
        aria-hidden
      >
        {checked && (
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="var(--brand-foreground)" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        )}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only"
        // No aria-label override — the wrapping <label> names the
        // input from its visible content (title + subtitle), so AT
        // reads the full context, not just the headline.
      />
      <span className="min-w-0 flex-1">
        <span className="block text-text-primary text-[14px] font-semibold leading-snug">{title}</span>
        <span className="block text-muted text-[12px] leading-snug mt-1">{sub}</span>
      </span>
    </label>
  )
}
