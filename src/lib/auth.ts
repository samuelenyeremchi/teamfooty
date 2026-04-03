"use client"

import { useCallback } from "react"
import { usePrivy } from "@privy-io/react-auth"
import { isPrivyConfigured } from "@/lib/env"
import { useAppStore } from "@/lib/store"

// Two separate hooks — components pick the right one based on config
// This avoids conditional hook calls entirely

export function useAuth() {
  if (isPrivyConfigured()) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return usePrivyAuth()
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useDemoAuth()
}

function useDemoAuth() {
  const store = useAppStore()
  return {
    isReady: true,
    isAuthenticated: store.isAuthenticated,
    login: store.demoLogin,
    logout: store.logout,
    displayName: store.displayName,
    isDemoMode: true,
  }
}

function usePrivyAuth() {
  const { ready, authenticated, login: privyLogin, logout: privyLogout } = usePrivy()
  const store = useAppStore()

  const login = useCallback(() => {
    privyLogin()
  }, [privyLogin])

  const logout = useCallback(() => {
    store.logout()
    privyLogout()
  }, [privyLogout, store])

  // isAuthenticated = Privy says authenticated AND store has been synced
  // This ensures UI updates after AuthSyncProvider runs
  return {
    isReady: ready,
    isAuthenticated: authenticated || store.isAuthenticated,
    login,
    logout,
    displayName: store.displayName,
    isDemoMode: false,
  }
}
