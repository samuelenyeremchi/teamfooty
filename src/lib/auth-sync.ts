"use client"

import { useEffect, useRef } from "react"
import { usePrivy } from "@privy-io/react-auth"
import { useAppStore } from "@/lib/store"
import { getPlayerById } from "@/data/players"

// Syncs Privy auth → API → Zustand store
// On login: resolves Privy ID to Supabase UUID via /api/user
// Restores cards + squad from /api/pack if user has claimed

export function AuthSyncProvider() {
  const { ready, authenticated, user } = usePrivy()
  const setUser = useAppStore((s) => s.setUser)
  const storeLogout = useAppStore((s) => s.logout)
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

      // Resolve Privy ID → Supabase UUID via API
      useAppStore.setState({ isSyncing: true })
      resolveUser(user.id, displayName, user.wallet?.address || null)
        .catch(() => {})
        .finally(() => useAppStore.setState({ isSyncing: false }))
    }

    if (!authenticated && synced.current) {
      synced.current = false
      storeLogout()
    }
  }, [ready, authenticated, user, setUser, storeLogout])

  async function resolveUser(privyId: string, displayName: string, walletAddress: string | null) {
    try {
      const res = await fetch("/api/user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privyId, displayName, walletAddress }),
      })
      const data = await res.json()

      if (data.userId) {
        // Store the SUPABASE UUID (not Privy ID) — this is what marketplace/pack APIs expect
        setUser(data.userId, displayName)

        // Store Privy ID separately for reference
        useAppStore.setState({ privyId: privyId })

        // If user has claimed, restore their cards
        if (data.hasClaimed) {
          await restoreCards(data.userId)
        }

        // Store points
        if (data.points) {
          useAppStore.setState({ userPoints: data.points })
        }
      }
    } catch {
      // API unavailable — fall back to Privy ID so the UI still works
      setUser(privyId, displayName)
    }
  }

  async function restoreCards(userId: string) {
    try {
      const res = await fetch(`/api/pack?userId=${userId}`)
      const data = await res.json()

      if (data.cards && data.cards.length > 0) {
        const cards = data.cards.map((c: { id: string; player_id: string; mint_number: number; is_listed: boolean; list_price: number | null; acquired_at: string }) => {
          const player = getPlayerById(c.player_id)
          if (!player) return null
          return {
            id: c.id,
            playerId: c.player_id,
            player,
            mintNumber: c.mint_number,
            ownerId: userId,
            isListed: c.is_listed,
            listPrice: c.list_price,
            acquiredAt: new Date(c.acquired_at),
          }
        }).filter(Boolean)

        useAppStore.setState({ hasClaimed: true, packOpened: true, cards })
      }
    } catch {
      // Card restoration failed — user can refresh to retry
    }
  }

  return null
}
