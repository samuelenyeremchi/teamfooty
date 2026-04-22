"use client"

import { useSyncExternalStore, useEffect, useState } from "react"

// External-reality subscription via useSyncExternalStore — the React 19
// idiomatic pattern for "React state mirrors browser state". Avoids the
// setState-in-effect cascade warning the naive version triggered.

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback)
  window.addEventListener("offline", callback)
  return () => {
    window.removeEventListener("online", callback)
    window.removeEventListener("offline", callback)
  }
}

function getSnapshot() {
  return navigator.onLine
}

function getServerSnapshot() {
  // Assume online on the server — SSR has no network status.
  return true
}

// Shows a slim banner at the top when the browser goes offline.
// Flashes a "back online" toast for 3s when connectivity returns.
export function OfflineIndicator() {
  const isOnline = useSyncExternalStore(subscribeOnline, getSnapshot, getServerSnapshot)
  const [justReconnected, setJustReconnected] = useState(false)

  // Listen directly to the online event (not to React state) so the
  // setState happens in an event handler — not synchronously in an
  // effect body. Offline → online transitions flash the toast; the
  // effect runs once per mount.
  useEffect(() => {
    const onOnline = () => {
      setJustReconnected(true)
      const t = setTimeout(() => setJustReconnected(false), 3000)
      return () => clearTimeout(t)
    }
    const onOffline = () => {
      setJustReconnected(false)
    }
    window.addEventListener("online", onOnline)
    window.addEventListener("offline", onOffline)
    return () => {
      window.removeEventListener("online", onOnline)
      window.removeEventListener("offline", onOffline)
    }
  }, [])

  const isOffline = !isOnline
  if (!isOffline && !justReconnected) return null

  return (
    <div
      className={`fixed top-0 left-0 right-0 z-[100] text-center text-xs font-semibold py-1.5 transition-colors duration-300 ${
        isOffline
          ? "bg-state-danger/90 text-foreground"
          : "bg-state-success/90 text-foreground"
      }`}
    >
      {isOffline ? "You are offline — changes won't be saved" : "Back online"}
    </div>
  )
}
