"use client"

import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { CardDetailModal } from "@/components/ui/card-detail-modal"
import { ShareCard } from "@/components/ui/share-card"
import { Button } from "@/components/ui/button"
import { useRouter } from "next/navigation"
import { useState, useEffect } from "react"
import { PlayerCard, RANK_LABELS, type PlayerRank } from "@/types"
import { useAuthFetch } from "@/lib/auth-fetch"
import { refreshUserCards } from "@/lib/marketplace"
import { cn } from "@/lib/utils"
import { ConfirmModal } from "@/components/ui/confirm-modal"

export default function ProfilePage() {
  const router = useRouter()
  const { isAuthenticated, login, logout, displayName, isDemoMode } = useAuth()
  const { hasClaimed, cards, squad, userPoints, userId } = useAppStore()
  const [selectedCard, setSelectedCard] = useState<PlayerCard | null>(null)
  const [balance, setBalance] = useState(0)
  const [claimingFaucet, setClaimingFaucet] = useState(false)
  const [faucetMsg, setFaucetMsg] = useState<string | null>(null)
  const [editingName, setEditingName] = useState(false)
  const [nameInput, setNameInput] = useState("")
  const [nameStatus, setNameStatus] = useState<string | null>(null)
  const [showSignoutConfirm, setShowSignoutConfirm] = useState(false)

  // Fetch balance
  useEffect(() => {
    if (!userId) return
    fetch(`/api/balance?userId=${userId}`).then((r) => r.json()).then((d) => setBalance(d.balance || 0)).catch(() => {})
  }, [userId])

  const handleClaimFaucet = async () => {
    if (!userId) return
    setClaimingFaucet(true)
    setFaucetMsg(null)
    try {
      const res = await fetch("/api/balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "faucet", userId }),
      })
      const data = await res.json()
      if (data.success) {
        setBalance(data.balance)
        setFaucetMsg("$100 claimed!")
      } else {
        setFaucetMsg(data.error || "Failed to claim")
      }
    } catch { setFaucetMsg("Network error") }
    setClaimingFaucet(false)
    setTimeout(() => setFaucetMsg(null), 3000)
  }

  const [profileTab, setProfileTab] = useState<"collection" | "forge">("collection")
  const authFetch = useAuthFetch()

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

  if (!isAuthenticated) {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-20 text-center">
        <div className="text-6xl mb-6">&#128100;</div>
        <h2 className="text-3xl font-black text-white mb-4">Sign In</h2>
        <p className="text-muted mb-4">Sign in to view your profile, cards, and stats.</p>
        <p className="text-muted text-sm mb-8">Use email, Google, or Apple. No crypto wallet needed.</p>
        <Button size="lg" onClick={login}>Sign In</Button>
      </div>
    )
  }

  const starterSlots = ["gk", "def1", "def2", "def3", "mid1", "mid2", "mid3", "fwd1"] as const
  const startersAssigned = starterSlots.filter((s) => squad[s] !== null).length
  const worldClassCount = cards.filter((c) => c.player.rank === "world-class").length
  const eliteCount = cards.filter((c) => c.player.rank === "elite").length
  const firstTeamCount = cards.filter((c) => c.player.rank === "first-team").length
  const squadPlayerCount = cards.filter((c) => c.player.rank === "squad-player").length

  return (
    <div className="max-w-4xl mx-auto p-4 pt-8">
      {/* Profile header */}
      <div className="bg-card border border-card-border rounded-2xl p-6 mb-8">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 bg-primary/20 rounded-full flex items-center justify-center flex-shrink-0">
              <span className="text-primary text-2xl font-black">
                {(displayName || "U")[0].toUpperCase()}
              </span>
            </div>
            <div>
              {editingName ? (
                <div className="flex items-center gap-2 mb-1">
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    maxLength={30}
                    autoFocus
                    className="bg-background border border-primary rounded-lg px-3 py-1 text-white text-lg font-black focus:outline-none w-44"
                  />
                  <button
                    className="text-primary text-xs font-bold hover:text-white"
                    onClick={async () => {
                      if (!userId || !nameInput.trim()) return
                      const res = await fetch("/api/user", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ userId, displayName: nameInput }),
                      })
                      const data = await res.json()
                      if (data.success) {
                        useAppStore.setState({ displayName: data.displayName })
                        setNameStatus(null)
                      } else {
                        setNameStatus(data.error || "Failed")
                      }
                      setEditingName(false)
                    }}
                  >Save</button>
                  <button className="text-muted text-xs hover:text-white" onClick={() => setEditingName(false)}>Cancel</button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <h2 className="text-2xl font-black text-white">{displayName}</h2>
                  <button
                    className="text-muted text-xs hover:text-white"
                    onClick={() => { setNameInput(displayName || ""); setEditingName(true) }}
                    title="Edit username"
                  >&#9998;</button>
                </div>
              )}
              {nameStatus && <p className="text-red-400 text-xs">{nameStatus}</p>}
              <p className="text-muted text-sm">
                {hasClaimed ? `${cards.length} cards` : "No pack claimed yet"}
                {startersAssigned > 0 && ` / ${startersAssigned}/8 starters`}
              </p>
              {isDemoMode && (
                <span className="text-[10px] bg-amber-500/10 text-amber-400 px-2 py-0.5 rounded-full font-semibold">
                  Demo Mode
                </span>
              )}
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setShowSignoutConfirm(true)}>Sign Out</Button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Stat label="Total Cards" value={cards.length} color="text-white" />
          <Stat label="World Class" value={worldClassCount} color="text-yellow-400" />
          <Stat label="Squad Filled" value={`${startersAssigned}/8`} color="text-white" />
          <Stat label="Total Points" value={userPoints.total || 0} color="text-primary" />
          <div className="bg-background rounded-xl p-4 text-center col-span-2 sm:col-span-4">
            <div className="flex items-center justify-center gap-4">
              <div>
                <p className="text-2xl font-black text-green-400">${balance.toFixed(2)}</p>
                <p className="text-muted text-xs">Balance (mock USDC)</p>
              </div>
              <Button size="sm" onClick={handleClaimFaucet} disabled={claimingFaucet} variant="outline">
                {claimingFaucet ? "Claiming..." : "Claim $100"}
              </Button>
            </div>
            {faucetMsg && <p className="text-primary text-xs mt-2">{faucetMsg}</p>}
          </div>
        </div>
      </div>

      {/* Get started CTA */}
      {!hasClaimed && (
        <div className="bg-gradient-to-r from-primary/10 to-primary/5 border border-primary/30 rounded-2xl p-6 mb-8 text-center">
          <h3 className="text-lg font-bold text-white mb-2">Get Started</h3>
          <p className="text-muted text-sm mb-4">Claim your free pack to start collecting player cards.</p>
          <Button onClick={() => router.push("/pack")}>Claim Free Pack</Button>
        </div>
      )}

      {/* Tab switcher */}
      {cards.length > 0 && (
        <div className="flex gap-1 bg-card border border-card-border rounded-xl p-1 mb-6">
          <button onClick={() => setProfileTab("collection")} className={cn("flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all", profileTab === "collection" ? "bg-primary text-white" : "text-muted hover:text-white")}>
            Collection
          </button>
          <button onClick={() => setProfileTab("forge")} className={cn("flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all", profileTab === "forge" ? "bg-red-600 text-white" : "text-muted hover:text-white")}>
            Card Forge
          </button>
        </div>
      )}

      {/* Collection tab */}
      {profileTab === "collection" && cards.length > 0 && (
        <div className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-white">Your Collection</h3>
            <div className="flex gap-2 text-xs flex-wrap">
              {worldClassCount > 0 && (
                <span className="bg-yellow-500/10 text-yellow-400 px-2 py-1 rounded-lg font-bold">
                  {worldClassCount} World Class
                </span>
              )}
              {eliteCount > 0 && (
                <span className="bg-purple-500/10 text-purple-400 px-2 py-1 rounded-lg font-bold">
                  {eliteCount} Elite
                </span>
              )}
              {firstTeamCount > 0 && (
                <span className="bg-blue-500/10 text-blue-400 px-2 py-1 rounded-lg font-bold">
                  {firstTeamCount} First Team
                </span>
              )}
              {squadPlayerCount > 0 && (
                <span className="bg-slate-500/10 text-slate-400 px-2 py-1 rounded-lg font-bold">
                  {squadPlayerCount} Squad Player
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            {[...cards]
              .sort((a, b) => {
                const order = { "world-class": 0, "elite": 1, "first-team": 2, "squad-player": 3 }
                return order[a.player.rank] - order[b.player.rank]
              })
              .map((card) => (
                <PlayerCardComponent
                  key={card.id}
                  player={card.player}
                  card={card}
                  size="sm"
                  isCaptain={squad.captainCardId === card.id}
                  onClick={() => setSelectedCard(card)}
                />
              ))}
          </div>

          {/* Share card */}
          <div className="mt-6 max-w-md mx-auto">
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
              { key: "upward" as const, label: "Combine", desc: "Merge 2-10 cards — more cards + higher rank = better odds" },
              { key: "downward" as const, label: "Burn", desc: "Sacrifice a card for 2-4 lower cards (guaranteed minimums)" },
              { key: "retirement" as const, label: "Replace", desc: "Swap a retiring/unsupported player for same tier" },
            ]).map(({ key, label, desc }) => (
              <button key={key} onClick={() => { setBurnMode(key); setBurnSelected(new Set()); setBurnResult(null); setBurnError(null) }}
                className={cn("flex-1 px-3 py-2.5 rounded-lg text-center transition-all", burnMode === key ? "bg-red-600 text-white" : "text-muted hover:text-white")}>
                <span className="block text-sm font-bold">{label}</span>
                <span className={cn("text-[9px] block", burnMode === key ? "text-white/70" : "text-muted")}>{desc}</span>
              </button>
            ))}
          </div>

          {/* Result */}
          {burnResult && (
            <div className="bg-gradient-to-r from-primary/10 to-accent/10 border border-primary/30 rounded-2xl p-4 mb-4 text-center">
              <p className="text-white font-bold">Forge Complete!</p>
              {burnResult.result && <p className="text-primary">{burnResult.result.playerName} — {RANK_LABELS[burnResult.result.rank as PlayerRank]}</p>}
              {burnResult.results && burnResult.results.map((r: { playerName: string; rank: string }, i: number) => (
                <p key={i} className="text-primary">{r.playerName} — {RANK_LABELS[r.rank as PlayerRank]}</p>
              ))}
            </div>
          )}
          {burnError && <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 mb-4 text-center"><p className="text-red-400 text-sm">{burnError}</p></div>}

          {/* Confirmation modal */}
          {burnConfirm && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-5 mb-4">
              <h4 className="text-red-400 font-bold mb-2">Confirm Burn</h4>
              <p className="text-muted text-sm mb-4">
                This is <strong className="text-white">permanent</strong>. {burnSelected.size} card{burnSelected.size > 1 ? "s" : ""} will be destroyed forever.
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
            {burnMode === "retirement" && <span className="text-muted text-xs ml-2">(select 1 card to replace)</span>}
          </p>
          <div className="flex flex-wrap gap-3 mb-4">
            {eligibleCards.map((card) => (
              <div key={card.id} className="relative">
                <PlayerCardComponent player={card.player} card={card} size="sm"
                  selected={burnSelected.has(card.id)} onClick={() => toggleBurnCard(card.id)} />
                {burnSelected.has(card.id) && (
                  <div className="absolute inset-0 bg-red-500/20 rounded-xl border-2 border-red-500 flex items-center justify-center pointer-events-none">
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
                  ? burnMode === "upward" ? `Combine ${burnSelected.size} Cards` : burnMode === "downward" ? "Burn Card" : "Replace Card"
                  : burnMode === "upward" ? `Select 2-10 cards (no World Class)` : "Select a card"}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Button variant="secondary" className="w-full" onClick={() => router.push("/team")} disabled={cards.length === 0}>
          {startersAssigned > 0 ? "Edit Squad" : "Build Squad"}
        </Button>
        <Button variant="secondary" className="w-full" onClick={() => router.push("/marketplace")}>
          Marketplace
        </Button>
        <Button variant="secondary" className="w-full" onClick={() => router.push("/leaderboard")}>
          Leaderboard
        </Button>
      </div>

      {/* Card detail modal */}
      {selectedCard && (
        <CardDetailModal
          card={selectedCard}
          onClose={() => setSelectedCard(null)}
          isOwned={true}
        />
      )}

      {showSignoutConfirm && (
        <ConfirmModal
          title="Sign Out"
          message="Are you sure you want to sign out? You'll need to sign back in to access your cards and squad."
          confirmText="Sign Out"
          cancelText="Stay"
          variant="danger"
          onConfirm={() => { setShowSignoutConfirm(false); logout() }}
          onCancel={() => setShowSignoutConfirm(false)}
        />
      )}
    </div>
  )
}

function Stat({ label, value, color }: { label: string; value: number | string; color: string }) {
  return (
    <div className="bg-background rounded-xl p-4 text-center">
      <p className={`text-2xl font-black ${color}`}>{value}</p>
      <p className="text-muted text-xs">{label}</p>
    </div>
  )
}
