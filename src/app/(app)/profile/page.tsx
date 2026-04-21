"use client"

import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { CompositeCardModal } from "@/components/ui/composite-card-modal"
import { PackOpening } from "@/components/pack/pack-opening"
import { ShareCard } from "@/components/ui/share-card"
import { Button } from "@/components/ui/button"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useState, useEffect } from "react"
import { PlayerCard, Pack, RANK_LABELS, type PlayerRank } from "@/types"
import { useAuthFetch } from "@/lib/auth-fetch"
import { refreshUserCards } from "@/lib/marketplace"
import { cn } from "@/lib/utils"
import { Skeleton } from "@/components/ui/skeleton"
import { PushToggle } from "@/components/notifications/push-toggle"
import { HelpButton } from "@/components/ui/help-button"
import { ShareProfileButton } from "@/components/profile/share-profile-button"
import { ReferralPanel } from "@/components/profile/referral-panel"
import { getStarterSlotKeys } from "@/lib/formations"

// Exported wrapper — useSearchParams() needs a Suspense boundary for
// Next.js to prerender correctly. The inner component contains all the
// page logic so Suspense only surrounds the search-params read.
export default function ProfilePage() {
  return (
    <Suspense fallback={null}>
      <ProfilePageInner />
    </Suspense>
  )
}

function ProfilePageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { isAuthenticated, login, displayName, isDemoMode } = useAuth()
  const { hasClaimed, cards, squad, userPoints, userId, isSyncing, claimPack, openPack, currentPack } = useAppStore()
  const [selectedCard, setSelectedCard] = useState<PlayerCard | null>(null)

  // Pack opening state (merged from pack page)
  const [showOpening, setShowOpening] = useState(false)
  const [localPack, setLocalPack] = useState<Pack | null>(currentPack)
  const [claiming, setClaiming] = useState(false)
  const [mintStatus, setMintStatus] = useState<string | null>(null)

  const handleClaim = async () => {
    if (!isAuthenticated) { login(); return }
    setClaiming(true)
    setMintStatus("Generating your pack...")
    try {
      // If userId is still null (auth sync may not have finished), wait briefly and retry
      if (!useAppStore.getState().userId) {
        setMintStatus("Setting up your account...")
        // Wait up to 5 seconds for auth sync to complete
        for (let i = 0; i < 10; i++) {
          await new Promise((r) => setTimeout(r, 500))
          if (useAppStore.getState().userId) break
        }
      }
      const result = await claimPack(authFetch)
      if (result.success && result.pack) {
        setLocalPack(result.pack)
        setMintStatus(null)
        setShowOpening(true)
      } else {
        setMintStatus(`Failed: ${result.error || "Unknown error"}`)
        setTimeout(() => setMintStatus(null), 5000)
      }
    } catch (err) {
      setMintStatus(`Error: ${err instanceof Error ? err.message : String(err)}`)
      setTimeout(() => setMintStatus(null), 5000)
    } finally {
      setClaiming(false)
    }
  }

  const handleOpenComplete = () => {
    openPack()
    setShowOpening(false)
    setMintStatus(null)
    // Mobile QA: the "Build Your Team" CTA in pack-opening is the pack's
    // natural next step; staying on /profile made the button look broken.
    // Route to /team so the click actually takes the user somewhere.
    router.push("/team")
  }
  const authFetch = useAuthFetch()

  const [balance, setBalance] = useState(0)
  const [balanceLoading, setBalanceLoading] = useState(true)
  const [claimingFaucet, setClaimingFaucet] = useState(false)
  const [faucetClaimed, setFaucetClaimed] = useState(false)
  const [faucetMsg, setFaucetMsg] = useState<string | null>(null)


  // Fetch balance (auth required)
  useEffect(() => {
    if (!userId) { setBalanceLoading(false); return }
    setBalanceLoading(true)
    authFetch(`/api/balance?userId=${userId}`)
      .then((r) => r.json())
      .then((d) => {
        setBalance(d.balance || 0)
        setFaucetClaimed(Boolean(d.faucetClaimed))
      })
      .catch(() => {})
      .finally(() => setBalanceLoading(false))
  }, [userId, authFetch])

  const handleClaimFaucet = async () => {
    if (!userId || faucetClaimed) return
    setClaimingFaucet(true)
    setFaucetMsg(null)
    try {
      const res = await authFetch("/api/balance", {
        method: "POST",
        body: JSON.stringify({ action: "faucet", userId }),
      })
      const data = await res.json()
      if (data.success) {
        setBalance(data.balance)
        setFaucetClaimed(true)
        setFaucetMsg("$100 claimed! (one-time Season Zero grant)")
      } else {
        setFaucetMsg(data.error || "Failed to claim")
      }
    } catch { setFaucetMsg("Network error") }
    setClaimingFaucet(false)
    setTimeout(() => setFaucetMsg(null), 3000)
  }

  // Tab is driven off ?tab=forge so the sidebar "Card Forge" link + the
  // /burn redirect both land here. useSearchParams is reactive — navigating
  // from /profile → /profile?tab=forge updates the URL without remounting,
  // and this hook picks the change up so the tab switches in place.
  const tabFromUrl: "collection" | "forge" = searchParams.get("tab") === "forge" ? "forge" : "collection"
  const [profileTab, setProfileTab] = useState<"collection" | "forge">(tabFromUrl)
  useEffect(() => {
    setProfileTab(tabFromUrl)
  }, [tabFromUrl])

  // Burn state
  const [burnMode, setBurnMode] = useState<"upward" | "downward" | "retirement">("upward")
  const [burnSelected, setBurnSelected] = useState<Set<string>>(new Set())
  const [burnProcessing, setBurnProcessing] = useState(false)
  const [burnResult, setBurnResult] = useState<any>(null)
  const [burnError, setBurnError] = useState<string | null>(null)
  const [burnConfirm, setBurnConfirm] = useState(false)

  // Combine: 2-10 cards of any non-World Class rank → chance at higher
  // Burn: 1 non-Squad Player card → 2-4 lower rank cards
  // Replace: 1 card → 1 same rank replacement

  const toggleBurnCard = (id: string) => {
    // Downward (Burn) and Retirement (Replace) are single-select. Clicking
    // a new card replaces the current selection instead of adding to it;
    // clicking the already-selected card clears it. Upward (Combine) keeps
    // the multi-select set semantics (2–10 cards).
    if (burnMode === "downward" || burnMode === "retirement") {
      setBurnSelected((prev) => (prev.has(id) ? new Set() : new Set([id])))
      return
    }
    const next = new Set(burnSelected)
    next.has(id) ? next.delete(id) : next.add(id)
    setBurnSelected(next)
  }

  const burnSelectedCards = cards.filter((c) => burnSelected.has(c.id))
  const burnSelectedRank = burnSelectedCards[0]?.player.rank || null
  const burnAllSameRank = burnSelectedCards.every((c) => c.player.rank === burnSelectedRank)

  const canBurn = () => {
    if (burnSelected.size === 0) return false
    if (burnMode === "upward") return burnSelected.size >= 2 && burnSelected.size <= 10 && !burnSelectedCards.some((c) => c.player.rank === "world-class")
    if (burnMode === "downward") return burnSelected.size === 1 && burnSelectedRank !== "squad-player"
    if (burnMode === "retirement") return burnSelected.size === 1
    return false
  }

  // Filter cards by eligible rank for each mode
  const eligibleCards = cards.filter((c) => {
    if (burnMode === "upward") return c.player.rank !== "world-class" // Can't combine World Class
    if (burnMode === "downward") return c.player.rank !== "squad-player" // Can't burn down Squad Player
    return true // Replace: any card
  })

  const handleBurn = async () => {
    if (!userId || !canBurn()) return
    setBurnProcessing(true)
    setBurnError(null)
    setBurnResult(null)
    setBurnConfirm(false)
    try {
      const res = await authFetch("/api/burn", { method: "POST", body: JSON.stringify({ action: burnMode, userId, cardIds: [...burnSelected] }) })
      const data = await res.json()
      if (data.success) {
        setBurnResult(data)
        setBurnSelected(new Set())
        // Wait a moment for DB to commit, then refresh
        await new Promise((r) => setTimeout(r, 300))
        const fresh = await refreshUserCards(userId)
        useAppStore.setState({ cards: fresh })
      } else {
        setBurnError(data.error || "Burn failed")
      }
    } catch (err) { setBurnError(String(err)) }
    setBurnProcessing(false)
  }

  // Pack opening animation overlay
  if (showOpening && localPack) {
    return <PackOpening pack={localPack} onComplete={handleOpenComplete} />
  }

  if (!isAuthenticated) {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-20 text-center">
        <div className="text-6xl mb-6">&#128100;</div>
        <h2 className="text-3xl font-black text-foreground mb-4">Sign in</h2>
        <p className="text-muted mb-8">Sign in to view your profile, cards, and stats.</p>
        <Button size="lg" onClick={login}>Sign in</Button>
      </div>
    )
  }

  const starterSlots = getStarterSlotKeys(squad.formationId as string || "1-3-3-1")
  const squadAny = squad as Record<string, unknown>
  const startersAssigned = starterSlots.filter((s) => squadAny[s] !== null && squadAny[s] !== undefined).length
  const benchSlots = squad.bench as (string | null)[] || []
  const benchFilled = benchSlots.filter(Boolean).length
  const worldClassCount = cards.filter((c) => c.player.rank === "world-class").length
  const eliteCount = cards.filter((c) => c.player.rank === "elite").length
  const firstTeamCount = cards.filter((c) => c.player.rank === "first-team").length
  const squadPlayerCount = cards.filter((c) => c.player.rank === "squad-player").length

  return (
    <div className="max-w-4xl mx-auto p-3 sm:p-4 pt-4 sm:pt-8">
      {/* Profile header */}
      <div className="bg-card border border-card-border rounded-2xl p-4 sm:p-6 mb-6 sm:mb-8">
        <div className="flex items-center justify-between mb-4 sm:mb-6">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <div className="w-10 h-10 sm:w-16 sm:h-16 bg-primary/20 rounded-full flex items-center justify-center flex-shrink-0">
              <span className="text-primary text-lg sm:text-2xl font-black">
                {(displayName || "U")[0].toUpperCase()}
              </span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-lg sm:text-2xl font-black text-foreground truncate">{displayName}</h2>
                <HelpButton name="profile" size="sm" />
              </div>
              <div className="flex items-center gap-3 mt-0.5">
                <p className="text-muted text-sm">
                  {hasClaimed ? `${cards.length} cards` : "No pack claimed yet"}
                  {startersAssigned > 0 && ` / ${startersAssigned}/8 starters`}
                </p>
                <span className="text-muted/30">·</span>
                <ShareProfileButton userId={userId} />
              </div>
              {isDemoMode && (
                <span className="text-[10px] bg-amber-500/10 text-amber-400 px-2 py-0.5 rounded-full font-semibold">
                  Demo Mode
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2 sm:gap-3">
          <Stat label="Cards" value={cards.length} color="text-foreground" />
          <Stat label="World Class" value={worldClassCount} color="text-yellow-400" />
          <Stat label="Squad" value={`${startersAssigned}/8`} color="text-foreground" />
          <Stat label="Points" value={userPoints.total || 0} color="text-primary" />
          <div className="bg-background rounded-xl p-3 sm:p-4 text-center col-span-4">
            {balanceLoading ? (
              <div className="flex items-center justify-center gap-4">
                <div>
                  <Skeleton className="h-8 w-28 mx-auto mb-1" />
                  <Skeleton className="h-3 w-24 mx-auto" />
                </div>
                <Skeleton className="h-9 w-24 rounded-lg" />
              </div>
            ) : (
              <div className="flex items-center justify-center gap-4">
                <div>
                  <p className="text-2xl font-black text-green-400">${balance.toFixed(2)}</p>
                  <p className="text-muted text-xs">Balance (mock USDC)</p>
                </div>
                {faucetClaimed ? (
                  <span className="text-muted text-xs italic">Faucet claimed</span>
                ) : (
                  <Button size="sm" onClick={handleClaimFaucet} disabled={claimingFaucet} variant="outline">
                    {claimingFaucet ? "Claiming..." : "Claim $100"}
                  </Button>
                )}
              </div>
            )}
            {faucetMsg && <p className="text-primary text-xs mt-2">{faucetMsg}</p>}
          </div>
        </div>
      </div>

      {/* Push notification opt-in. Hidden pre-claim so new users aren't
          hit with a permission prompt before they've done anything. The
          wrapper conditional avoids a visible mb-4 gap when the toggle
          renders null. */}
      {hasClaimed && (
        <div className="mb-4">
          <PushToggle userId={userId} hasClaimed={hasClaimed} />
        </div>
      )}

      {/* Referral panel — invite link + tier badges. Hidden pre-claim too
          so the first impression isn't a growth pitch. */}
      {hasClaimed && <ReferralPanel userId={userId} />}

      {/* To Do List */}
      <ProfileTodoList userId={userId} cards={cards} squad={squad} hasClaimed={hasClaimed} authFetch={authFetch} />

      {/* Get started CTA — claim pack inline. Header stays in-card; the
          redundant "one free per user" tagline + emoji were cut in the
          Day 10 mobile pass. Pull-rate callouts give enough texture. */}
      {!hasClaimed && (
        <div className="bg-gradient-to-r from-primary/10 to-primary/5 border border-primary/30 rounded-2xl p-6 mb-8 text-center">
          <h3 className="text-xl font-black text-foreground mb-1">Claim your free pack</h3>
          <p className="text-muted text-sm mb-4">11 random player cards — enough to build a full team.</p>
          <div className="flex justify-center gap-4 text-xs text-muted mb-4">
            <span className="text-yellow-400 font-bold">2% World Class</span>
            <span className="text-purple-400 font-bold">8% Elite</span>
            <span className="text-blue-400 font-bold">25% First Team</span>
          </div>
          {mintStatus && <p className="text-primary text-sm mb-3 animate-pulse">{mintStatus}</p>}
          <Button onClick={handleClaim} disabled={claiming || isSyncing} size="lg">
            {isSyncing ? "Setting up..." : claiming ? "Generating..." : "Claim pack"}
          </Button>
        </div>
      )}

      {/* Tab switcher */}
      {cards.length > 0 && (
        <div className="flex gap-1 bg-card border border-card-border rounded-xl p-1 mb-6">
          <button onClick={() => setProfileTab("collection")} className={cn("flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all", profileTab === "collection" ? "bg-primary text-foreground" : "text-muted hover:text-foreground")}>
            Collection
          </button>
          <button onClick={() => setProfileTab("forge")} className={cn("flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all", profileTab === "forge" ? "bg-red-600 text-foreground" : "text-muted hover:text-foreground")}>
            Card Forge
          </button>
        </div>
      )}

      {/* Collection tab */}
      {profileTab === "collection" && cards.length > 0 && (
        <div className="mb-8">
          <div className="flex items-center justify-between mb-3 gap-2">
            <h3 className="text-base sm:text-lg font-bold text-foreground flex-shrink-0">Your Collection</h3>
            <div className="flex gap-1.5 text-[10px] sm:text-xs overflow-x-auto flex-shrink-0">
              {worldClassCount > 0 && (
                <span className="bg-yellow-500/10 text-yellow-400 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-lg font-bold whitespace-nowrap">
                  {worldClassCount} WC
                </span>
              )}
              {eliteCount > 0 && (
                <span className="bg-purple-500/10 text-purple-400 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-lg font-bold whitespace-nowrap">
                  {eliteCount} Elite
                </span>
              )}
              {firstTeamCount > 0 && (
                <span className="bg-blue-500/10 text-blue-400 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-lg font-bold whitespace-nowrap">
                  {firstTeamCount} FT
                </span>
              )}
              {squadPlayerCount > 0 && (
                <span className="bg-slate-500/10 text-slate-400 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-lg font-bold whitespace-nowrap">
                  {squadPlayerCount} SP
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
            {[...cards]
              .sort((a, b) => {
                const order = { "world-class": 0, "elite": 1, "first-team": 2, "squad-player": 3 }
                return order[a.player.rank] - order[b.player.rank]
              })
              .map((card, i) => (
                <div key={card.id} className="card-reveal" style={{ animationDelay: `${i * 60}ms` }}>
                  <PlayerCardComponent
                    player={card.player}
                    card={card}
                    size="sm"
                    isCaptain={squad.captainCardId === card.id}
                    onClick={() => setSelectedCard(card)}
                  />
                </div>
              ))}
          </div>

          {/* Share card */}
          <div className="mt-4 sm:mt-6 max-w-sm mx-auto">
            <ShareCard type="pack" cards={cards} displayName={displayName || "Player"} />
          </div>
        </div>
      )}

      {/* Card Forge tab */}
      {profileTab === "forge" && cards.length > 0 && (
        <div className="mb-8">
          {/* Forge mode selector */}
          <div className="flex gap-1 bg-card border border-card-border rounded-xl p-1 mb-4">
            {([
              { key: "upward" as const, label: "Combine", desc: "Merge 2-10 cards — more cards + higher rank = better odds", activeClass: "bg-green-600 text-foreground" },
              { key: "downward" as const, label: "Burn", desc: "Sacrifice a card for 2-4 lower cards (guaranteed minimums)", activeClass: "bg-red-600 text-foreground" },
              { key: "retirement" as const, label: "Retire", desc: "Swap a retiring/unsupported player for same tier", activeClass: "bg-slate-500 text-foreground" },
            ]).map(({ key, label, desc, activeClass }) => (
              <button key={key} onClick={() => { setBurnMode(key); setBurnSelected(new Set()); setBurnResult(null); setBurnError(null) }}
                className={cn("flex-1 px-3 py-2.5 rounded-lg text-center transition-all", burnMode === key ? activeClass : "text-muted hover:text-foreground")}>
                <span className="block text-sm font-bold">{label}</span>
                <span className={cn("text-[9px] block", burnMode === key ? "text-foreground/70" : "text-muted")}>{desc}</span>
              </button>
            ))}
          </div>

          {/* Result */}
          {burnResult && (
            <div className="bg-gradient-to-r from-primary/10 to-accent/10 border border-primary/30 rounded-2xl p-4 mb-4 text-center">
              <p className="text-foreground font-bold">Forge Complete!</p>
              {burnResult.result && <p className="text-primary">{burnResult.result.playerName} — {RANK_LABELS[burnResult.result.rank as PlayerRank]}</p>}
              {burnResult.results && burnResult.results.map((r: { playerName: string; rank: string }, i: number) => (
                <p key={i} className="text-primary">{r.playerName} — {RANK_LABELS[r.rank as PlayerRank]}</p>
              ))}
            </div>
          )}
          {burnError && <div className="bg-state-danger/10 border border-state-danger/20 rounded-xl p-3 mb-4 text-center"><p className="text-state-danger text-sm">{burnError}</p></div>}

          {/* Confirmation modal */}
          {burnConfirm && (
            <div className="bg-state-danger/10 border border-state-danger/30 rounded-2xl p-5 mb-4">
              <h4 className="text-state-danger font-bold mb-2">Confirm burn</h4>
              <p className="text-muted text-sm mb-4">
                This is <strong className="text-foreground">permanent</strong>. {burnSelected.size} card{burnSelected.size > 1 ? "s" : ""} will be destroyed forever.
                {burnMode === "upward" && " You will receive 1 card. Higher total weight = better odds at a higher rank."}
                {burnMode === "downward" && burnSelectedRank === "world-class" && " You will receive 2-4 cards (guaranteed at least 1 Elite)."}
                {burnMode === "downward" && burnSelectedRank === "elite" && " You will receive 2-3 cards (guaranteed at least 1 First Team)."}
                {burnMode === "downward" && burnSelectedRank === "first-team" && " You will receive 2 Squad Player cards."}
                {burnMode === "retirement" && " You will receive 1 card of the same rank."}
              </p>
              <div className="flex gap-3 justify-center">
                <Button variant="outline" size="sm" onClick={() => setBurnConfirm(false)}>Cancel</Button>
                <Button size="sm" onClick={handleBurn} disabled={burnProcessing} className="bg-red-600 hover:bg-red-700">
                  {burnProcessing ? "Forging..." : "Confirm Burn"}
                </Button>
              </div>
            </div>
          )}

          {/* Card selection */}
          <p className="text-muted text-sm mb-3">
            Select cards ({burnSelected.size} selected)
            {burnMode === "upward" && <span className="text-muted text-xs ml-2">(min 2, max 10 — any rank except World Class, can mix)</span>}
            {burnMode === "downward" && <span className="text-muted text-xs ml-2">(select 1 — excludes Squad Player)</span>}
            {burnMode === "retirement" && <span className="text-muted text-xs ml-2">(select 1 card to retire)</span>}
          </p>
          <div className="flex flex-wrap gap-3 mb-4">
            {eligibleCards.map((card) => (
              <div key={card.id} className="relative">
                <PlayerCardComponent player={card.player} card={card} size="sm"
                  selected={burnSelected.has(card.id)} onClick={() => toggleBurnCard(card.id)} />
                {burnSelected.has(card.id) && (
                  <div className="absolute inset-0 bg-state-danger/20 rounded-xl border-2 border-state-danger flex items-center justify-center pointer-events-none">
                    <span className="text-xl">&#128293;</span>
                  </div>
                )}
              </div>
            ))}
          </div>

          {burnSelected.size > 0 && !burnConfirm && (
            <div className="text-center">
              <Button onClick={() => setBurnConfirm(true)} disabled={!canBurn()} className={cn(canBurn() ? "bg-red-600 hover:bg-red-700" : "opacity-50")}>
                {canBurn()
                  ? burnMode === "upward" ? `Combine ${burnSelected.size} Cards` : burnMode === "downward" ? "Burn Card" : "Retire Card"
                  : burnMode === "upward" ? `Select 2-10 cards (no World Class)` : "Select a card"}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Contextual "edit squad" CTA — only shows when the user has cards
          but hasn't finished assigning starters. Market + Ranks are in the
          global navbar; duplicating them here was clutter per Day 10 QA. */}
      {cards.length > 0 && startersAssigned < 8 && (
        <div className="mb-20 sm:mb-0">
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => router.push("/team")}
          >
            {startersAssigned > 0 ? "Finish your squad →" : "Build your squad →"}
          </Button>
        </div>
      )}

      {/* Card detail modal */}
      {selectedCard && (
        <CompositeCardModal
          card={selectedCard}
          onClose={() => setSelectedCard(null)}
        />
      )}

    </div>
  )
}

// Formation slot derivation moved to @/lib/formations (getStarterSlotKeys)
// so client + server share one source of truth and can't drift.

type TodoItem = { id: string; title: string; desc: string; link: string; priority: "urgent" | "high" | "low" }

function ProfileTodoList({ userId, cards, squad, hasClaimed, authFetch }: {
  userId: string | null
  cards: PlayerCard[]
  squad: Record<string, unknown>
  hasClaimed: boolean
  authFetch: ReturnType<typeof useAuthFetch>
}) {
  const [todos, setTodos] = useState<TodoItem[]>([])

  useEffect(() => {
    async function check() {
      const items: TodoItem[] = []

      // 1. Claim pack
      if (!hasClaimed) {
        items.push({ id: "pack", title: "Claim Your Free Pack", desc: "Get 11 player cards to start playing", link: "/profile", priority: "high" })
      }

      if (cards.length > 0) {
        const formationId = (squad.formationId as string) || "1-3-3-1"
        const starterSlots = getStarterSlotKeys(formationId)
        const emptyStarters = starterSlots.filter((s) => !squad[s])
        const benchSlots = (squad.bench as (string | null)[]) || []
        const benchFilled = benchSlots.filter(Boolean).length

        // 2. Incomplete starters
        if (emptyStarters.length > 0) {
          items.push({
            id: "squad", title: "Complete Your Starting Lineup",
            desc: `${emptyStarters.length} of ${starterSlots.length} starter slots empty (${formationId})`,
            link: "/team", priority: "high",
          })
        }

        // 3. Select captain
        if (!squad.captainCardId) {
          items.push({ id: "captain", title: "Select a Captain", desc: "Your captain earns 1.5x points — pick wisely!", link: "/team", priority: "high" })
        }

        // 4. Bench incomplete
        if (benchFilled < 3) {
          items.push({
            id: "bench", title: "Fill Your Bench",
            desc: `${benchFilled}/3 bench slots filled — subs protect you from injuries`,
            link: "/team", priority: "low",
          })
        }

        // 5. Check if assigned squad cards are still owned
        // (card might have been sold/burned but squad slot still references it)
        const myCardIds = new Set(cards.map((c) => c.id))
        const missingStarters = starterSlots.filter((s) => {
          const cardId = squad[s] as string | null
          return cardId && !myCardIds.has(cardId)
        })
        if (missingStarters.length > 0) {
          items.push({
            id: "missing-starter", title: "Replace Missing Starters",
            desc: `${missingStarters.length} starter${missingStarters.length > 1 ? "s" : ""} no longer in your collection`,
            link: "/team", priority: "urgent",
          })
        }

        const missingBench = benchSlots.filter((id) => id && !myCardIds.has(id))
        if (missingBench.length > 0) {
          items.push({
            id: "missing-bench", title: "Replace Missing Bench Players",
            desc: `${missingBench.length} bench player${missingBench.length > 1 ? "s" : ""} no longer in your collection`,
            link: "/team", priority: "urgent",
          })
        }
      }

      // 6. Check barter offers for missing cards OR unread barter notifications
      if (userId && cards.length > 0) {
        try {
          const res = await authFetch("/api/barter", {
            method: "POST",
            body: JSON.stringify({ action: "get-open-barters", userId }),
          })
          const data = await res.json()
          const myOffers = (data.offers || []).filter((o: { proposer_id: string }) => o.proposer_id === userId)
          const myCardIds = new Set(cards.map((c) => c.id))
          let staleCount = 0
          for (const offer of myOffers) {
            const offeredIds: string[] = offer.offered_card_ids || []
            if (offeredIds.some((id) => !myCardIds.has(id))) staleCount++
          }
          if (staleCount > 0) {
            items.push({
              id: "barter", title: "Update Barter Offers",
              desc: `${staleCount} offer${staleCount > 1 ? "s" : ""} reference cards you no longer own`,
              link: "/marketplace", priority: "urgent",
            })
          }
        } catch {
          // Non-critical — barter check failed, skip this todo item
        }

        // Also check for unread barter update notifications (cards burned/sold from active offers)
        try {
          const notifRes = await authFetch("/api/notifications?" + new URLSearchParams({ userId }))
          const notifData = await notifRes.json()
          const unreadBarter = (notifData.notifications || []).filter(
            (n: { type: string; read: boolean }) => n.type === "barter_update" && !n.read
          )
          if (unreadBarter.length > 0) {
            const latestMsg = unreadBarter[0]?.message || "A card was removed from your barter offer"
            items.push({
              id: "barter-update", title: "Review Barter Offer",
              desc: latestMsg,
              link: "/marketplace?tab=barter", priority: "urgent",
            })
          }
        } catch {
          // Non-critical
        }
      }

      setTodos(items)
    }

    check()
  }, [userId, cards, squad, hasClaimed, authFetch])

  if (todos.length === 0) return null

  return (
    <div className="bg-card border border-card-border rounded-2xl p-5 mb-8">
      <div className="flex items-center gap-2 mb-3">
        <span className="text-lg">&#9745;</span>
        <h3 className="text-lg font-bold text-foreground">To Do</h3>
        <span className="bg-primary/10 text-primary text-xs font-bold px-2 py-0.5 rounded-full">{todos.length}</span>
      </div>
      <div className="space-y-2">
        {todos.map((todo) => (
          <a
            key={todo.id}
            href={todo.link}
            className={cn(
              "flex items-center justify-between rounded-xl px-4 py-3 transition-colors",
              todo.priority === "urgent"
                ? "bg-state-danger/10 border border-state-danger/20 hover:bg-state-danger/15"
                : todo.priority === "low"
                ? "bg-background/50 hover:bg-foreground/5"
                : "bg-background hover:bg-foreground/5"
            )}
          >
            <div>
              <p className={cn("text-sm font-bold",
                todo.priority === "urgent" ? "text-state-danger" : todo.priority === "low" ? "text-muted" : "text-foreground"
              )}>
                {todo.title}
              </p>
              <p className="text-muted text-xs">{todo.desc}</p>
            </div>
            <span className={cn("text-lg", todo.priority === "urgent" ? "text-state-danger" : "text-muted")}>&#8594;</span>
          </a>
        ))}
      </div>
    </div>
  )
}

function Stat({ label, value, color }: { label: string; value: number | string; color: string }) {
  return (
    <div className="bg-background rounded-xl p-2.5 sm:p-4 text-center">
      <p className={`text-lg sm:text-2xl font-black ${color}`}>{value}</p>
      <p className="text-muted text-[10px] sm:text-xs">{label}</p>
    </div>
  )
}
