// Authenticated fetch utility
// Components call useAuthFetch() to get a fetch function
// that automatically includes the Privy auth token

"use client"

import { useCallback } from "react"
import { usePrivy } from "@privy-io/react-auth"
import { isPrivyConfigured } from "./env"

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
  const { getAccessToken } = usePrivy()

  return useCallback(async (url: string, options?: RequestInit) => {
    let token: string | null = null
    try {
      token = await getAccessToken()
    } catch {
      // Token fetch failed — proceed without auth
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(options?.headers as Record<string, string>),
    }

    if (token) {
      headers["Authorization"] = `Bearer ${token}`
    }

    return fetch(url, { ...options, headers })
  }, [getAccessToken])
}
