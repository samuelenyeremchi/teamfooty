"use client"

// /dev/preview — UI sandbox for the rewards + leaderboard surfaces.
//
// Why this exists
// ---------------
// We want to iterate on the visual design of the post-WC experience
// (claim packs, sealed wallet, leaderboard distro) without standing
// up the full simulation backend. Everything here renders against the
// deterministic mock data layer in src/lib/preview-data.ts so a reload
// always lands on the same managers + scores. The renderers are the
// real components — when the simulation orchestrator ships later it
// can drop into the same shapes and these pages become live.
//
// Toggles
//   Scenario       pre / group-md1 / group-md3 / knockout / complete
//   Screen         wallet / leaderboard / claim hero (single card)
//   Badge place    on-pack / adjacent — visual A/B for the gold pack

import { useMemo, useState } from "react"
import {
  generateMockManagers,
  rewardsForRank,
  PREVIEW_TOURNAMENT,
  SCENARIOS,
  type PreviewScenario,
} from "@/lib/preview-data"
import { ClaimPack, type BadgePlacement } from "@/components/rewards/claim-pack"
import { WalletRewards } from "@/components/rewards/wallet-rewards"
import { LeaderboardDistroLegend } from "@/components/leaderboard/leaderboard-distro-legend"
import { cn } from "@/lib/utils"

type ScreenId = "wallet" | "leaderboard" | "claim-hero"

const SCREENS: { id: ScreenId; label: string; description: string }[] = [
  { id: "wallet",       label: "Wallet · sealed packs",  description: "Where claimed reward packs live until S26/27 unlocks them." },
  { id: "leaderboard",  label: "Leaderboard + distro",   description: "Top of the leaderboard with the prize map underneath." },
  { id: "claim-hero",   label: "Claim hero (single)",    description: "One reward in hero mode — the post-WC celebration moment." },
]

const TOURNAMENT_SHORT = "WC '26"

export default function PreviewPage() {
  const [scenario, setScenario] = useState<PreviewScenario>("complete")
  const [screen, setScreen] = useState<ScreenId>("wallet")
  const [badgePlacement, setBadgePlacement] = useState<BadgePlacement>("on-pack")

  const managers = useMemo(() => generateMockManagers(scenario, 80), [scenario])
  const me = managers.find((m) => m.isCurrentUser) ?? managers[0]
  const rewards = useMemo(
    () => rewardsForRank(me.rank, managers.length, PREVIEW_TOURNAMENT.id),
    [me.rank, managers.length],
  )
  const isComplete = scenario === "complete"

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      <Header />

      {/* Scenario row */}
      <Toolbar label="Scenario">
        {SCENARIOS.map((s) => (
          <Chip
            key={s.id}
            active={scenario === s.id}
            onClick={() => setScenario(s.id)}
          >
            {s.label}
          </Chip>
        ))}
      </Toolbar>

      {/* Screen row */}
      <Toolbar label="Screen">
        {SCREENS.map((s) => (
          <Chip
            key={s.id}
            active={screen === s.id}
            onClick={() => setScreen(s.id)}
          >
            {s.label}
          </Chip>
        ))}
      </Toolbar>

      {/* Badge placement (only relevant when a pack renders) */}
      {(screen === "wallet" || screen === "claim-hero") && (
        <Toolbar label="Badge placement">
          <Chip
            active={badgePlacement === "on-pack"}
            onClick={() => setBadgePlacement("on-pack")}
          >
            On-pack (wax seal)
          </Chip>
          <Chip
            active={badgePlacement === "adjacent"}
            onClick={() => setBadgePlacement("adjacent")}
          >
            Adjacent chip
          </Chip>
        </Toolbar>
      )}

      {/* Status strip — surfaces what data the screen is rendering against. */}
      <StatusStrip
        scenarioLabel={SCENARIOS.find((s) => s.id === scenario)!.label}
        scenarioDesc={SCENARIOS.find((s) => s.id === scenario)!.description}
        myRank={me.rank}
        myScore={me.weightedScore}
        totalManagers={managers.length}
        rewardCount={rewards.length}
      />

      {/* Render the selected screen */}
      <main className="pt-2">
        {screen === "wallet" && (
          <WalletScreen
            rewards={isComplete ? rewards : []}
            badgePlacement={badgePlacement}
          />
        )}

        {screen === "leaderboard" && (
          <LeaderboardScreen
            managers={managers}
            myRank={me.rank}
          />
        )}

        {screen === "claim-hero" && (
          <ClaimHeroScreen
            rewards={isComplete ? rewards : []}
            badgePlacement={badgePlacement}
          />
        )}
      </main>
    </div>
  )
}

// ---- screens --------------------------------------------------------

function WalletScreen({
  rewards, badgePlacement,
}: {
  rewards: ReturnType<typeof rewardsForRank>
  badgePlacement: BadgePlacement
}) {
  return (
    <WalletRewards
      rewards={rewards}
      tournamentShortName={TOURNAMENT_SHORT}
      badgePlacement={badgePlacement}
      unlocksAt="2026-08-15T00:00:00Z"
    />
  )
}

function LeaderboardScreen({
  managers, myRank,
}: {
  managers: ReturnType<typeof generateMockManagers>
  myRank: number
}) {
  return (
    <div className="space-y-5">
      <MockLeaderboardTable managers={managers.slice(0, 12)} myRank={myRank} />
      <LeaderboardDistroLegend
        currentUserRank={myRank}
        totalManagers={managers.length}
        tournamentShortName={TOURNAMENT_SHORT}
      />
    </div>
  )
}

function ClaimHeroScreen({
  rewards, badgePlacement,
}: {
  rewards: ReturnType<typeof rewardsForRank>
  badgePlacement: BadgePlacement
}) {
  if (rewards.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border-subtle p-12 text-center">
        <p className="font-display uppercase tracking-tight text-xl text-text-secondary">
          No reward at this rank in this scenario
        </p>
        <p className="mt-2 text-[12px] text-text-quaternary">
          Switch the scenario chip to <strong>Complete</strong> to see the post-WC claim moment.
        </p>
      </div>
    )
  }
  return (
    <div className="max-w-md mx-auto">
      <ClaimPack
        reward={rewards[0]}
        tournamentShortName={TOURNAMENT_SHORT}
        mode="hero"
        badgePlacement={badgePlacement}
      />
    </div>
  )
}

// ---- mock leaderboard table ----------------------------------------
//
// Lightweight table — not the production leaderboard. Just enough
// styling to evaluate how the distro legend reads underneath it.

function MockLeaderboardTable({
  managers, myRank,
}: {
  managers: ReturnType<typeof generateMockManagers>
  myRank: number
}) {
  return (
    <section className="rounded-lg border border-border-subtle bg-surface-elevated overflow-hidden">
      <header className="px-4 py-3 border-b border-border-subtle">
        <h3 className="font-display uppercase tracking-tight text-xl leading-none">
          {TOURNAMENT_SHORT} Leaderboard
        </h3>
        <p className="mono uppercase text-[9px] tracking-[0.18em] text-text-quaternary mt-1">
          Top of the table
        </p>
      </header>
      <ul role="list" className="divide-y divide-border-subtle">
        {managers.map((m) => (
          <li
            key={m.id}
            className={cn(
              "flex items-center gap-3 px-4 py-2.5",
              m.rank === myRank && "bg-primary/5",
            )}
          >
            <span className="mono uppercase text-[10px] tracking-[0.16em] font-semibold w-8 text-text-quaternary">
              #{m.rank}
            </span>
            <Avatar hue={m.avatarHue} />
            <span className={cn("flex-1 text-[13px] truncate", m.rank === myRank && "font-semibold text-primary")}>
              {m.displayName}{m.rank === myRank ? " · You" : ""}
            </span>
            <span className="mono text-[11px] tabular-nums text-text-secondary">
              {m.weightedScore.toFixed(1)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Avatar({ hue }: { hue: number }) {
  return (
    <span
      aria-hidden
      className="block w-6 h-6 rounded-full shrink-0"
      style={{
        background: `linear-gradient(135deg, hsl(${hue}, 70%, 55%), hsl(${(hue + 40) % 360}, 70%, 35%))`,
      }}
    />
  )
}

// ---- chrome --------------------------------------------------------

function Header() {
  return (
    <div className="border-b border-border-subtle pb-4">
      <h1 className="font-display uppercase tracking-tight text-3xl leading-none">
        UI Preview
      </h1>
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary mt-2">
        Sandbox · rewards + leaderboard surfaces · mocked data
      </p>
    </div>
  )
}

function Toolbar({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="mono uppercase text-[9px] tracking-[0.18em] text-text-quaternary mr-1 shrink-0">
        {label}
      </span>
      {children}
    </div>
  )
}

function Chip({
  active, onClick, children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "mono uppercase text-[10px] tracking-[0.14em] font-semibold px-3 py-1.5 rounded border transition-colors",
        active
          ? "bg-primary text-brand-foreground border-primary"
          : "bg-transparent text-text-secondary border-border-subtle hover:border-primary/50 hover:text-text-primary",
      )}
    >
      {children}
    </button>
  )
}

function StatusStrip({
  scenarioLabel, scenarioDesc, myRank, myScore, totalManagers, rewardCount,
}: {
  scenarioLabel: string
  scenarioDesc: string
  myRank: number
  myScore: number
  totalManagers: number
  rewardCount: number
}) {
  return (
    <div className="rounded-md border border-border-subtle bg-surface-base/60 px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="mono uppercase text-[9px] tracking-[0.18em] text-text-quaternary">Now showing</span>
        <span className="mono uppercase text-[10px] tracking-[0.14em] font-semibold text-text-primary">{scenarioLabel}</span>
        <span aria-hidden className="text-text-quaternary">·</span>
        <span className="mono text-[11px] text-text-secondary">You: <span className="text-text-primary">#{myRank}/{totalManagers}</span> @ {myScore.toFixed(1)} pts</span>
        <span aria-hidden className="text-text-quaternary">·</span>
        <span className="mono text-[11px] text-text-secondary">{rewardCount} reward{rewardCount === 1 ? "" : "s"}</span>
      </div>
      <p className="mt-1 text-[11px] text-text-quaternary leading-snug">{scenarioDesc}</p>
    </div>
  )
}
