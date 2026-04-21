"use client"

import { useState, useEffect } from "react"

// Shows a slim banner at the top when the browser goes offline.
// Automatically disappears when connectivity is restored.
export function OfflineIndicator() {
  const [isOffline, setIsOffline] = useState(false)
  const [justReconnected, setJustReconnected] = useState(false)

  useEffect(() => {
    // Set initial state (in case we start offline)
    setIsOffline(!navigator.onLine)

    const handleOffline = () => {
      setIsOffline(true)
      setJustReconnected(false)
    }

    const handleOnline = () => {
      setIsOffline(false)
      setJustReconnected(true)
      const t = setTimeout(() => setJustReconnected(false), 3000)
      return () => clearTimeout(t)
    }

    window.addEventListener("offline", handleOffline)
    window.addEventListener("online", handleOnline)

    return () => {
      window.removeEventListener("offline", handleOffline)
      window.removeEventListener("online", handleOnline)
    }
  }, [])

  if (!isOffline && !justReconnected) return null

  return (
    <div
      className={`fixed top-0 left-0 right-0 z-[100] text-center text-xs font-semibold py-1.5 transition-colors duration-300 ${
        isOffline
          ? "bg-state-danger/90 text-foreground"
          : "bg-green-500/90 text-foreground"
      }`}
    >
      {isOffline ? "You are offline — changes won't be saved" : "Back online"}
    </div>
  )
}
