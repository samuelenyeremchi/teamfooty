"use client"

import { useEffect, useRef } from "react"
import { usePrivy } from "@privy-io/react-auth"
import { supabase, isDemoMode } from "@/lib/supabase"
import { useAppStore } from "@/lib/store"
import { getPlayerById } from "@/data/players"

// Component that syncs Privy auth → Zustand store → Supabase
// Renders nothing — just runs the sync effect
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

      // Update Zustand store — this triggers UI re-render
      setUser(user.id, displayName)

      // Sync to Supabase in background
      if (!isDemoMode() && supabase) {
        syncAndRestoreUser(user.id, displayName, user.wallet?.address || null)
      }
    }

    if (!authenticated && synced.current) {
      synced.current = false
      storeLogout()
    }
  }, [ready, authenticated, user, setUser, storeLogout])

  return null // Renders nothing
}

async function syncAndRestoreUser(
  privyId: string,
  displayName: string,
  walletAddress: string | null
) {
  if (!supabase) return

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: existing } = await (supabase.from("users") as any)
      .select("id, has_claimed_pack")
      .eq("privy_id", privyId)
      .single()

    if (existing) {
      if (walletAddress) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (supabase.from("users") as any)
          .update({ wallet_address: walletAddress, updated_at: new Date().toISOString() })
          .eq("privy_id", privyId)
      }

      if (existing.has_claimed_pack) {
        await restoreUserData(existing.id)
      }
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase.from("users") as any).insert({
        privy_id: privyId,
        display_name: displayName,
        wallet_address: walletAddress,
      })
    }
  } catch (err) {
    console.error("Failed to sync user:", err)
  }
}

async function restoreUserData(userId: string) {
  if (!supabase) return

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: dbCards } = await (supabase.from("player_cards") as any)
      .select("*")
      .eq("owner_id", userId)

    if (dbCards && dbCards.length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cards = dbCards.map((c: any) => {
        const player = getPlayerById(c.player_id)
        if (!player) return null
        return {
          id: c.id,
          playerId: c.player_id,
          player,
          mintNumber: c.mint_number,
          ownerId: c.owner_id,
          isListed: c.is_listed,
          listPrice: c.list_price,
          acquiredAt: new Date(c.acquired_at),
        }
      }).filter(Boolean)

      useAppStore.setState({ hasClaimed: true, packOpened: true, cards })
    } else {
      useAppStore.setState({ hasClaimed: true, packOpened: true })
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: squad } = await (supabase.from("squads") as any)
      .select("*")
      .eq("user_id", userId)
      .single()

    if (squad) {
      useAppStore.setState({
        squad: {
          gk: squad.gk_card_id,
          def1: squad.def1_card_id,
          def2: squad.def2_card_id,
          def3: squad.def3_card_id,
          mid1: squad.mid1_card_id,
          mid2: squad.mid2_card_id,
          mid3: squad.mid3_card_id,
          fwd1: squad.fwd1_card_id,
          bench: [squad.bench1_card_id, squad.bench2_card_id, squad.bench3_card_id],
          captainCardId: squad.captain_card_id,
        },
      })
    }
  } catch (err) {
    console.error("Failed to restore user data:", err)
  }
}
