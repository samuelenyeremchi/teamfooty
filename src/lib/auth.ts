"use client"

import { useCallback } from "react"
import { usePrivy } from "@privy-io/react-auth"
import { isPrivyConfigured } from "@/lib/env"
import { useAppStore } from "@/lib/store"

// Unified auth hook for all components
// Handles both Privy mode (real auth) and demo mode (no API key)
export function useAuth() {
  const store = useAppStore()

  if (!isPrivyConfigured()) {
    return {
      isReady: true,
      isAuthenticated: store.isAuthenticated,
      login: store.demoLogin,
      logout: store.logout,
      displayName: store.displayName,
      isDemoMode: true,
    }
  }

  // eslint-disable-next-line react-hooks/rules-of-hooks
  return usePrivyAuth()
}

function usePrivyAuth() {
  const { ready, authenticated, user, login: privyLogin, logout: privyLogout } = usePrivy()
  const store = useAppStore()

  const login = useCallback(() => {
    privyLogin()
  }, [privyLogin])

  const logout = useCallback(() => {
    store.logout()
    privyLogout()
  }, [privyLogout, store])

  return {
    isReady: ready,
    isAuthenticated: authenticated && store.isAuthenticated,
    login,
    logout,
    displayName: store.displayName,
    isDemoMode: false,
  }
}
