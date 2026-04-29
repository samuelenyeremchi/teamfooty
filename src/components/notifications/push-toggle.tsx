"use client"

import { useEffect, useState } from "react"
import { useAuthFetch } from "@/lib/auth-fetch"
import {
  currentPermission,
  isPushSupported,
  needsIOSPwaInstall,
  subscribeToPush,
  unsubscribeFromPush,
} from "@/lib/push-client"

type UiState = "loading" | "unsupported" | "ios-needs-install" | "idle" | "granted" | "denied" | "pending"

interface PushToggleProps {
  userId: string | null
  /** If true, hide the component entirely until the user has a pack / is onboarded.
   *  Lets the profile page tuck this into the right onboarding moment. */
  hideBeforeClaim?: boolean
  hasClaimed?: boolean
}

export function PushToggle({ userId, hideBeforeClaim = false, hasClaimed = true }: PushToggleProps) {
  const authFetch = useAuthFetch()
  const [state, setState] = useState<UiState>("loading")
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  // One-shot capability probe on mount: read browser permission state
  // and snap UI to match. React 19's set-state-in-effect lint flags this
  // as a potential cascade, but it's a single probe → single state set
  // → done. Documented per-line rather than rewrapped in useReducer.
  useEffect(() => {
    if (!isPushSupported()) {
      // On iOS Safari (non-PWA), push isn't supported until the user
      // installs to Home Screen and opens the standalone PWA. Surface
      // an "install" prompt instead of silently disappearing.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState(needsIOSPwaInstall() ? "ios-needs-install" : "unsupported")
      return
    }
    const perm = currentPermission()
    if (perm === "granted") {

      setState("granted")
    } else if (perm === "denied") {

      setState("denied")
    } else {

      setState("idle")
    }
  }, [])

  if (state === "unsupported") {
    return null  // Silently hide on non-iOS devices that don't support web push.
  }
  if (hideBeforeClaim && !hasClaimed) return null
  if (!userId) return null

  if (state === "ios-needs-install") {
    return (
      <div className="bg-card border border-card-border rounded-xl p-3">
        <div className="flex items-start gap-2">
          <span className="text-lg shrink-0 leading-none mt-0.5">🔔</span>
          <div className="min-w-0">
            <p className="text-foreground text-sm font-semibold">
              Get match alerts on iPhone
            </p>
            <p className="text-muted text-[11px] leading-tight mt-0.5">
              Web push on iPhone needs TeamFooty added to your Home Screen first.
            </p>
            <ol className="text-muted text-[11px] leading-snug mt-2 space-y-0.5 list-decimal list-inside">
              <li>Tap the <span className="text-foreground/85 font-semibold">Share</span> icon at the bottom of Safari</li>
              <li>Choose <span className="text-foreground/85 font-semibold">Add to Home Screen</span></li>
              <li>Open TeamFooty from your Home Screen, then enable alerts here</li>
            </ol>
            <p className="mono text-[9px] text-muted/70 tracking-widest uppercase mt-2">
              Requires iOS 16.4 or later
            </p>
          </div>
        </div>
      </div>
    )
  }

  async function handleEnable() {
    if (!userId) return
    setPending(true)
    setMessage(null)
    const result = await subscribeToPush(userId, authFetch)
    if (result.ok) {
      setState("granted")
      setMessage("Notifications on")
    } else {
      setState(result.reason === "denied" ? "denied" : "idle")
      setMessage(errorMessage(result.reason))
    }
    setPending(false)
    setTimeout(() => setMessage(null), 3500)
  }

  async function handleDisable() {
    setPending(true)
    setMessage(null)
    const ok = await unsubscribeFromPush(authFetch)
    setState(ok ? "idle" : "granted")
    setMessage(ok ? "Notifications off" : "Could not disable")
    setPending(false)
    setTimeout(() => setMessage(null), 3500)
  }

  return (
    <div className="bg-card border border-card-border rounded-xl p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-lg">{state === "granted" ? "🔔" : "🔕"}</span>
          <div className="min-w-0">
            <p className="text-foreground text-sm font-semibold truncate">
              {state === "granted" ? "Match alerts on" : "Get match alerts"}
            </p>
            {/* Subtitle only when there's something genuinely actionable
                — the granted / idle "we'll ping you" / "know the moment"
                lines were redundant explainers (everyone knows what
                match alerts are). Denied state keeps its line because
                it tells the user how to recover. */}
            {state === "denied" && (
              <p className="text-muted text-[11px] leading-tight">
                You blocked notifications. Allow them in your browser settings.
              </p>
            )}
          </div>
        </div>
        <div className="shrink-0">
          {state === "granted" ? (
            <button
              onClick={handleDisable}
              disabled={pending}
              className="text-xs text-muted hover:text-foreground transition-colors disabled:opacity-50"
            >
              Turn off
            </button>
          ) : state === "denied" ? (
            <span className="text-xs text-muted">Blocked</span>
          ) : (
            <button
              onClick={handleEnable}
              disabled={pending || state === "loading"}
              className="bg-primary/90 hover:bg-primary text-primary-foreground text-xs font-semibold px-3 py-1.5 rounded-lg disabled:opacity-50"
            >
              {pending ? "…" : "Enable"}
            </button>
          )}
        </div>
      </div>
      {message && (
        <p
          className={`text-[11px] mt-2 ${
            state === "granted" ? "text-primary" : "text-amber-400"
          }`}
          role="status"
        >
          {message}
        </p>
      )}
    </div>
  )
}

function errorMessage(reason?: string): string {
  switch (reason) {
    case "denied": return "Permission denied"
    case "vapid-missing": return "Not configured — ask admin"
    case "sw-failed": return "Service worker blocked"
    case "subscribe-failed": return "Subscribe failed"
    case "api-failed": return "Server did not accept the subscription"
    default: return "Something went wrong"
  }
}
