import { create } from "zustand"
import { persist } from "zustand/middleware"
import { PlayerCard, Pack } from "@/types"

interface AppState {
  // User
  userId: string | null      // Supabase UUID
  privyId: string | null     // Privy ID (for auth)
  walletAddress: string | null // Embedded wallet address (Base)
  displayName: string | null
  avatarUrl: string | null     // Provider profile picture (Google / Twitter / Line / Farcaster / Telegram). null → render gradient-letter fallback.
  isAuthenticated: boolean
  isSyncing: boolean         // true while resolveUser is in progress
  sidebarOpen: boolean       // mobile drawer state — toggled by avatar tap in Navbar top chrome
  hasClaimed: boolean
  /** null = unknown (not yet synced). true/false = known. */
  onboardingCompleted: boolean | null
  /** null = unknown, "" / missing = not yet accepted, iso-string = accepted. */
  // `null` means the server has returned "not accepted yet" → the
  // AgeGate modal should show. `undefined` means we haven't heard from
  // the server yet this session — don't flash the modal while we wait.
  // An ISO timestamp string means the user has accepted → terminal.
  termsAcceptedAt: string | null | undefined
  userPoints: { total: number; group: number; knockout: number; weighted: number }
  /** Points balance — the loyalty ledger. Award-only: accrues from
   *  streaks, achievements and competing, and never spent or
   *  converted. Hydrated from /api/points on auth sync and updated
   *  in-place when an earn surface returns. Null = not yet hydrated. */
  pointsBalance: number | null

  // Cards
  cards: PlayerCard[]

  // Squad
  squad: {
    formationId: string   // V2: persist selected formation
    gk: string | null
    def1: string | null
    def2: string | null
    def3: string | null
    mid1: string | null
    mid2: string | null
    mid3: string | null
    fwd1: string | null
    // V2 additional slots for flexible formations
    def4: string | null
    mid4: string | null
    fwd2: string | null
    fwd3: string | null
    bench: (string | null)[]
    captainCardId: string | null
  }

  // Pack
  currentPack: Pack | null
  packOpened: boolean

  // Ephemeral navigation guard — set by the team builder when the
  // in-memory squad diverges from the last saved version. Any guarded
  // nav link checks this and stashes its destination in
  // `pendingNavigationHref` instead of actually navigating, so the
  // team builder can show a "save changes?" prompt before letting
  // the user leave. Both values are NOT persisted (see `partialize`).
  squadDirty: boolean
  pendingNavigationHref: string | null

  // Actions
  demoLogin: () => void
  logout: () => void
  setUser: (userId: string, displayName: string) => void
  setSidebarOpen: (open: boolean) => void
  /** Take delivery of a pack that has already been paid for and dealt.
   *  The purchase itself lives in usePackPurchase — see the note on the
   *  implementation. */
  absorbPack: (
    cards: Array<{ id: string; playerId: string; mintNumber: number }>,
    fetchFn?: (url: string, options?: RequestInit) => Promise<Response>,
  ) => Promise<{ success: boolean; error?: string; pack?: Pack }>
  openPack: () => void
  setSquadSlot: (slot: string, cardId: string | null) => void
  setCaptain: (cardId: string | null) => void
  saveSquad: (fetchFn?: (url: string, options?: RequestInit) => Promise<Response>) => Promise<{ success: boolean; error?: string }>
  setSquadDirty: (dirty: boolean) => void
  setPendingNavigationHref: (href: string | null) => void
  /** Hydrate the points balance from the server. Called on auth-sync and
   *  after any earn/spend surface returns. */
  setPointsBalance: (balance: number | null) => void
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      // Initial state
      userId: null,
      privyId: null,
      walletAddress: null,
      displayName: null,
      avatarUrl: null,
      isAuthenticated: false,
      isSyncing: false,
      sidebarOpen: false,
      hasClaimed: false,
      onboardingCompleted: null,
      // Undefined = "haven't heard from server yet". Flips to null once
      // /api/user returns "not accepted" (AgeGate shows) or to an ISO
      // string once accepted. Kept out of `partialize` so reloads always
      // start undefined and the modal doesn't flash before the sync.
      termsAcceptedAt: undefined,
      squadDirty: false,
      pendingNavigationHref: null,
      userPoints: { total: 0, group: 0, knockout: 0, weighted: 0 },
      // Points hydrate on the first authed request; null = unknown.
      // Intentionally NOT persisted via partialize — server is the
      // source of truth, persisted client state would only desync.
      pointsBalance: null,
      cards: [],
      squad: {
        formationId: "1-3-3-1",
        gk: null, def1: null, def2: null, def3: null, def4: null,
        mid1: null, mid2: null, mid3: null, mid4: null,
        fwd1: null, fwd2: null, fwd3: null,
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
          walletAddress: null,
          displayName: null,
          avatarUrl: null,
          isAuthenticated: false,
          isSyncing: false,
          hasClaimed: false,
          onboardingCompleted: null,
          // On sign-out, drop back to "haven't synced" so the next login
          // doesn't flash the gate before the new user's status lands.
          termsAcceptedAt: undefined,
          userPoints: { total: 0, group: 0, knockout: 0, weighted: 0 },
          pointsBalance: null,
          cards: [],
          squad: {
            formationId: "1-3-3-1",
            gk: null, def1: null, def2: null, def3: null, def4: null,
            mid1: null, mid2: null, mid3: null, mid4: null,
            fwd1: null, fwd2: null, fwd3: null,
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

      setSidebarOpen: (open) => {
        set({ sidebarOpen: open })
      },

      setPointsBalance: (balance) => {
        set({ pointsBalance: balance })
      },

      // Take delivery of a pack that has already been bought and
      // dealt.
      //
      // This used to be `claimPack`: it called /api/pack and got cards
      // back, because packs were free. They aren't — the money moves
      // under the buyer's own signature and the purchase flow lives in
      // usePackPurchase, which owns quoting, paying and claiming. By
      // the time this runs the cards exist and are owned; all that is
      // left is the local state and the two follow-ups that make the
      // pack usable.
      absorbPack: async (cards, fetchFn) => {
        const doFetch = fetchFn || fetch
        const userId = get().userId
        if (!userId) return { success: false, error: "Must be signed in" }
        if (cards.length === 0) return { success: false, error: "Empty pack" }

        const { getPlayerById } = await import("@/data/players")
        const resolved = cards
          .map((c) => {
            const player = getPlayerById(c.playerId)
            if (!player) return null
            return {
              id: c.id,
              playerId: c.playerId,
              player,
              mintNumber: c.mintNumber,
              ownerId: userId,
              isListed: false,
              acquiredAt: new Date(),
            }
          })
          .filter(Boolean) as PlayerCard[]

        // A player id the client doesn't recognise means the seed and
        // the server have drifted. The card is real and owned either
        // way, so this is a display problem, not a failed purchase.
        if (resolved.length === 0) {
          return { success: false, error: "Your cards were dealt but this build doesn't recognise them. Refresh." }
        }

        const pack: Pack = {
          id: `pack-${Date.now()}`,
          userId,
          cards: resolved,
          claimedAt: new Date(),
          isOpened: false,
        }

        set((state) => ({
          currentPack: pack,
          packOpened: false,
          hasClaimed: true,
          cards: [...resolved, ...state.cards],
        }))

        // Retry the on-chain mint if the purchase left any card
        // unminted — a wallet that hadn't finished provisioning, say.
        // Fire-and-forget: the cards are owned in the database
        // regardless, and /api/mint is idempotent.
        doFetch("/api/mint", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId,
            cardIds: resolved.map((c) => c.id),
            walletAddress: get().walletAddress || "pending",
          }),
        }).catch((e) => {
          console.warn("store.absorbPack: background mint rejected", e)
        })

        // Seed stat-comp picks via the heuristic, so the user lands on
        // the pack-open "competitions" phase with pre-fills visible. A
        // failure just leaves those slots empty. Pep's is deliberately
        // NOT pre-filled — that one is meant to be a choice.
        doFetch("/api/picks/prefill", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId }),
        }).catch((e) => {
          console.warn("store.absorbPack: stat-comp prefill rejected", e)
        })

        return { success: true, pack }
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

      setSquadDirty: (dirty) => {
        // Only update if actually changed — avoids gratuitous subscriber
        // re-renders while the team builder recomputes on every edit.
        if (get().squadDirty !== dirty) set({ squadDirty: dirty })
      },

      setPendingNavigationHref: (href) => {
        set({ pendingNavigationHref: href })
      },

      saveSquad: async (fetchFn) => {
        const state = get()
        if (!state.userId) return { success: false, error: "Not signed in" }

        const doFetch = fetchFn || fetch
        try {
          const res = await doFetch("/api/squad", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId: state.userId, squad: state.squad }),
          })
          const data = await res.json()
          if (!res.ok) return { success: false, error: data.error || "Failed to save" }
          return { success: true }
        } catch (err) {
          return { success: false, error: err instanceof Error ? err.message : "Network error" }
        }
      },

    }),
    {
      name: "teamfooty-storage",
      // Migrate old localStorage schema to new V2 schema
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      merge: (persisted: any, current: any) => {
        const merged = { ...current, ...(persisted || {}) }
        // Ensure squad has all V2 fields
        if (merged.squad) {
          if (!merged.squad.formationId) merged.squad.formationId = "1-3-3-1"
          if (merged.squad.def4 === undefined) merged.squad.def4 = null
          if (merged.squad.mid4 === undefined) merged.squad.mid4 = null
          if (merged.squad.fwd2 === undefined) merged.squad.fwd2 = null
          if (merged.squad.fwd3 === undefined) merged.squad.fwd3 = null
        }
        return merged as AppState
      },
      partialize: (state) => ({
        userId: state.userId,
        privyId: state.privyId,
        walletAddress: state.walletAddress,
        displayName: state.displayName,
        avatarUrl: state.avatarUrl,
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



