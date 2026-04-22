"use client"

import { useEffect, useState } from "react"
import { useAuthFetch } from "@/lib/auth-fetch"
import {
  currentPermission,
  isPushSupported,
  subscribeToPush,
  unsubscribeFromPush,
} from "@/lib/push-client"

type UiState = "loading" | "unsupported" | "idle" | "granted" | "denied" | "pending"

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
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState("unsupported")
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
    return null  // Silently hide on devices that don't support web push.
  }
  if (hideBeforeClaim && !hasClaimed) return null
  if (!userId) return null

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
            <p className="text-muted text-[11px] leading-tight">
              {state === "granted"
                ? "We'll ping you when your captain scores or offers land."
                : state === "denied"
                  ? "You blocked notifications. Allow them in your browser settings."
                  : "Know the moment your captain scores or offers arrive."}
            </p>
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
