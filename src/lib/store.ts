import { create } from "zustand"
import { persist } from "zustand/middleware"
import { PlayerCard, Squad, Pack } from "@/types"
import { generatePack } from "./pack-generator"
import { supabase, isDemoMode } from "./supabase"
import { getPlayerById, ALL_PLAYERS } from "@/data/players"

interface AppState {
  // User
  userId: string | null
  displayName: string | null
  isAuthenticated: boolean
  hasClaimed: boolean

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
  claimPack: () => Pack
  openPack: () => void
  setSquadSlot: (slot: string, cardId: string | null) => void
  setCaptain: (cardId: string | null) => void
  saveSquad: () => Promise<void>
  getCardById: (id: string) => PlayerCard | undefined
  getStarterCards: () => PlayerCard[]
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      // Initial state
      userId: null,
      displayName: null,
      isAuthenticated: false,
      hasClaimed: false,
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
          displayName: null,
          isAuthenticated: false,
          hasClaimed: false,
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

      claimPack: () => {
        const state = get()
        if (state.hasClaimed) throw new Error("Pack already claimed")

        const userId = state.userId || "anonymous"
        const pack = generatePack(userId, 1000) // TODO: read total packs from DB

        // Persist cards
        set({
          currentPack: pack,
          packOpened: false,
          hasClaimed: true,
          cards: pack.cards,
        })

        // If Supabase is configured, persist to DB
        if (!isDemoMode() && supabase && state.userId) {
          persistPackToDB(state.userId, pack)
        }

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
        if (isDemoMode() || !supabase || !state.userId) return

        const { squad } = state
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (supabase.from("squads") as any).upsert({
          user_id: state.userId,
          gk_card_id: squad.gk,
          def1_card_id: squad.def1,
          def2_card_id: squad.def2,
          def3_card_id: squad.def3,
          mid1_card_id: squad.mid1,
          mid2_card_id: squad.mid2,
          mid3_card_id: squad.mid3,
          fwd1_card_id: squad.fwd1,
          bench1_card_id: squad.bench[0],
          bench2_card_id: squad.bench[1],
          bench3_card_id: squad.bench[2],
          captain_card_id: squad.captainCardId,
        })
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
        displayName: state.displayName,
        isAuthenticated: state.isAuthenticated,
        hasClaimed: state.hasClaimed,
        cards: state.cards,
        squad: state.squad,
        packOpened: state.packOpened,
      }),
    }
  )
)

// Helper: persist pack to Supabase
async function persistPackToDB(userId: string, pack: Pack) {
  if (!supabase) return

  // Mark user as having claimed
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (supabase.from("users") as any)
    .update({ has_claimed_pack: true })
    .eq("id", userId)

  // Insert all cards
  const cardRows = pack.cards.map((card) => ({
    id: card.id,
    player_id: card.playerId,
    owner_id: userId,
    mint_number: card.mintNumber,
  }))

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (supabase.from("player_cards") as any).insert(cardRows)
}

// Export demo login for use in auth.ts
export function useDemoLogin() {
  useAppStore.getState().demoLogin()
}
