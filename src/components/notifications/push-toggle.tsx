"use client"

import { useEffect, useState } from "react"
import { useAuthFetch } from "@/lib/auth-fetch"
import { cn } from "@/lib/utils"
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

  // Denied: user has to fix in browser settings — switch can't help.
  if (state === "denied") {
    return <span className="text-xs text-muted shrink-0">Blocked</span>
  }

  async function handleToggle() {
    if (!userId || pending) return
    setPending(true)
    if (state === "granted") {
      const ok = await unsubscribeFromPush(authFetch)
      setState(ok ? "idle" : "granted")
    } else {
      const result = await subscribeToPush(userId, authFetch)
      setState(result.ok ? "granted" : result.reason === "denied" ? "denied" : "idle")
    }
    setPending(false)
  }

  const isOn = state === "granted"

  return (
    <button
      type="button"
      onClick={handleToggle}
      disabled={pending || state === "loading"}
      role="switch"
      aria-checked={isOn}
      aria-label="Push notifications"
      className={cn(
        "relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-60",
        isOn ? "bg-primary" : "bg-muted/30",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform",
          isOn && "translate-x-5",
        )}
      />
    </button>
  )
}

