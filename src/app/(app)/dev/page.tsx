"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { generateMockTournament, calculateUserTournamentPoints, MockMatch } from "@/lib/mock-tournament"
import { cn } from "@/lib/utils"

export default function DevPage() {
  const { isAuthenticated, login, displayName } = useAuth()
  const { cards, squad, hasClaimed } = useAppStore()
  const [tournament, setTournament] = useState<MockMatch[] | null>(null)
  const [userScore, setUserScore] = useState<{ groupPoints: number; knockoutPoints: number; totalPoints: number; weightedScore: number } | null>(null)
  const [simulating, setSimulating] = useState(false)
  const [scoringResult, setScoringResult] = useState<string | null>(null)
  const [runningScoring, setRunningScoring] = useState(false)

  const handleRunScoring = async (mock: boolean) => {
    setRunningScoring(true)
    setScoringResult(null)
    try {
      const res = await fetch(`/api/scoring?mock=${mock}`, {
        method: "POST",
        headers: { "Authorization": "Bearer tf26-scoring-k8x9m2v4q7w1" },
      })
      const data = await res.json()
      setScoringResult(JSON.stringify(data, null, 2))
    } catch (err) {
      setScoringResult(`Error: ${err}`)
    } finally {
      setRunningScoring(false)
    }
  }

  // Only show in development
  if (process.env.NODE_ENV === "production") {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-20 text-center">
        <p className="text-muted">Dev tools are only available in development mode.</p>
      </div>
    )
  }

  const handleSimulate = () => {
    setSimulating(true)

    // Generate tournament
    const matches = generateMockTournament()
    setTournament(matches)

    // Calculate user score if they have a squad
    const starterSlots = ["gk", "def1", "def2", "def3", "mid1", "mid2", "mid3", "fwd1"] as const
    const starterCardIds = starterSlots.map((s) => squad[s]).filter(Boolean) as string[]
    const starterPlayerIds = starterCardIds
      .map((cardId) => cards.find((c) => c.id === cardId)?.playerId)
      .filter(Boolean) as string[]

    const captainCard = squad.captainCardId ? cards.find((c) => c.id === squad.captainCardId) : null
    const captainPlayerId = captainCard?.playerId || null

    if (starterPlayerIds.length > 0) {
      const score = calculateUserTournamentPoints(starterPlayerIds, captainPlayerId, matches)
      setUserScore(score)
    }

    setSimulating(false)
  }

  return (
    <div className="max-w-4xl mx-auto p-4 pt-8">
      <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 mb-8">
        <h2 className="text-xl font-black text-amber-400 mb-1">Dev Tools</h2>
        <p className="text-amber-400/70 text-sm">Testing tools for development. Not visible in production.</p>
      </div>

      {/* Status */}
      <div className="bg-card border border-card-border rounded-2xl p-6 mb-6">
        <h3 className="text-lg font-bold text-foreground mb-4">App State</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          <StatusItem label="Authenticated" value={isAuthenticated ? "Yes" : "No"} ok={isAuthenticated} />
          <StatusItem label="Display Name" value={displayName || "None"} ok={!!displayName} />
          <StatusItem label="Pack Claimed" value={hasClaimed ? "Yes" : "No"} ok={hasClaimed} />
          <StatusItem label="Cards" value={String(cards.length)} ok={cards.length > 0} />
          <StatusItem label="Squad GK" value={squad.gk ? "Set" : "Empty"} ok={!!squad.gk} />
          <StatusItem label="Squad DEF" value={`${[squad.def1, squad.def2, squad.def3].filter(Boolean).length}/3`} ok={!!squad.def1} />
          <StatusItem label="Squad MID" value={`${[squad.mid1, squad.mid2, squad.mid3].filter(Boolean).length}/3`} ok={!!squad.mid1} />
          <StatusItem label="Captain" value={squad.captainCardId ? "Set" : "None"} ok={!!squad.captainCardId} />
        </div>
      </div>

      {/* Quick Actions */}
      <div className="bg-card border border-card-border rounded-2xl p-6 mb-6">
        <h3 className="text-lg font-bold text-foreground mb-4">Quick Actions</h3>
        <div className="flex flex-wrap gap-3">
          {!isAuthenticated && (
            <Button onClick={login} size="sm">Sign In</Button>
          )}
          {!hasClaimed && isAuthenticated && (
            <Button onClick={() => window.location.href = "/pack"} size="sm">Go to Pack</Button>
          )}
          <Button onClick={() => window.location.href = "/team"} size="sm" variant="secondary">Go to Team</Button>
          <Button onClick={() => window.location.href = "/marketplace"} size="sm" variant="secondary">Go to Marketplace</Button>
          <Button onClick={() => window.location.href = "/profile"} size="sm" variant="secondary">Go to Profile</Button>
          <Button
            onClick={() => {
              localStorage.removeItem("teamfooty-storage")
              window.location.reload()
            }}
            size="sm"
            variant="outline"
          >
            Reset All State
          </Button>
        </div>
      </div>

      {/* Scoring Pipeline */}
      <div className="bg-card border border-card-border rounded-2xl p-6 mb-6">
        <h3 className="text-lg font-bold text-foreground mb-2">Scoring Pipeline</h3>
        <p className="text-muted text-sm mb-4">
          Run the scoring pipeline to calculate fantasy points. Mock mode uses simulated tournament data.
        </p>
        <div className="flex gap-3 mb-4">
          <Button onClick={() => handleRunScoring(true)} disabled={runningScoring} size="sm">
            {runningScoring ? "Running..." : "Run Mock Scoring"}
          </Button>
          <Button onClick={() => handleRunScoring(false)} disabled={runningScoring} size="sm" variant="secondary">
            Run Live Scoring
          </Button>
        </div>
        {scoringResult && (
          <pre className="bg-background rounded-xl p-4 text-xs text-primary overflow-x-auto">
            {scoringResult}
          </pre>
        )}
      </div>

      {/* Mock Tournament */}
      <div className="bg-card border border-card-border rounded-2xl p-6 mb-6">
        <h3 className="text-lg font-bold text-foreground mb-2">Mock Tournament Simulation</h3>
        <p className="text-muted text-sm mb-4">
          Simulates a mini 8-team World Cup (FR, BR, AR, GB, DE, ES, PT, NL).
          Generates random match results and calculates fantasy points for your squad.
        </p>

        <Button onClick={handleSimulate} disabled={simulating} size="sm">
          {simulating ? "Simulating..." : tournament ? "Re-Simulate" : "Run Tournament"}
        </Button>

        {/* User's score */}
        {userScore && (
          <div className="mt-6 bg-gradient-to-r from-primary/10 to-primary/5 border border-primary/30 rounded-xl p-4">
            <h4 className="text-primary font-bold mb-3">Your Squad Performance</h4>
            <div className="grid grid-cols-4 gap-3">
              <div className="text-center">
                <p className="text-foreground font-black text-xl">{userScore.groupPoints}</p>
                <p className="text-muted text-xs">Group (x0.35)</p>
              </div>
              <div className="text-center">
                <p className="text-foreground font-black text-xl">{userScore.knockoutPoints}</p>
                <p className="text-muted text-xs">Knockout (x0.65)</p>
              </div>
              <div className="text-center">
                <p className="text-foreground font-black text-xl">{userScore.totalPoints}</p>
                <p className="text-muted text-xs">Total</p>
              </div>
              <div className="text-center">
                <p className="text-primary font-black text-xl">{userScore.weightedScore}</p>
                <p className="text-muted text-xs">Weighted</p>
              </div>
            </div>
          </div>
        )}

        {/* Match results */}
        {tournament && (
          <div className="mt-6 space-y-2">
            <h4 className="text-foreground font-bold text-sm">Match Results ({tournament.length} matches)</h4>
            {tournament.map((match) => (
              <div key={match.id} className="flex items-center justify-between bg-background rounded-lg px-3 py-2 text-sm">
                <span className="text-muted text-xs w-24">{match.round}</span>
                <span className="text-foreground font-medium w-10 text-right">{match.homeTeam}</span>
                <span className="text-foreground font-black px-3">
                  {match.homeGoals} - {match.awayGoals}
                </span>
                <span className="text-foreground font-medium w-10">{match.awayTeam}</span>
                <span className="text-muted text-xs w-20 text-right">
                  {match.playerStats.length} players
                </span>
              </div>
            ))}
          </div>
        )}

        {!hasClaimed && tournament && (
          <p className="text-amber-400 text-sm mt-4">
            Claim a pack and build a squad to see your simulated score.
          </p>
        )}
      </div>

      {/* Testing checklist */}
      <div className="bg-card border border-card-border rounded-2xl p-6">
        <h3 className="text-lg font-bold text-foreground mb-4">E2E Test Checklist</h3>
        <div className="space-y-2 text-sm">
          <CheckItem label="Sign in (Privy modal opens)" done={isAuthenticated} />
          <CheckItem label="Claim free pack (11 cards)" done={hasClaimed} />
          <CheckItem label="View cards in collection" done={cards.length > 0} />
          <CheckItem label="Build squad (assign 8 starters)" done={!!squad.gk && !!squad.fwd1} />
          <CheckItem label="Select captain" done={!!squad.captainCardId} />
          <CheckItem label="View marketplace" done={false} hint="Navigate to /marketplace" />
          <CheckItem label="View leaderboard" done={false} hint="Navigate to /leaderboard" />
          <CheckItem label="View profile" done={false} hint="Navigate to /profile" />
          <CheckItem label="Run mock tournament" done={!!tournament} />
          <CheckItem label="Score calculated for squad" done={!!userScore} />
          <CheckItem label="Share card works" done={false} hint="Try share button on profile" />
        </div>
      </div>
    </div>
  )
}

function StatusItem({ label, value, ok }: { label: string; value: string; ok: boolean }) {
  return (
    <div className="bg-background rounded-lg p-3">
      <p className="text-muted text-xs">{label}</p>
      <p className={cn("font-bold text-sm", ok ? "text-primary" : "text-muted")}>{value}</p>
    </div>
  )
}

function CheckItem({ label, done, hint }: { label: string; done: boolean; hint?: string }) {
  return (
    <div className="flex items-center gap-3 bg-background rounded-lg px-3 py-2">
      <span className={cn("text-lg", done ? "text-primary" : "text-muted")}>
        {done ? "\u2713" : "\u25CB"}
      </span>
      <div>
        <span className={cn("text-sm", done ? "text-foreground" : "text-muted")}>{label}</span>
        {hint && !done && <span className="text-muted text-xs ml-2">({hint})</span>}
      </div>
    </div>
  )
}
