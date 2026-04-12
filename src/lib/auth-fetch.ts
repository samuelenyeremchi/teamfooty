// Authenticated fetch utility
// Components call useAuthFetch() to get a fetch function
// that automatically includes the Privy auth token.
// On 401 responses, automatically triggers logout so users get the login screen
// rather than a broken UI.

"use client"

import { useCallback } from "react"
import { usePrivy } from "@privy-io/react-auth"
import { isPrivyConfigured } from "./env"
import { useAppStore } from "./store"

// Hook that returns an authenticated fetch function
// Use in any component that needs to call our API routes
export function useAuthFetch() {
  if (!isPrivyConfigured()) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useCallback(async (url: string, options?: RequestInit) => {
      return fetch(url, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...options?.headers,
        },
      })
    }, [])
  }

  // eslint-disable-next-line react-hooks/rules-of-hooks
  return usePrivyFetch()
}

function usePrivyFetch() {
  const { getAccessToken, logout: privyLogout } = usePrivy()
  const storeLogout = useAppStore((s) => s.logout)

  return useCallback(async (url: string, options?: RequestInit) => {
    let token: string | null = null
    try {
      token = await getAccessToken()
    } catch {
      // Token fetch failed — proceed without auth (server will 401 if auth required)
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(options?.headers as Record<string, string>),
    }

    if (token) {
      headers["Authorization"] = `Bearer ${token}`
    }

    const res = await fetch(url, { ...options, headers })

    // If the server returns 401, the token has expired or is invalid.
    // Auto-logout so the user is returned to the login screen instead of
    // seeing a broken UI with silent failures.
    if (res.status === 401) {
      console.warn("[auth-fetch] 401 received — session expired, logging out")
      storeLogout()
      privyLogout().catch(() => {})
    }

    return res
  }, [getAccessToken, privyLogout, storeLogout])
}
