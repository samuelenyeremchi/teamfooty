"use client"

import { useCallback } from "react"
import { usePrivy } from "@privy-io/react-auth"
import { isPrivyConfigured } from "@/lib/env"
import { useAppStore } from "@/lib/store"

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
  const { ready, authenticated, user, login: privyLogin, logout: privyLogout } = usePrivy()
  const store = useAppStore()

  const login = useCallback(() => {
    privyLogin()
  }, [privyLogin])

  const logout = useCallback(() => {
    store.logout()
    privyLogout()
  }, [privyLogout, store])

  // Derive display name from Privy user directly if store hasn't synced yet
  const privyDisplayName = user
    ? (user.email?.address?.split("@")[0] ||
       user.google?.name ||
       user.apple?.email?.split("@")[0] ||
       `User-${user.id.slice(-6)}`)
    : null

  return {
    isReady: ready,
    isAuthenticated: authenticated,
    login,
    logout,
    displayName: store.displayName || privyDisplayName,
    isDemoMode: false,
  }
}
