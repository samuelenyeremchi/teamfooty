"use client"

import { usePrivy } from "@privy-io/react-auth"
import { isPrivyConfigured } from "./env"

// Unified auth hook that works in both demo mode and with Privy
export function useAuth() {
  // If Privy is not configured, return demo mode state
  if (!isPrivyConfigured()) {
    return {
      isReady: true,
      isAuthenticated: false,
      user: null,
      login: () => {
        // In demo mode, simulate login via the app store
        const { useDemoLogin } = require("@/lib/store")
        useDemoLogin()
      },
      logout: () => {},
      walletAddress: null,
      isDemoMode: true,
    }
  }

  // This hook can only be called inside PrivyProvider
  // which is guaranteed when isPrivyConfigured() is true
  return usePrivyAuth()
}

// Separate function to use the Privy hook (avoids conditional hook call)
function usePrivyAuth() {
  const { ready, authenticated, user, login, logout } = usePrivy()

  return {
    isReady: ready,
    isAuthenticated: authenticated,
    user: user
      ? {
          id: user.id,
          email: user.email?.address || null,
          walletAddress: user.wallet?.address || null,
        }
      : null,
    login,
    logout,
    walletAddress: user?.wallet?.address || null,
    isDemoMode: false,
  }
}
