import { create } from "zustand"
import { persist } from "zustand/middleware"
import { PlayerCard, Squad, Pack } from "@/types"

interface AppState {
  // User
  userId: string | null      // Supabase UUID
  privyId: string | null     // Privy ID (for auth)
  displayName: string | null
  isAuthenticated: boolean
  hasClaimed: boolean
  userPoints: { total: number; group: number; knockout: number; weighted: number }

  // Cards
  cards: PlayerCard[]

  // Squad
  squad: {
    gk: string | null
    def1: string | null
    def2: string | null
    def3: string | null
    mid1: string | null
    mid2: string | null
    mid3: string | null
    fwd1: string | null
    bench: (string | null)[]
    captainCardId: string | null
  }

  // Pack
  currentPack: Pack | null
  packOpened: boolean

  // Actions
  demoLogin: () => void
  logout: () => void
  setUser: (userId: string, displayName: string) => void
  claimPack: () => Promise<Pack>
  openPack: () => void
  setSquadSlot: (slot: string, cardId: string | null) => void
  setCaptain: (cardId: string | null) => void
  saveSquad: () => Promise<{ success: boolean; error?: string }>
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      // Initial state
      userId: null,
      privyId: null,
      displayName: null,
      isAuthenticated: false,
      hasClaimed: false,
      userPoints: { total: 0, group: 0, knockout: 0, weighted: 0 },
      cards: [],
      squad: {
        gk: null, def1: null, def2: null, def3: null,
        mid1: null, mid2: null, mid3: null, fwd1: null,
        bench: [null, null, null],
        captainCardId: null,
      },
      currentPack: null,
      packOpened: false,
      // Demo login (when Privy is not configured)
      demoLogin: () => {
        const demoId = `demo-${Date.now()}`
        set({
          userId: demoId,
          displayName: "Demo User",
          isAuthenticated: true,
        })
      },

      logout: () => {
        set({
          userId: null,
          privyId: null,
          displayName: null,
          isAuthenticated: false,
          hasClaimed: false,
          userPoints: { total: 0, group: 0, knockout: 0, weighted: 0 },
          cards: [],
          squad: {
            gk: null, def1: null, def2: null, def3: null,
            mid1: null, mid2: null, mid3: null, fwd1: null,
            bench: [null, null, null],
            captainCardId: null,
          },
          currentPack: null,
          packOpened: false,
        })
      },

      setUser: (userId, displayName) => {
        set({ userId, displayName, isAuthenticated: true })
      },

      claimPack: async () => {
        const state = get()
        if (state.hasClaimed) throw new Error("Pack already claimed")

        const userId = state.userId
        if (!userId) throw new Error("Must be signed in to claim")

        // SERVER-FIRST: Call API to generate pack and persist cards
        // This ensures card IDs are real Supabase UUIDs from the start
        const res = await fetch("/api/pack", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId }),
        })

        let data: Record<string, unknown>
        try {
          data = await res.json()
        } catch {
          throw new Error(`Server returned ${res.status}: ${res.statusText}. Not valid JSON.`)
        }

        if (!res.ok || !data.success) {
          const errorMsg = typeof data.error === "string" ? data.error : JSON.stringify(data)
          throw new Error(errorMsg || `Server error ${res.status}`)
        }

        // Reconstruct full card objects from server response
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const packData = data as any
        if (!packData.pack || !packData.pack.cards || !Array.isArray(packData.pack.cards)) {
          throw new Error(`Server returned unexpected format: ${JSON.stringify(data).slice(0, 200)}`)
        }
        const { getPlayerById } = await import("@/data/players")
        const serverCards = packData.pack.cards.map((c: { id: string; playerId: string; mintNumber: number }) => {
          const player = getPlayerById(c.playerId)
          if (!player) return null
          return {
            id: c.id,          // Real Supabase UUID
            playerId: c.playerId,
            player,
            mintNumber: c.mintNumber,
            ownerId: userId,
            isListed: false,
            acquiredAt: new Date(),
          }
        }).filter(Boolean) as PlayerCard[]

        if (serverCards.length === 0) {
          throw new Error("Server returned no cards. Please try again.")
        }
        const cards = serverCards

        // Build pack object for the opening animation
        const pack: Pack = {
          id: packData.pack.id || `pack-${Date.now()}`,
          userId,
          cards,
          claimedAt: new Date(),
          isOpened: false,
        }

        // Update store with server-generated card IDs
        set({
          currentPack: pack,
          packOpened: false,
          hasClaimed: true,
          cards,
        })

        // Queue on-chain minting in background (non-blocking)
        fetch("/api/mint", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId,
            cardIds: cards.map((c) => c.id),
            walletAddress: "pending", // Will be set when wallet is created
          }),
        }).catch(() => {}) // Silent — minting is optional for MVP

        return pack
      },

      openPack: () => {
        set({ packOpened: true })
      },

      setSquadSlot: (slot, cardId) => {
        set((state) => {
          if (slot.startsWith("bench")) {
            const idx = parseInt(slot.replace("bench", ""))
            const newBench = [...state.squad.bench]
            newBench[idx] = cardId
            return { squad: { ...state.squad, bench: newBench } }
          }
          return { squad: { ...state.squad, [slot]: cardId } }
        })
      },

      setCaptain: (cardId) => {
        set((state) => ({ squad: { ...state.squad, captainCardId: cardId } }))
      },

      saveSquad: async () => {
        const state = get()
        if (!state.userId) return { success: false, error: "Not signed in" }

        try {
          const res = await fetch("/api/squad", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId: state.userId, squad: state.squad }),
          })
          const data = await res.json()
          if (!res.ok) return { success: false, error: data.error || "Failed to save" }
          return { success: true }
        } catch (err) {
          console.error("Failed to save squad:", err)
          return { success: false, error: "Network error" }
        }
      },

    }),
    {
      name: "teamfooty-storage",
      partialize: (state) => ({
        userId: state.userId,
        privyId: state.privyId,
        displayName: state.displayName,
        isAuthenticated: state.isAuthenticated,
        hasClaimed: state.hasClaimed,
        userPoints: state.userPoints,
        cards: state.cards,
        squad: state.squad,
        packOpened: state.packOpened,
      }),
    }
  )
)



// Export demo login for use in auth.ts
export function useDemoLogin() {
  useAppStore.getState().demoLogin()
}
