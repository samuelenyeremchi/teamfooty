"use client"

import { useEffect, useRef } from "react"
import { usePrivy } from "@privy-io/react-auth"
import { isPrivyConfigured } from "@/lib/env"
import { supabase, isDemoMode } from "@/lib/supabase"
import { useAppStore } from "@/lib/store"

// Syncs Privy auth state → Zustand store → Supabase user row
// Call this once in the app layout when Privy is configured

export function useAuthSync() {
  const synced = useRef(false)

  if (!isPrivyConfigured()) {
    return // Demo mode — store handles its own auth
  }

  return usePrivySync()
}

function usePrivySync() {
  const { ready, authenticated, user, logout: privyLogout } = usePrivy()
  const { setUser, logout: storeLogout } = useAppStore()
  const synced = useRef(false)

  useEffect(() => {
    if (!ready) return

    if (authenticated && user && !synced.current) {
      synced.current = true
      const displayName =
        user.email?.address?.split("@")[0] ||
        user.google?.name ||
        user.apple?.email?.split("@")[0] ||
        `User-${user.id.slice(-6)}`

      // Update Zustand store
      setUser(user.id, displayName)

      // Sync to Supabase if configured
      if (!isDemoMode() && supabase) {
        syncUserToSupabase(
          user.id,
          displayName,
          user.wallet?.address || null
        )
      }
    }

    if (!authenticated && synced.current) {
      synced.current = false
      storeLogout()
    }
  }, [ready, authenticated, user, setUser, storeLogout])

  return {
    logout: () => {
      storeLogout()
      privyLogout()
      synced.current = false
    },
  }
}

async function syncUserToSupabase(
  privyId: string,
  displayName: string,
  walletAddress: string | null
) {
  if (!supabase) return

  try {
    // Check if user exists
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: existing } = await (supabase.from("users") as any)
      .select("id, has_claimed_pack")
      .eq("privy_id", privyId)
      .single()

    if (existing) {
      // Update wallet if changed
      if (walletAddress) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (supabase.from("users") as any)
          .update({ wallet_address: walletAddress, updated_at: new Date().toISOString() })
          .eq("privy_id", privyId)
      }

      // Restore claimed state to store
      if (existing.has_claimed_pack) {
        useAppStore.setState({ hasClaimed: true })
        // TODO: also fetch and restore cards + squad from DB
      }
    } else {
      // Create new user
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase.from("users") as any).insert({
        privy_id: privyId,
        display_name: displayName,
        wallet_address: walletAddress,
      })
    }
  } catch (err) {
    console.error("Failed to sync user to Supabase:", err)
  }
}
