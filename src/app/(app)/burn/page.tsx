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

const UPWARD_REQ: Record<string, number> = { "squad-player": 5, "first-team": 5, "elite": 3 }
const UPWARD_ODDS: Record<string, { rank: string; pct: number }[]> = {
  "squad-player": [{ rank: "First Team", pct: 75 }, { rank: "Elite", pct: 20 }, { rank: "World Class", pct: 5 }],
  "first-team": [{ rank: "Elite", pct: 75 }, { rank: "World Class", pct: 25 }],
  "elite": [{ rank: "World Class", pct: 60 }, { rank: "Elite (different)", pct: 40 }],
}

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
  const allSameRank = selectedCards.every((c) => c.player.rank === selectedRank)

  const canBurn = () => {
    if (selected.size === 0) return false
    if (mode === "upward") return allSameRank && selectedRank && selected.size >= (UPWARD_REQ[selectedRank] || 999)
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
          { key: "upward" as const, label: "Upward", desc: "5 lower → 1 higher" },
          { key: "downward" as const, label: "Downward", desc: "1 higher → 2 lower" },
          { key: "retirement" as const, label: "Retire", desc: "1:1 same rank" },
        ]).map(({ key, label, desc }) => (
          <button key={key} onClick={() => { setMode(key); setSelected(new Set()); setResult(null); setError(null) }}
            className={cn("flex-1 px-3 py-2.5 rounded-lg text-sm font-semibold transition-all", mode === key ? "bg-primary text-white" : "text-muted hover:text-white")}>
            <span className="block">{label}</span>
            <span className={cn("text-[10px] font-normal", mode === key ? "text-white/70" : "text-muted")}>{desc}</span>
          </button>
        ))}
      </div>

      {/* Odds display */}
      <div className="bg-card border border-card-border rounded-2xl p-5 mb-6">
        {mode === "upward" && (
          <div className="space-y-2">
            {Object.entries(UPWARD_ODDS).map(([rank, odds]) => (
              <div key={rank} className="bg-background rounded-xl p-3">
                <p className="text-white text-sm font-bold mb-1">{UPWARD_REQ[rank]}x {RANK_LABELS[rank as PlayerRank]} → 1 card:</p>
                <div className="flex gap-2">{odds.map((o) => <span key={o.rank} className="text-xs bg-white/5 px-2 py-1 rounded text-muted">{o.pct}% {o.rank}</span>)}</div>
              </div>
            ))}
          </div>
        )}
        {mode === "downward" && (
          <div className="grid grid-cols-3 gap-2 text-sm">
            <div className="bg-background rounded-xl p-3 text-center"><p className="text-yellow-400 font-bold">World Class</p><p className="text-muted text-xs">→ 2x Elite</p></div>
            <div className="bg-background rounded-xl p-3 text-center"><p className="text-purple-400 font-bold">Elite</p><p className="text-muted text-xs">→ 2x First Team</p></div>
            <div className="bg-background rounded-xl p-3 text-center"><p className="text-blue-400 font-bold">First Team</p><p className="text-muted text-xs">→ 2x Squad Player</p></div>
          </div>
        )}
        {mode === "retirement" && <p className="text-muted text-sm">Burn 1 card → receive 1 random card of the same rank.</p>}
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
      <h3 className="text-lg font-bold text-white mb-3">Select Cards ({selected.size})</h3>
      {cards.length === 0 ? <p className="text-muted text-sm">No cards. Claim your pack first.</p> : (
        <div className="flex flex-wrap gap-3 mb-20">
          {cards.map((card) => (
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
            {burning ? "Forging..." : canBurn() ? `Burn ${selected.size} Card${selected.size > 1 ? "s" : ""}` : mode === "upward" && selectedRank ? `Need ${UPWARD_REQ[selectedRank]} ${RANK_LABELS[selectedRank as PlayerRank]}` : "Select cards"}
          </Button>
        </div>
      )}
    </div>
  )
}
