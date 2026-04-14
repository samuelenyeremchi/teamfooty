"use client"

import { useState } from "react"
import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { useAuthFetch } from "@/lib/auth-fetch"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { RANK_LABELS, type PlayerRank } from "@/types"
import { refreshUserCards } from "@/lib/marketplace"

type BurnMode = "upward" | "downward" | "retirement"

export default function BurnPage() {
  const { isAuthenticated, login } = useAuth()
  const { cards, userId } = useAppStore()
  const authFetch = useAuthFetch()
  const [mode, setMode] = useState<BurnMode>("upward")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [burning, setBurning] = useState(false)
  const [result, setResult] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)

  if (!isAuthenticated) {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-20 text-center">
        <div className="text-6xl mb-6">&#128293;</div>
        <h2 className="text-3xl font-black text-white mb-4">Card Forge</h2>
        <p className="text-muted mb-8">Sign in to burn and forge cards.</p>
        <Button size="lg" onClick={login}>Sign In</Button>
      </div>
    )
  }

  const toggleCard = (id: string) => {
    const next = new Set(selected)
    next.has(id) ? next.delete(id) : next.add(id)
    setSelected(next)
  }

  const selectedCards = cards.filter((c) => selected.has(c.id))
  const selectedRank = selectedCards[0]?.player.rank || null

  // Filter cards by eligible rank for each mode
  const eligibleCards = cards.filter((c) => {
    if (mode === "upward") return c.player.rank !== "world-class"
    if (mode === "downward") return c.player.rank !== "squad-player"
    return true
  })

  const canBurn = () => {
    if (selected.size === 0) return false
    if (mode === "upward") return selected.size >= 2 && selected.size <= 10 && !selectedCards.some((c) => c.player.rank === "world-class")
    if (mode === "downward") return selected.size === 1 && selectedRank !== "squad-player"
    if (mode === "retirement") return selected.size === 1
    return false
  }

  const handleBurn = async () => {
    if (!userId || !canBurn()) return
    setBurning(true); setError(null); setResult(null)
    try {
      const res = await authFetch("/api/burn", { method: "POST", body: JSON.stringify({ action: mode, userId, cardIds: [...selected] }) })
      const data = await res.json()
      if (data.success) {
        setResult(data); setSelected(new Set())
        const fresh = await refreshUserCards(userId)
        if (fresh.length > 0) useAppStore.setState({ cards: fresh })
      } else { setError(data.error || "Burn failed") }
    } catch (err) { setError(String(err)) }
    setBurning(false)
  }

  return (
    <div className="max-w-4xl mx-auto p-4 pt-8">
      <div className="mb-6">
        <h2 className="text-3xl font-black text-white mb-2">Card Forge</h2>
        <p className="text-muted">Burn cards to forge new ones. All burns are permanent.</p>
      </div>

      {/* Mode tabs */}
      <div className="flex gap-1 bg-card border border-card-border rounded-xl p-1 mb-6">
        {([
          { key: "upward" as const, label: "Combine", desc: "5 lower → 1 higher", activeClass: "bg-green-600 text-white" },
          { key: "downward" as const, label: "Burn", desc: "1 higher → 2 lower", activeClass: "bg-red-600 text-white" },
          { key: "retirement" as const, label: "Retire", desc: "1:1 same rank", activeClass: "bg-slate-500 text-white" },
        ]).map(({ key, label, desc, activeClass }) => (
          <button key={key} onClick={() => { setMode(key); setSelected(new Set()); setResult(null); setError(null) }}
            className={cn("flex-1 px-3 py-2.5 rounded-lg text-sm font-semibold transition-all", mode === key ? activeClass : "text-muted hover:text-white")}>
            <span className="block">{label}</span>
            <span className={cn("text-[10px] font-normal", mode === key ? "text-white/70" : "text-muted")}>{desc}</span>
          </button>
        ))}
      </div>

      {/* Odds display */}
      <div className="bg-card border border-card-border rounded-2xl p-5 mb-6">
        {mode === "upward" && (
          <div className="space-y-2">
            <p className="text-muted text-sm mb-2">Merge 2-10 cards of any rank (except World Class). More cards + higher ranks = better odds at a higher-rank result.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="bg-background rounded-xl p-3"><p className="text-slate-400 font-bold text-sm">Squad Player</p><p className="text-muted text-xs">Weight: 1x</p></div>
              <div className="bg-background rounded-xl p-3"><p className="text-blue-400 font-bold text-sm">First Team</p><p className="text-muted text-xs">Weight: 2x</p></div>
              <div className="bg-background rounded-xl p-3"><p className="text-purple-400 font-bold text-sm">Elite</p><p className="text-muted text-xs">Weight: 4x</p></div>
              <div className="bg-background rounded-xl p-3"><p className="text-yellow-400 font-bold text-sm">Tip</p><p className="text-muted text-xs">Mix ranks! 3 Elite = more weight than 5 Squad Players</p></div>
            </div>
          </div>
        )}
        {mode === "downward" && (
          <div className="grid grid-cols-3 gap-2 text-sm">
            <div className="bg-background rounded-xl p-3 text-center"><p className="text-yellow-400 font-bold">World Class</p><p className="text-muted text-xs">→ 2x Elite</p></div>
            <div className="bg-background rounded-xl p-3 text-center"><p className="text-purple-400 font-bold">Elite</p><p className="text-muted text-xs">→ 2x First Team</p></div>
            <div className="bg-background rounded-xl p-3 text-center"><p className="text-blue-400 font-bold">First Team</p><p className="text-muted text-xs">→ 2x Squad Player</p></div>
          </div>
        )}
        {mode === "retirement" && <p className="text-muted text-sm">Retire 1 card → receive 1 random card of the same rank. Use this when a player is eliminated or you want a different player.</p>}
      </div>

      {/* Result */}
      {result && (
        <div className="bg-gradient-to-r from-primary/10 to-accent/10 border border-primary/30 rounded-2xl p-6 mb-6 text-center">
          <h3 className="text-xl font-black text-white mb-2">Forge Complete!</h3>
          { (result as {result?: {playerName: string; rank: string}}).result && (
            <div>
              <p className="text-primary font-bold text-lg">{(result.result as Record<string, string>).playerName}</p>
              <p className="text-muted text-sm">{RANK_LABELS[(result.result as Record<string, string>).rank as PlayerRank]}</p>
            </div>
          )}
          {result.results && (
            <div className="flex justify-center gap-4 mt-2">
              {(result.results as { playerName: string; rank: string }[]).map((r, i) => (
                <div key={i}><p className="text-primary font-bold">{r.playerName}</p><p className="text-muted text-xs">{RANK_LABELS[r.rank as PlayerRank]}</p></div>
              ))}
            </div>
          )}
        </div>
      )}
      {error && <div className="bg-red-500/10 border border-red-500/20 rounded-2xl p-4 mb-6 text-center"><p className="text-red-400 text-sm">{error}</p></div>}

      {/* Card selection */}
      <h3 className="text-lg font-bold text-white mb-3">
        Select Cards ({selected.size})
        {mode === "upward" && <span className="text-muted text-xs ml-2">(min 2, max 10 — any rank except World Class, can mix)</span>}
        {mode === "downward" && <span className="text-muted text-xs ml-2">(select 1 — excludes Squad Player)</span>}
        {mode === "retirement" && <span className="text-muted text-xs ml-2">(select 1 card to retire)</span>}
      </h3>
      {eligibleCards.length === 0 ? <p className="text-muted text-sm">No eligible cards. Claim your pack first.</p> : (
        <div className="flex flex-wrap gap-3 mb-20">
          {eligibleCards.map((card) => (
            <div key={card.id} className="relative">
              <PlayerCardComponent player={card.player} card={card} size="sm" selected={selected.has(card.id)} onClick={() => toggleCard(card.id)} />
              {selected.has(card.id) && <div className="absolute inset-0 bg-red-500/20 rounded-xl border-2 border-red-500 flex items-center justify-center pointer-events-none"><span className="text-2xl">&#128293;</span></div>}
            </div>
          ))}
        </div>
      )}

      {/* Burn button */}
      {selected.size > 0 && (
        <div className="fixed bottom-20 md:bottom-8 left-0 right-0 flex justify-center z-30">
          <Button onClick={handleBurn} disabled={!canBurn() || burning} size="lg" className={cn(canBurn() ? "bg-red-600 hover:bg-red-700" : "opacity-50", "shadow-2xl")}>
            {burning ? "Forging..." : canBurn() ? mode === "upward" ? `Combine ${selected.size} Cards` : mode === "downward" ? "Burn Card" : "Retire Card" : mode === "upward" ? "Select 2-10 cards (no World Class)" : "Select a card"}
          </Button>
        </div>
      )}
    </div>
  )
}
