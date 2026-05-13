"use client"

import { useEffect, useRef } from "react"
import { usePrivy, type User as PrivyUser } from "@privy-io/react-auth"
import { useAppStore } from "@/lib/store"
import { getPlayerById } from "@/data/players"
import { captureRefFromUrl, consumePendingRef } from "@/lib/referrals-client"

// Walk linked OAuth providers in priority order and surface the first
// profile picture we find.
//
// Privy's published TS types only declare `profilePictureUrl` on a
// subset of providers (Twitter, Line, CustomOAuth, etc.) even though
// Google's runtime shape carries it too — the SDK's exported `Google`
// interface omits the field. Rather than fight the types, we look up
// the candidate fields with a typed probe: each provider object is
// inspected for `profilePictureUrl` (most providers) or its
// provider-specific equivalent (`pfp` on Farcaster, `photoUrl` on
// Telegram). Returns null when nothing is found, in which case the
// UI falls back to the gradient-letter avatar.
function readPicture(obj: unknown): string | null {
  if (!obj || typeof obj !== "object") return null
  const r = obj as Record<string, unknown>
  const candidates = [r.profilePictureUrl, r.pfp, r.photoUrl]
  for (const c of candidates) {
    if (typeof c === "string" && c.length > 0) return c
  }
  return null
}

function pickAvatarUrl(user: PrivyUser): string | null {
  return (
    readPicture(user.google) ||
    readPicture(user.twitter) ||
    readPicture(user.line) ||
    readPicture(user.farcaster) ||
    readPicture(user.telegram) ||
    null
  )
}

// Syncs Privy auth → API → Zustand store
// On login: resolves Privy ID to Supabase UUID via /api/user
// Restores cards + squad from /api/pack if user has claimed
//
// Function declarations are lifted above the useEffects that call them.
// Function hoisting lets runtime code work regardless, but a flat source
// order (decls → effects) keeps TypeScript's "cannot access before
// declared" lint happy and reads top-down for the next contributor.

export function AuthSyncProvider() {
  const { ready, authenticated, user, getAccessToken } = usePrivy()
  const setUser = useAppStore((s) => s.setUser)
  const storeLogout = useAppStore((s) => s.logout)
  const synced = useRef(false)

  // ---- Helpers (declared above the effects that use them) -------------

  async function recordPendingReferral(
    refereeId: string,
    getToken: () => Promise<string | null>,
  ) {
    const refCode = consumePendingRef()
    if (!refCode) return
    try {
      // Grab a fresh Privy access token — referral endpoint requires auth
      // so the server can enforce "only the referee can record their own".
      const token = await getToken().catch(() => null)
      await fetch("/api/referrals", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          action: "record",
          refCode,
          refereeId,
        }),
      })
      // We don't care about the response code — invalid code, self-referral,
      // already-referred all return non-OK and are fine to silently drop.
    } catch {
      // Network failure — referral is lost. User can still share their own
      // code; no retry needed for this class of data.
    }
  }

  async function restoreCards(userId: string) {
    try {
      const res = await fetch(`/api/pack?userId=${userId}`)
      const data = await res.json()

      if (data.cards && data.cards.length > 0) {
        const cards = data.cards.map((c: {
          id: string; player_id: string; mint_number: number;
          is_listed: boolean; list_price: number | null;
          acquired_at: string;
          captained_count?: number | null;
          captain_bonus_points?: number | string | null;
          motm_count?: number | null;
          best_round_points?: number | string | null;
          best_round_opponent?: string | null;
          qualified_to_knockouts_at?: string | null;
          acquisition_price?: number | string | null;
          pack_ordinal?: number | null;
        }) => {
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
            captainedCount: c.captained_count ?? 0,
            captainBonusPoints: c.captain_bonus_points == null ? 0 : Number(c.captain_bonus_points),
            motmCount: c.motm_count ?? 0,
            bestRoundPoints: c.best_round_points == null ? null : Number(c.best_round_points),
            bestRoundOpponent: c.best_round_opponent ?? null,
            qualifiedToKnockoutsAt: c.qualified_to_knockouts_at ?? null,
            acquisitionPrice: c.acquisition_price == null ? null : Number(c.acquisition_price),
            packOrdinal: c.pack_ordinal ?? null,
          }
        }).filter(Boolean)

        useAppStore.setState({ hasClaimed: true, packOpened: true, cards })
      }
    } catch {
      // Card restoration failed — user can refresh to retry
    }
  }

  async function resolveUser(
    privyId: string,
    displayName: string,
    walletAddress: string | null,
    avatarUrl: string | null,
  ) {
    try {
      const res = await fetch("/api/user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privyId, displayName, walletAddress, avatarUrl }),
      })
      const data = await res.json()

      if (data.userId) {
        // Use DB display name if available (user may have changed it), otherwise Privy-derived
        const resolvedName = data.displayName || displayName
        setUser(data.userId, resolvedName)

        // Store Privy ID, wallet address, and avatar (DB value wins so a
        // user-uploaded override would show through; Privy-derived URL is
        // the fallback for the common case).
        useAppStore.setState({
          privyId,
          walletAddress: walletAddress || useAppStore.getState().walletAddress,
          avatarUrl: data.avatarUrl ?? avatarUrl ?? null,
        })

        // CRITICAL: propagate hasClaimed from the server's canonical view
        // BEFORE attempting to fetch cards. If the cards fetch fails (rate
        // limit, network blip), we still show "claimed" correctly on the UI.
        // Previously the store's hasClaimed only flipped inside restoreCards
        // when cards loaded successfully — which stranded users on "No pack
        // claimed yet" whenever the GET failed even though the DB knew better.
        if (typeof data.hasClaimed === "boolean") {
          useAppStore.setState({ hasClaimed: data.hasClaimed })
        }

        // If user has claimed, restore their cards. restoreCards now ONLY
        // populates the cards array; hasClaimed was already set above.
        if (data.hasClaimed) {
          await restoreCards(data.userId)
        }

        // Store points
        if (data.points) {
          useAppStore.setState({ userPoints: data.points })
        }

        // Store $TF balance — Number cast handles BIGINT-as-string from
        // Supabase and the legacy `undefined` payload for users
        // predating migration 069 (treated as 0).
        useAppStore.setState({ tfBalance: Number(data.tfBalance ?? 0) })

        // Store onboarding flag — undefined in legacy responses is treated
        // as "unknown" so we don't flash the walkthrough to existing users
        // whose row predates migration 030. Once the server starts returning
        // onboardingCompleted we respect it.
        if (typeof data.onboardingCompleted === "boolean") {
          useAppStore.setState({ onboardingCompleted: data.onboardingCompleted })
        }

        // Age gate / ToS acceptance (migration 034). `null` from server means
        // "has not accepted yet" → the AgeGate modal will show. An ISO
        // timestamp means they've acknowledged; we treat it as terminal.
        if (data.termsAcceptedAt !== undefined) {
          useAppStore.setState({ termsAcceptedAt: data.termsAcceptedAt ?? null })
        }

        // Record pending referral if present. Fire-and-forget — the UX
        // doesn't wait, and 409/invalid-code failures are expected (stale
        // code, self-referral, already-recorded) and handled silently.
        recordPendingReferral(data.userId, getAccessToken)
      } else {
        // API returned a response but no userId (e.g. DB error, validation error)
        // Retry once after a short delay
        console.warn("resolveUser: API did not return userId, retrying...", data.error || data)
        await new Promise((r) => setTimeout(r, 1000))
        const retryRes = await fetch("/api/user", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ privyId, displayName, walletAddress, avatarUrl }),
        })
        const retryData = await retryRes.json()
        if (retryData.userId) {
          setUser(retryData.userId, displayName)
          useAppStore.setState({ privyId, avatarUrl: retryData.avatarUrl ?? avatarUrl ?? null })
          if (typeof retryData.hasClaimed === "boolean") {
            useAppStore.setState({ hasClaimed: retryData.hasClaimed })
          }
          if (retryData.hasClaimed) await restoreCards(retryData.userId)
          if (retryData.points) useAppStore.setState({ userPoints: retryData.points })
          useAppStore.setState({ tfBalance: Number(retryData.tfBalance ?? 0) })
        } else {
          console.error("resolveUser: Retry also failed", retryData.error || retryData)
        }
      }
    } catch (err) {
      // Network error — log and leave userId as null (UI will show appropriate state)
      console.error("resolveUser: Network error", err)
    }
  }

  // ---- Effects --------------------------------------------------------

  // One-shot: on mount, pull any ?ref=<code> off the URL and stash it.
  // Runs before Privy's signup flow so a redirect/reload can't lose it.
  useEffect(() => {
    captureRefFromUrl()
  }, [])

  // Main auth sync — resolve user on login
  useEffect(() => {
    if (!ready) return

    if (authenticated && user && !synced.current) {
      synced.current = true

      const displayName =
        user.email?.address?.split("@")[0] ||
        user.google?.name ||
        user.apple?.email?.split("@")[0] ||
        `User-${user.id.slice(-6)}`

      const avatarUrl = pickAvatarUrl(user)

      // Resolve Privy ID → Supabase UUID via API
      useAppStore.setState({ isSyncing: true })
      resolveUser(user.id, displayName, user.wallet?.address || null, avatarUrl)
        .catch((e) => {
          // resolveUser owns its own error logging; belt-and-suspenders warn
          // so a rejection that bypasses the inner handlers still surfaces.
          console.warn("auth-sync: resolveUser rejected", e)
        })
        .finally(() => useAppStore.setState({ isSyncing: false }))
    }

    if (!authenticated && synced.current) {
      synced.current = false
      storeLogout()
    }
    // resolveUser is a fresh closure each render — including it would
    // re-fire the sync on every parent re-render. The synced.current
    // ref guards against duplicate sync within the same auth session,
    // which is what the deps-array shape encodes here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, authenticated, user, setUser, storeLogout])

  // Watch for embedded wallet becoming available (created async after login)
  const walletSynced = useRef(false)
  useEffect(() => {
    const addr = user?.wallet?.address
    if (!addr || walletSynced.current) return
    const stored = useAppStore.getState().walletAddress
    if (stored === addr) { walletSynced.current = true; return }

    // Wallet just became available — store it and update the DB
    walletSynced.current = true
    useAppStore.setState({ walletAddress: addr })

    const userId = useAppStore.getState().userId
    if (userId) {
      // Update wallet in DB
      fetch("/api/user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privyId: user.id, walletAddress: addr }),
      })
        .then(async () => {
          // After wallet is saved to DB, trigger mint for any unminted cards
          const cards = useAppStore.getState().cards
          if (cards.length > 0) {
            try {
              const token = await getAccessToken()
              fetch("/api/mint", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: JSON.stringify({ userId, cardIds: cards.map((c) => c.id), walletAddress: addr }),
              }).catch((e) => {
                // Mint failed post-wallet-sync — DB marks the cards claimed
                // but they have no on-chain presence. /api/admin/remint-cards
                // picks these up on the next reconciliation pass.
                console.warn("auth-sync: wallet-sync mint rejected", e)
              })
            } catch {
              // Can't get auth token — server-side retry will handle it
            }
          }
        })
        .catch((e) => {
          // POST /api/user for the wallet-address update — if this fails the
          // wallet never syncs to DB and mint can't run. Worth knowing.
          console.warn("auth-sync: wallet POST /api/user rejected", e)
        })
    }
  }, [user?.wallet?.address, user?.id, getAccessToken])

  return null
}
