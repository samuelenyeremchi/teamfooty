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

  // Prize pool (read from contract/db)
  prizePool: number

  // Actions
  demoLogin: () => void
  logout: () => void
  setUser: (userId: string, displayName: string) => void
  claimPack: () => Promise<Pack>
  openPack: () => void
  setSquadSlot: (slot: string, cardId: string | null) => void
  setCaptain: (cardId: string | null) => void
  saveSquad: () => Promise<{ success: boolean; error?: string }>
  getCardById: (id: string) => PlayerCard | undefined
  getStarterCards: () => PlayerCard[]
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
      prizePool: 0,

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

        const data = await res.json()

        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to claim pack")
        }

        // Reconstruct full card objects from server response
        const { getPlayerById } = await import("@/data/players")
        const serverCards = data.pack.cards.map((c: { id: string; playerId: string; mintNumber: number }) => {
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
          id: data.pack.id || `pack-${Date.now()}`,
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

      getCardById: (id) => {
        return get().cards.find((c) => c.id === id)
      },

      getStarterCards: () => {
        const state = get()
        const slotKeys = ["gk", "def1", "def2", "def3", "mid1", "mid2", "mid3", "fwd1"] as const
        return slotKeys
          .map((key) => {
            const cardId = state.squad[key]
            return cardId ? state.cards.find((c) => c.id === cardId) : undefined
          })
          .filter(Boolean) as PlayerCard[]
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
