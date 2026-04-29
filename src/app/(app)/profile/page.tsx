"use client"

import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { CompositeCardModal } from "@/components/ui/composite-card-modal"
import { TradeTab } from "@/components/profile/trade-tab"
import { PackOpening } from "@/components/pack/pack-opening"
import { Button } from "@/components/ui/button"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useState, useEffect } from "react"
import { PlayerCard, Pack, RANK_LABELS, type PlayerRank } from "@/types"
import { useAuthFetch } from "@/lib/auth-fetch"
import { refreshUserCards } from "@/lib/marketplace"
import { cn } from "@/lib/utils"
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
  const tabFromUrl: "collection" | "trade" | "forge" =
    searchParams.get("tab") === "forge" ? "forge" :
    searchParams.get("tab") === "trade" ? "trade" :
    "collection"
  const [profileTab, setProfileTab] = useState<"collection" | "trade" | "forge">(tabFromUrl)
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
    <>
      {/* ---- Editorial hero ---- */}
      <div
        className="px-5 md:px-10 pt-8 md:pt-12 pb-6 border-b border-border-subtle"
        style={{
          background: `
            radial-gradient(80% 60% at 20% 0%, rgba(34,197,94,0.08) 0%, transparent 50%),
            radial-gradient(50% 60% at 90% 0%, rgba(245,182,66,0.06) 0%, transparent 60%),
            linear-gradient(180deg, var(--surface-raised) 0%, var(--surface-base) 100%)
          `,
        }}
      >
        <div className="eyebrow">TeamFooty Player{isDemoMode ? " · Demo mode" : " · Member"}</div>
        <div className="flex flex-row items-center md:items-end gap-3.5 sm:gap-7 mt-3">
          {/* Avatar — brand→gold gradient with serif initial. Smaller on
              mobile (64px) so the name can read inline with it. */}
          <div
            className="w-16 h-16 md:w-24 md:h-24 rounded-full flex items-center justify-center flex-shrink-0 text-text-inverse serif"
            style={{
              background: "linear-gradient(135deg, #22c55e, #0ea66b 50%, #f5b642 100%)",
              fontSize: "28px",
              fontWeight: 700,
              border: "2px solid var(--surface-base)",
              boxShadow: "0 8px 30px rgba(34,197,94,0.18)",
            }}
          >
            {(displayName || "U")[0].toUpperCase()}
          </div>

          <div className="flex-1 min-w-0">
            <h1 className="font-display leading-none md:leading-none text-text-primary text-[24px] md:text-[56px] truncate">
              {displayName}
              <HelpButton name="profile" size="sm" className="ml-2 align-middle" />
            </h1>
            <div className="mt-2 md:mt-2.5 flex flex-wrap items-center gap-2 md:gap-5 text-[11px] md:text-[13px] text-text-secondary">
              <span
                className="mono px-2 py-0.5 rounded-full text-[10px] md:text-[11px]"
                style={{
                  background: "var(--brand-soft)",
                  color: "var(--brand)",
                  letterSpacing: "0.04em",
                }}
              >
                S0 · Founder
              </span>
              <span className="mono uppercase tracking-[0.06em] text-[10px] md:text-[13px] text-muted">
                {hasClaimed ? `${cards.length} cards` : "No pack"}
              </span>
              {startersAssigned > 0 && (
                <span className="hidden md:inline mono">{startersAssigned}/8 starters</span>
              )}
              {userPoints.total > 0 && (
                <span className="hidden md:inline mono">
                  {userPoints.total.toLocaleString()} pts
                </span>
              )}
            </div>
          </div>

          <div className="hidden md:flex items-center gap-2">
            {/* ShareProfileButton is already a styled button — render it
                directly rather than wrapping in another Button. */}
            <ShareProfileButton userId={userId} />
          </div>
        </div>

        {/* Stat mosaic — 3 cells on mobile (one row), 5 on desktop.
            World Class was dropped: the rank-count chips next to the
            "Your Collection" heading already carry that info, so
            having it here too was duplicated noise. Elite + Balance
            stay desktop-only (md:block) since balance has its own
            Season Pool tier card on mobile. */}
        <div className="mt-5 md:mt-7 grid grid-cols-3 md:grid-cols-5 gap-px bg-border-subtle border border-border-subtle rounded-lg overflow-hidden">
          <MosaicStat label="Total points" value={(userPoints.total || 0).toLocaleString()} tone="brand" sub="S0" />
          <MosaicStat label="Cards" value={String(cards.length)} sub={cards.length === 22 ? "at cap" : "/22"} />
          <MosaicStat label="Squad" value={`${startersAssigned}/8`} sub={`${benchFilled}/3 bench`} />
          <MosaicStat label="Elite" value={String(eliteCount)} hideOnMobile />
          <MosaicStat label="Balance" value={balanceLoading ? "—" : `$${balance.toFixed(0)}`} sub="mock USDC" hideOnMobile />
        </div>

        {/* Season Pool tier card (mobile-only, md-down).
            Surfaces the reward tier + progress-to-next-tier in one tile
            since we dropped the desktop Balance / Elite-count cells that
            the mosaic carries on larger screens. */}
        <div
          className="md:hidden mt-5 rounded-lg border p-4"
          style={{
            background: "linear-gradient(180deg, rgba(34,197,94,0.1) 0%, var(--surface-raised) 60%)",
            borderColor: "rgba(34,197,94,0.2)",
          }}
        >
          <div className="flex items-baseline justify-between">
            <div>
              <div className="eyebrow" style={{ color: "var(--brand)" }}>
                Season Pool · Your tier
              </div>
              <h3 className="font-display text-[18px] mt-1 leading-tight">
                Tier III · 2 Elite cards
              </h3>
            </div>
            <span
              className="mono text-[11px] font-medium px-2 py-0.5 rounded-full"
              style={{
                background: "var(--brand-soft)",
                color: "var(--brand)",
                letterSpacing: "0.04em",
              }}
            >
              TOP 12%
            </span>
          </div>
          <div className="mt-3.5">
            <div
              className="w-full h-1.5 rounded-[3px] overflow-hidden"
              style={{ background: "var(--surface-elevated)" }}
            >
              <div
                className="h-full"
                style={{
                  width: "68%",
                  background: "linear-gradient(90deg, var(--brand) 0%, var(--rank-worldclass) 100%)",
                }}
              />
            </div>
            <div className="flex items-baseline justify-between mt-2">
              <span className="mono text-[10px] text-muted tracking-[0.06em]">
                68% TO TIER II
              </span>
              <span className="mono text-[10px] text-text-secondary">
                Needs · 356 pts
              </span>
            </div>
          </div>
        </div>

        {/* Faucet + demo banner — kept below the mosaic so the hero itself
            stays clean; faucet is a one-time onboarding action. */}
        {!balanceLoading && !faucetClaimed && (
          <div className="mt-4 flex items-center gap-3">
            <Button size="sm" variant="outline" onClick={handleClaimFaucet} disabled={claimingFaucet}>
              {claimingFaucet ? "Claiming..." : "Claim $100 faucet"}
            </Button>
            {faucetMsg && <p className="text-primary text-xs">{faucetMsg}</p>}
          </div>
        )}
      </div>

    <div className="px-5 md:px-10 pt-6 pb-16">

      {/* Push notification opt-in. Hidden pre-claim so new users aren't
          hit with a permission prompt before they've done anything. The
          wrapper conditional avoids a visible mb-4 gap when the toggle
          renders null. */}
      {hasClaimed && (
        <div className="mb-4">
          <PushToggle userId={userId} hasClaimed={hasClaimed} />
        </div>
      )}

      {/* To Do List */}
      <ProfileTodoList userId={userId} cards={cards} squad={squad} hasClaimed={hasClaimed} authFetch={authFetch} />

      {/* Get started CTA — claim pack inline. Header stays in-card; the
          redundant "one free per user" tagline + emoji were cut in the
          Day 10 mobile pass. Pull-rate callouts give enough texture. */}
      {!hasClaimed && (
        <div className="bg-gradient-to-r from-primary/10 to-primary/5 border border-primary/30 rounded-lg p-6 mb-8 text-center">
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
        <div className="flex gap-1 bg-card border border-card-border rounded-md p-1 mb-6">
          <button onClick={() => setProfileTab("collection")} className={cn("flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all", profileTab === "collection" ? "bg-primary text-brand-foreground" : "text-muted hover:text-foreground")}>
            Collection
          </button>
          <button onClick={() => setProfileTab("trade")} className={cn("flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all", profileTab === "trade" ? "bg-primary text-brand-foreground" : "text-muted hover:text-foreground")}>
            Trade
          </button>
          <button onClick={() => setProfileTab("forge")} className={cn("flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all", profileTab === "forge" ? "bg-red-600 text-foreground" : "text-muted hover:text-foreground")}>
            Forge
          </button>
        </div>
      )}

      {/* Collection tab */}
      {profileTab === "collection" && cards.length > 0 && (
        <div className="mb-8">
          <div className="flex items-center justify-between mb-3 gap-2">
            <div className="flex items-center gap-2 flex-shrink-0">
              <h3 className="text-base sm:text-lg font-bold text-foreground">Your Collection</h3>
              {/* Share collection — same affordance the share-card preview
                  used to carry, lifted up to the heading row so the
                  collection grid can take the full width below. */}
              <ShareProfileButton userId={userId} />
            </div>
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

          {/* Invite panel sits below the collection grid — the user's
              cards are the primary thing to see when landing on /profile;
              the growth pitch is secondary, deferred until after they've
              looked at what they own. */}
          {hasClaimed && (
            <div className="mt-6">
              <ReferralPanel userId={userId} />
            </div>
          )}
        </div>
      )}

      {/* Trade tab — inventory hub for listings / offers / barters.
          The composite modal collapsed to inspect-only (PR1) so trade
          actions need a single home; this is it, with deep-links into
          the relevant marketplace tabs where the action UI lives. */}
      {profileTab === "trade" && cards.length > 0 && (
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-3">
            <h2 className="font-display text-text-primary text-2xl leading-none">Trade</h2>
          </div>
          <TradeTab />
        </div>
      )}

      {/* Card Forge tab */}
      {profileTab === "forge" && cards.length > 0 && (
        <div className="mb-8">
          {/* Tab heading + contextual help. The Forge has its own help
              entry separate from the Collection help on the page header,
              since the burn/combine/replace mechanic is its own concept. */}
          <div className="flex items-center gap-2 mb-3">
            <h2 className="font-display text-text-primary text-2xl leading-none">Card Forge</h2>
            <HelpButton name="forge" size="sm" />
          </div>
          {/* Forge mode selector — marketplace-style tab bar with a
              colour-coded underline on the active tab. Mode descriptions
              move below the bar so all three buttons stay the same
              compact height regardless of which is active. Underline
              tints: green = Combine (constructive), red = Burn
              (destructive), slate = Retire (neutral swap). */}
          {(() => {
            const modes = [
              { key: "upward" as const,    label: "Combine", desc: "Merge 2-10 cards — more cards + higher rank = better odds.",   underline: "bg-green-500" },
              { key: "downward" as const,  label: "Burn",    desc: "Sacrifice a card for 2-4 lower cards (guaranteed minimums).",  underline: "bg-red-500" },
              { key: "retirement" as const, label: "Retire", desc: "Swap a retiring or unsupported player for a same-tier card.", underline: "bg-slate-400" },
            ]
            const active = modes.find((m) => m.key === burnMode)
            return (
              <>
                <div className="flex border-b border-card-border mb-3">
                  {modes.map(({ key, label, underline }) => (
                    <button
                      key={key}
                      onClick={() => { setBurnMode(key); setBurnSelected(new Set()); setBurnResult(null); setBurnError(null) }}
                      className={cn(
                        "flex-1 px-3 py-2.5 text-center text-sm font-semibold transition-colors relative",
                        burnMode === key ? "text-foreground" : "text-muted hover:text-foreground",
                      )}
                    >
                      {label}
                      {burnMode === key && (
                        <span
                          className={cn("absolute left-0 right-0 -bottom-px h-0.5 rounded-t", underline)}
                          aria-hidden
                        />
                      )}
                    </button>
                  ))}
                </div>
                {active && (
                  <p className="text-muted text-xs mb-4">
                    {active.desc}
                  </p>
                )}
              </>
            )
          })()}

          {/* Result */}
          {burnResult && (
            <div className="bg-gradient-to-r from-primary/10 to-accent/10 border border-primary/30 rounded-lg p-4 mb-4 text-center">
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
            <div className="bg-state-danger/10 border border-state-danger/30 rounded-lg p-5 mb-4">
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
    </>
  )
}

// Mosaic stat — one cell of the hero stat strip. Eyebrow label +
// italic-serif tabular value + optional sub line. Tones: brand (green)
// for "total points", wc (gold) for rank-linked stats, none (primary
// text) for neutral. `hideOnMobile` drops the cell below md so the 2×2
// mobile layout doesn't wrap onto a half-filled third row.
function MosaicStat({ label, value, sub, tone, hideOnMobile }: {
  label: string
  value: string
  sub?: string
  tone?: "brand" | "wc"
  hideOnMobile?: boolean
}) {
  const color = tone === "brand" ? "var(--brand)" : tone === "wc" ? "var(--rank-worldclass)" : "var(--text-primary)"
  return (
    <div
      className={cn(
        "bg-surface-raised px-4 py-4 md:px-[18px] md:py-[18px]",
        hideOnMobile && "hidden md:block",
      )}
    >
      <div className="eyebrow text-[9px]">{label}</div>
      <div
        className="serif tab text-2xl md:text-[32px] leading-none mt-2"
        style={{ color }}
      >
        {value}
      </div>
      {sub && <div className="text-[11px] text-muted mt-1.5">{sub}</div>}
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
    <div className="bg-card border border-card-border rounded-lg p-5 mb-8">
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
      <p className="text-muted text-[11px] sm:text-xs">{label}</p>
    </div>
  )
}
