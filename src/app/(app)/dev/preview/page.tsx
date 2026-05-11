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
//   Screen         wallet / leaderboard / claim hero / player detail

import { useEffect, useMemo, useState } from "react"
import {
  generateMockManagers,
  generateMockMatchLog,
  generateMockCompScoreSeries,
  generateMockAnalyzeLog,
  generateMockOwnedCards,
  generateMockRoundBreakdown,
  generateMockLeaderboardEntries,
  generateMockCompRounds,
  generateMockPoolSnapshot,
  generateMockPrizePoolData,
  generateMockMarketplaceListings,
  rewardsForRank,
  PREVIEW_TOURNAMENT,
  SCENARIOS,
  type PreviewScenario,
} from "@/lib/preview-data"
import type { UiReward } from "@/types/rewards"
import type { Player } from "@/types"
import { ClaimPack } from "@/components/rewards/claim-pack"
import { WalletRewards } from "@/components/rewards/wallet-rewards"
import { LeaderboardDistroLegend } from "@/components/leaderboard/leaderboard-distro-legend"
import { Leaderboard } from "@/components/leaderboard/leaderboard"
import { LockCountdown } from "@/components/team/lock-countdown"
import { LockBanner, type LockBannerRound } from "@/components/ui/lock-banner"
import { PackOpening } from "@/components/pack/pack-opening"
import { generatePack } from "@/lib/pack-generator"
import { CompositeCardModal } from "@/components/ui/composite-card-modal"
import { SettlementDetailModal, type SettlementDetail } from "@/components/profile/settlement-detail-modal"
import { AgeGate } from "@/components/onboarding/age-gate"
import { WelcomeBack, type WelcomeBackPreview } from "@/components/onboarding/welcome-back"
import { GeoBanner, type GeoBannerPreview } from "@/components/onboarding/geo-banner"
import { CoachMarks } from "@/components/onboarding/coach-marks"
import { Marketplace } from "@/components/marketplace/marketplace"
import { OfferDetailModal } from "@/components/marketplace/offer-detail-modal"
import { BarterNegotiate } from "@/components/marketplace/barter-negotiate"
import { NewsTab } from "@/components/fixtures/news-tab"
import { PlayerCardComponent } from "@/components/ui/player-card"
import NotFound from "@/app/not-found"
import RouteError from "@/app/error"
import type { OpenOffer } from "@/lib/marketplace"
import { useAppStore } from "@/lib/store"
import { PlayerDetail } from "@/components/players/player-detail"
import { LogsSection } from "@/components/team/logs-section"
import { AnalyzeSection } from "@/components/team/analyze-section"
import { ACTIVE_COMPETITIONS, getCompMeta, type CompMeta } from "@/lib/competitions-meta"
import { getPlayerById, ALL_PLAYERS } from "@/data/players"
import { cn } from "@/lib/utils"

// Each active competition runs its own leaderboard, so a top-finishing
// manager earns one sealed pack per comp. The wallet screen mocks all
// six so every comp-abbrev variant of the on-pack wax-seal badge
// renders side by side.
const ACTIVE_COMP_IDS = ACTIVE_COMPETITIONS.map((c) => c.id)

// Player detail picker — one well-known star per outfield position
// + a top GK, all from the World-Class tier so the attribute hexagon
// reads strongly. The id->Player resolution is deferred to render time
// so we surface a clear empty state if the seed roster doesn't have
// the id (rather than crashing the page).
const PREVIEW_PLAYER_IDS: { id: string; positionLabel: string }[] = [
  { id: "e-fwd-1",  positionLabel: "FWD · Mbappé" },
  { id: "e-mid-2",  positionLabel: "MID · De Bruyne" },
  { id: "e-def-1",  positionLabel: "DEF · Van Dijk" },
  { id: "e-gk-1",   positionLabel: "GK · Courtois" },
]

type ScreenId = "wallet" | "leaderboard" | "claim-hero" | "player-detail" | "team-logs" | "team-analyze" | "lock-countdown" | "lock-banner" | "pack-opening" | "card-modal" | "settlement-modal" | "onboarding-gates" | "marketplace" | "offer-modal" | "barter-negotiate" | "news-feed" | "card-overlay" | "not-found-page" | "error-page"

const SCREENS: { id: ScreenId; label: string; description: string }[] = [
  { id: "wallet",            label: "Wallet · sealed packs",   description: "Where claimed reward packs live until S26/27 unlocks them." },
  { id: "leaderboard",       label: "Leaderboard + distro",    description: "Top of the leaderboard with the prize map underneath." },
  { id: "claim-hero",        label: "Claim hero (single)",     description: "One reward in hero mode — the post-WC celebration moment." },
  { id: "player-detail",     label: "Player detail",           description: "The 'see more' page from the composite-card-modal — bio, hexagon, tournament stats, performance log." },
  { id: "team-logs",         label: "Team · logs",             description: "Team page Logs section — points per round bar chart for the selected comp." },
  { id: "team-analyze",      label: "Team · analyze",          description: "Team page Analyze section — pick a player to drill into their match log + comp-aware summary line." },
  { id: "lock-countdown",    label: "Lock countdown",          description: "The 'Locks in Xh Ym' chip that surfaces on /team chrome — every urgency state side-by-side, full + compact variants." },
  { id: "lock-banner",       label: "Lock banner",             description: "Persistent strip under the navbar — every lifecycle state stacked: pre-tournament gate, urgency tones, mid-round hidden, between-rounds." },
  { id: "pack-opening",      label: "Pack opening",            description: "New-user starter pack flow — sealed → reveal → complete → comps handoff. Click to launch the fullscreen experience against a mock pack." },
  { id: "card-modal",        label: "Composite card modal",    description: "4-slide read-only card detail — face → bio → positions → key stats. Pick a player to inspect; modal opens on the chosen slide." },
  { id: "settlement-modal",  label: "Settlement modal",        description: "Post-WC payout breakdown — winner / mid-tier paid / outside paying ranks, group vs final phase. Each archetype side-by-side." },
  { id: "onboarding-gates",  label: "Onboarding gates",        description: "AgeGate · GeoBanner · WelcomeBack · CoachMarks. Each launcher mocks the store state needed to surface that gate; close to return." },
  { id: "marketplace",       label: "Marketplace shell",       description: "The full /marketplace page mounted inline. Browse / My Cards / Open Offers / Barter / Activity tabs. Empty states + chrome render against the live API; full interactivity needs a backend session." },
  { id: "offer-modal",       label: "Offer detail modal",      description: "Marketplace sub-surface — paged ladder of open offers for one player + inline create/edit. Renders against mock offers; accept/cancel actions are stubbed." },
  { id: "barter-negotiate",  label: "Barter negotiate",        description: "Marketplace sub-surface — barter thread + counter-offer composer. Mounts against a mock offer; thread + other-party collection fetch fail without backend (chrome only)." },
  { id: "news-feed",         label: "News feed",               description: "/fixtures News tab — injuries, suspensions, hat-tricks, MOTM. Renders against a curated mock list so the design is reviewable before /api/news has data." },
  { id: "card-overlay",      label: "Card overlay states",     description: "Player-card status overlays — clean / injured (out N days) / doubtful / suspended (N matches). Same chrome the team page + collection will render once player_status sync lands." },
  { id: "not-found-page",    label: "404 page",                description: "Branded 404 fired by notFound() calls + bad URLs. Mounts the real /not-found.tsx in an iframe so the chrome reads exactly as it'll surface in production." },
  { id: "error-page",        label: "Error page",              description: "Branded route-level error boundary. Mounts /error.tsx with a synthetic Error so the recovery chrome (Try again, Back to home, digest reference) is reviewable without crashing the app." },
]

const TOURNAMENT_SHORT = "WC '26"

export default function PreviewPage() {
  const [scenario, setScenario] = useState<PreviewScenario>("complete")
  const [screen, setScreen] = useState<ScreenId>("wallet")
  const [previewPlayerId, setPreviewPlayerId] = useState<string>(PREVIEW_PLAYER_IDS[0].id)
  // Team logs + analyze both scope per competition; one toggle drives
  // both so flipping the comp updates the surface immediately.
  const [previewCompId, setPreviewCompId] = useState<string>(ACTIVE_COMP_IDS[0])

  const managers = useMemo(() => generateMockManagers(scenario, 80), [scenario])
  const me = managers.find((m) => m.isCurrentUser) ?? managers[0]
  // Wallet → multi-comp; claim hero → single comp. Same generator,
  // different scope so the wallet shows the full badge variety while
  // the hero stays focused on one celebration moment.
  const walletRewards = useMemo(
    () => rewardsForRank(me.rank, managers.length, PREVIEW_TOURNAMENT.id, ACTIVE_COMP_IDS),
    [me.rank, managers.length],
  )
  const heroReward = useMemo(
    () => rewardsForRank(me.rank, managers.length, PREVIEW_TOURNAMENT.id),
    [me.rank, managers.length],
  )
  const isComplete = scenario === "complete"

  // /dev/preview renders against mock data — gate behind NODE_ENV so it
  // never reaches a production user. Mirrors the gate on /dev/page.tsx;
  // placed AFTER all hooks (rules-of-hooks compliant — hooks fire on
  // every render, the early return just suppresses the heavy mock UI).
  if (process.env.NODE_ENV === "production") {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-20 text-center">
        <p className="text-muted">Preview tools are only available in development mode.</p>
      </div>
    )
  }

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

      {/* Player picker — only relevant for the player-detail screen.
          Sits above the status strip so changing the player feels
          adjacent to the screen toggle, not buried below the status. */}
      {screen === "player-detail" && (
        <Toolbar label="Player">
          {PREVIEW_PLAYER_IDS.map((p) => (
            <Chip
              key={p.id}
              active={previewPlayerId === p.id}
              onClick={() => setPreviewPlayerId(p.id)}
            >
              {p.positionLabel}
            </Chip>
          ))}
        </Toolbar>
      )}

      {/* Comp picker — drives the comp-scoped team logs + analyze
          screens. Wired to ACTIVE_COMPETITIONS so as comps activate
          they show up here automatically. */}
      {(screen === "team-logs" || screen === "team-analyze") && (
        <Toolbar label="Competition">
          {ACTIVE_COMPETITIONS.map((c) => (
            <Chip
              key={c.id}
              active={previewCompId === c.id}
              onClick={() => setPreviewCompId(c.id)}
            >
              {c.shortName}
            </Chip>
          ))}
        </Toolbar>
      )}

      {/* Status strip — surfaces what data the screen is rendering against. */}
      <StatusStrip
        scenarioLabel={SCENARIOS.find((s) => s.id === scenario)!.label}
        scenarioDesc={SCENARIOS.find((s) => s.id === scenario)!.description}
        myRank={me.rank}
        myScore={me.weightedScore}
        totalManagers={managers.length}
        rewardCount={walletRewards.length}
      />

      {/* Render the selected screen */}
      <main className="pt-2">
        {screen === "wallet" && (
          <WalletScreen rewards={isComplete ? walletRewards : []} />
        )}

        {screen === "leaderboard" && (
          <LeaderboardScreen
            scenario={scenario}
            totalManagers={managers.length}
            myRank={me.rank}
          />
        )}

        {screen === "claim-hero" && (
          <ClaimHeroScreen rewards={isComplete ? heroReward : []} />
        )}

        {screen === "player-detail" && (
          <PlayerDetailScreen
            playerId={previewPlayerId}
            scenario={scenario}
          />
        )}

        {screen === "team-logs" && (
          <TeamLogsScreen
            compId={previewCompId}
            scenario={scenario}
          />
        )}

        {screen === "team-analyze" && (
          <TeamAnalyzeScreen
            compId={previewCompId}
            scenario={scenario}
          />
        )}

        {screen === "lock-countdown" && (
          <LockCountdownScreen />
        )}

        {screen === "lock-banner" && (
          <LockBannerScreen />
        )}

        {screen === "pack-opening" && (
          <PackOpeningScreen />
        )}

        {screen === "card-modal" && (
          <CardModalScreen />
        )}

        {screen === "settlement-modal" && (
          <SettlementModalScreen />
        )}

        {screen === "onboarding-gates" && (
          <OnboardingGatesScreen />
        )}

        {screen === "marketplace" && (
          <MarketplaceScreen scenario={scenario} />
        )}

        {screen === "offer-modal" && (
          <OfferModalScreen />
        )}

        {screen === "barter-negotiate" && (
          <BarterNegotiateScreen />
        )}

        {screen === "news-feed" && (
          <NewsFeedScreen />
        )}

        {screen === "card-overlay" && (
          <CardOverlayScreen />
        )}

        {screen === "not-found-page" && (
          <NotFoundPageScreen />
        )}

        {screen === "error-page" && (
          <ErrorPageScreen />
        )}
      </main>
    </div>
  )
}

// ---- screens --------------------------------------------------------

function WalletScreen({ rewards }: { rewards: UiReward[] }) {
  return (
    <WalletRewards
      rewards={rewards}
      tournamentShortName={TOURNAMENT_SHORT}
      unlocksAt="2026-08-15T00:00:00Z"
    />
  )
}

function LeaderboardScreen({
  scenario, totalManagers, myRank,
}: {
  scenario: PreviewScenario
  totalManagers: number
  myRank: number
}) {
  // Single provider that resolves the entire data bundle per
  // selected comp. Lets the in-component dropdown actually switch
  // comps in preview — clicking the title re-runs the provider with
  // the new compId and the rankings, your-position, pool widget +
  // last-round tab gate all refresh coherently.
  const previewDataProvider = useMemo(
    () => (compId: string) => {
      const { entries, userEntry, totalActive } =
        generateMockLeaderboardEntries(scenario, totalManagers)
      return {
        entries,
        userEntry,
        totalActive,
        rounds: generateMockCompRounds(scenario, compId),
        pool: generateMockPoolSnapshot(scenario, totalActive),
        prizePoolData: generateMockPrizePoolData(scenario, totalActive),
      }
    },
    [scenario, totalManagers],
  )

  return (
    <div className="space-y-5">
      {/* Real Leaderboard — same component prod renders. The
          rounded card wrapper keeps the surface inside the preview
          shell rather than spanning the full viewport. */}
      <div className="rounded-lg border border-border-subtle bg-surface-base overflow-hidden">
        <Leaderboard
          previewDataProvider={previewDataProvider}
          userIdOverride="mgr_000"
          hasClaimedOverride={true}
        />
      </div>
      <LeaderboardDistroLegend
        currentUserRank={myRank}
        totalManagers={totalManagers}
      />
    </div>
  )
}

function ClaimHeroScreen({ rewards }: { rewards: UiReward[] }) {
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
      />
    </div>
  )
}

function PlayerDetailScreen({
  playerId, scenario,
}: {
  playerId: string
  scenario: PreviewScenario
}) {
  const player: Player | undefined = useMemo(() => getPlayerById(playerId), [playerId])

  // Mock log is keyed off (playerId, scenario) so flipping the
  // scenario back to "pre" empties the log and surfaces the empty
  // state, while "complete" gives a full 7-match log.
  const matchLog = useMemo(
    () => (player ? generateMockMatchLog(player, { scenario }) : []),
    [player, scenario],
  )

  if (!player) {
    return (
      <div className="rounded-lg border border-dashed border-border-subtle p-12 text-center">
        <p className="font-display uppercase tracking-tight text-xl text-text-secondary">
          Player not found in seed roster
        </p>
        <p className="mt-2 text-[12px] text-text-quaternary">
          Picker id <code>{playerId}</code> isn&apos;t in <code>data/players.ts</code>.
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-border-subtle bg-surface-base overflow-hidden">
      {/* PlayerDetail owns its own sticky header + max-width chrome —
          we just provide a card-like outer wrapper so it sits inside
          the preview shell rather than spanning the full viewport. */}
      <PlayerDetail player={player} initialMatchLog={matchLog} />
    </div>
  )
}

function TeamLogsScreen({
  compId, scenario,
}: {
  compId: string
  scenario: PreviewScenario
}) {
  const { series, totalPoints } = useMemo(
    () => generateMockCompScoreSeries(scenario, compId),
    [scenario, compId],
  )
  // RoundPeek breakdown — keyed off (compId, roundNumber) so a round
  // tap always opens the same player contribution list. Closure is
  // stable across renders so LogsSection's useMemo keys correctly.
  const breakdownProvider = useMemo(
    () =>
      (round: { roundNumber: number }) =>
        generateMockRoundBreakdown({ compId, roundNumber: round.roundNumber }),
    [compId],
  )
  return (
    <div className="rounded-lg border border-border-subtle bg-surface-base p-5">
      <LogsSection
        compId={compId}
        userId="mgr_000"
        initialSeries={series}
        initialTotalPoints={totalPoints}
        roundBreakdownProvider={breakdownProvider}
      />
    </div>
  )
}

// Curated mock collection for the analyze picker. Pulls the first
// few World-Class players from the roster so the picker has a
// recognisable spread; for Thibaut's (GK-locked) we narrow to GKs.
function buildAnalyzeCards(comp: CompMeta) {
  if (comp.positionLock === "GK") {
    const gks = ALL_PLAYERS.filter((p) => p.position === "GK").slice(0, 4)
    return generateMockOwnedCards(gks)
  }
  // Mix one of each outfield position so position diversity is visible.
  const fwd = ALL_PLAYERS.find((p) => p.position === "FWD")
  const mid = ALL_PLAYERS.find((p) => p.position === "MID")
  const def = ALL_PLAYERS.find((p) => p.position === "DEF")
  const gk  = ALL_PLAYERS.find((p) => p.position === "GK")
  return generateMockOwnedCards([fwd, mid, def, gk].filter((p): p is Player => Boolean(p)))
}

function NewsFeedScreen() {
  // Curated mock news items so the design surfaces all 6 type
  // tints (injury, suspension, hat-trick, motm, personal-best,
  // seasonal) before /api/news has any data. Pulls realistic
  // player names from the seed roster so headlines read
  // recognisably.
  // mountNow captured via lazy useState — Date.now() inside a
  // useMemo factory is impure under React 19's purity lint; lazy
  // init runs once outside render and stays linter-clean.
  const [now] = useState(() => Date.now())
  const items = useMemo(() => [
    {
      id: "mock-injury-1",
      type: "injury" as const,
      player: shapeNewsPlayer("e-fwd-1"),
      verb: "ruled out",
      context: "out 14d · Knee surgery",
      weight: 4,
      publishedAt: new Date(now -2 * 60 * 60_000).toISOString(),
    },
    {
      id: "mock-injury-2",
      type: "injury" as const,
      player: shapeNewsPlayer("e-mid-2"),
      verb: "is doubtful",
      context: "Late fitness test · Hamstring",
      weight: 7,
      publishedAt: new Date(now -5 * 60 * 60_000).toISOString(),
    },
    {
      id: "mock-suspension-1",
      type: "suspension" as const,
      player: shapeNewsPlayer("e-mid-9"),
      verb: "suspended",
      context: "out 1 match · Yellow card accumulation",
      weight: 5,
      publishedAt: new Date(now -8 * 60 * 60_000).toISOString(),
    },
    {
      id: "mock-suspension-2",
      type: "suspension" as const,
      player: shapeNewsPlayer("e-def-1"),
      verb: "suspended",
      context: "out 2 matches · Red card vs Brazil",
      weight: 5,
      publishedAt: new Date(now -24 * 60 * 60_000).toISOString(),
    },
    {
      id: "mock-hattrick-1",
      type: "hat-trick" as const,
      player: shapeNewsPlayer("e-fwd-3"),
      verb: "scored a hat-trick",
      context: "vs ARG · MD3",
      weight: 10,
      publishedAt: new Date(now -30 * 60 * 60_000).toISOString(),
    },
    {
      id: "mock-motm-1",
      type: "motm" as const,
      player: shapeNewsPlayer("e-mid-3"),
      verb: "won MOTM",
      context: "vs ESP · QF",
      weight: 20,
      publishedAt: new Date(now -40 * 60 * 60_000).toISOString(),
    },
    {
      id: "mock-pb-1",
      type: "personal-best" as const,
      player: shapeNewsPlayer("e-fwd-4"),
      verb: "hit a season-best",
      context: "+18.5 pts vs MEX",
      weight: 0,
      publishedAt: new Date(now -50 * 60 * 60_000).toISOString(),
    },
    {
      id: "mock-seasonal-1",
      type: "seasonal" as const,
      player: null,
      verb: "",
      context: "",
      seasonalHeadline: "Top 10% earn an Elite Bundle this Season Zero",
      seasonalHref: "/rules",
      weight: 30,
    },
  ], [now])

  return (
    <div className="space-y-5">
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
        News feed · /fixtures News tab
      </p>
      <div className="rounded-lg border border-border-subtle bg-surface-base p-4">
        <NewsTab initialItems={items} />
      </div>
    </div>
  )
}

function CardOverlayScreen() {
  // Pick four well-known players so the overlay reads on a
  // recognisable card. Each row pairs a card render with a
  // description of when that overlay would surface in production.
  const player = useMemo(() => getPlayerById("e-fwd-1"), [])

  if (!player) {
    return (
      <div className="rounded-lg border border-dashed border-border-subtle p-12 text-center">
        <p className="font-display uppercase tracking-tight text-xl text-text-secondary">
          Player not found in seed roster
        </p>
      </div>
    )
  }

  const variants: { label: string; description: string; state?: { kind: "injured" | "suspended"; detail?: string } }[] = [
    {
      label: "Available (no overlay)",
      description: "Default state — player is fit, no injury/suspension news. Card renders unchanged.",
    },
    {
      label: "Injured · 14 days out",
      description: "Confirmed out with a return estimate. Drives the INJURED stamp + dim treatment. News-feed item type 'injury'.",
      state: { kind: "injured", detail: "14D OUT" },
    },
    {
      label: "Doubtful",
      description: "Late fitness test / 50-50. Same INJURED chrome with softer sub-text (no day count).",
      state: { kind: "injured", detail: "DOUBTFUL" },
    },
    {
      label: "Suspended · 1 match",
      description: "Yellow card accumulation or red-card carryover. SUSPENDED stamp + state-danger tint.",
      state: { kind: "suspended", detail: "1 MATCH" },
    },
    {
      label: "Suspended · 2 matches",
      description: "Heavier suspension (e.g. red card with violence). Same chrome, different sub-line.",
      state: { kind: "suspended", detail: "2 MATCHES" },
    },
  ]

  return (
    <div className="space-y-5">
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
        PlayerCard overlay states · INJURED + SUSPENDED
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {variants.map((v) => (
          <div key={v.label} className="rounded-lg border border-border-subtle bg-surface-base p-4">
            <div className="flex justify-center mb-4">
              <PlayerCardComponent player={player} size="md" state={v.state} />
            </div>
            <p className="mono uppercase text-[10px] tracking-[0.14em] text-text-secondary font-semibold">
              {v.label}
            </p>
            <p className="text-[12px] text-muted leading-snug mt-1">
              {v.description}
            </p>
          </div>
        ))}
      </div>
      <div className="rounded-lg border border-dashed border-border-subtle p-4">
        <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
          Wiring (followup)
        </p>
        <p className="text-[12px] text-text-secondary mt-2 leading-relaxed">
          The overlay reads the <code>state</code> prop on PlayerCardComponent
          today. Once the api-football sync writes to <code>player_status</code>,
          a thin selector hook will resolve a player&apos;s active row and pass
          the right shape into every card render — team page, browse rows,
          collection grid, composite modal.
        </p>
      </div>
    </div>
  )
}

function NotFoundPageScreen() {
  return (
    <div className="space-y-3">
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
        /not-found.tsx · branded 404
      </p>
      <div className="rounded-lg border border-border-subtle bg-surface-base overflow-hidden">
        <NotFound />
      </div>
    </div>
  )
}

function ErrorPageScreen() {
  // Synthetic Error so the recovery surface (Try again, Back to home,
  // digest reference) is reviewable without crashing the app. The
  // component logs to console on mount; that's fine in /dev/preview.
  // Lazy useState init runs once outside render so Math.random
  // doesn't trip the React 19 purity rule.
  const [fakeError] = useState(() => {
    const err = new Error("Synthetic error for /dev/preview review.") as Error & { digest?: string }
    err.digest = "preview-digest-" + Math.random().toString(36).slice(2, 10)
    return err
  })
  return (
    <div className="space-y-3">
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
        /error.tsx · route-level error boundary
      </p>
      <div className="rounded-lg border border-border-subtle bg-surface-base overflow-hidden">
        <RouteError error={fakeError} unstable_retry={() => { /* no-op in preview */ }} />
      </div>
    </div>
  )
}

function shapeNewsPlayer(id: string) {
  const p = getPlayerById(id)
  if (!p) return null
  return {
    id: p.id,
    shortName: p.shortName,
    nationality: p.nationality,
    nationalityCode: p.nationalityCode,
    position: p.position,
    rank: p.rank,
  }
}

function BarterNegotiateScreen() {
  const [open, setOpen] = useState(false)
  // Mock barter offer — proposer wants Mbappé, offering 2 of their
  // own cards. Modal will fetch its thread + other-party collection
  // from /api/barter + /api/collection on mount; both fail without a
  // backend session, leaving the modal in its empty/error state.
  // Designers can review the modal chrome (header, wanted-card panel,
  // accept/decline buttons, counter-offer composer) but the message
  // history + counter-offer card picker won't populate.
  const offer = {
    id: "barter_preview_1",
    proposer_id: "buyer_a",
    proposerName: "Niklas Quartz",
    wanted_player_id: "e-fwd-1",  // Mbappé
    offered_card_ids: ["mock-card-1", "mock-card-2"],
    counter_status: null,
  }

  return (
    <div className="space-y-5">
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
        BarterNegotiate · marketplace sub-surface
      </p>

      <div className="rounded-lg border border-border-subtle bg-surface-base p-8 text-center">
        <p className="font-display uppercase tracking-tight text-xl text-text-primary">
          Barter offer · Niklas wants Mbappé
        </p>
        <p className="text-[13px] text-text-secondary mt-2 max-w-md mx-auto leading-relaxed">
          Mounts the negotiate sheet against a mock offer.
          Thread + other-party collection fetch will fail without a
          session — the chrome (wanted-card header, action buttons,
          counter-offer composer) renders, but the message history +
          counter-card picker stay empty. Visual review only.
        </p>
        <div className="mt-6">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="bg-primary text-background font-display tracking-tight uppercase text-sm px-6 py-3 rounded-md hover:opacity-90 transition-opacity"
          >
            Open barter negotiate
          </button>
        </div>
      </div>

      {open && (
        <BarterNegotiate
          offer={offer}
          onClose={() => setOpen(false)}
          onAction={() => { /* no-op: nothing to refresh in preview */ }}
        />
      )}
    </div>
  )
}

function OfferModalScreen() {
  const [open, setOpen] = useState(false)
  // Mock open-offer ladder for one popular player so the modal's
  // paged carousel + accept/cancel chrome both render. Production
  // sorts these desc by price; we mirror that shape here.
  const playerId = "e-fwd-1"  // Mbappé
  const mockOffers: OpenOffer[] = [
    { id: "o1", buyer_id: "buyer_a", buyerName: "Niklas Q.",   player_id: playerId, price_per_card: 18.50, quantity: 1, filled: 0, remaining: 1, status: "open", created_at: "2026-05-09T18:30:00Z" },
    { id: "o2", buyer_id: "buyer_b", buyerName: "Camila C.",   player_id: playerId, price_per_card: 17.00, quantity: 2, filled: 0, remaining: 2, status: "open", created_at: "2026-05-08T22:15:00Z" },
    { id: "o3", buyer_id: "buyer_c", buyerName: "Jovan Q.",    player_id: playerId, price_per_card: 15.00, quantity: 1, filled: 0, remaining: 1, status: "open", created_at: "2026-05-07T11:42:00Z" },
    { id: "o4", buyer_id: "buyer_d", buyerName: "Zeno S.",     player_id: playerId, price_per_card: 14.25, quantity: 3, filled: 1, remaining: 2, status: "open", created_at: "2026-05-06T09:10:00Z" },
    { id: "o5", buyer_id: "buyer_e", buyerName: "Luka V.",     player_id: playerId, price_per_card: 12.00, quantity: 1, filled: 0, remaining: 1, status: "open", created_at: "2026-05-05T15:00:00Z" },
    { id: "o6", buyer_id: "buyer_f", buyerName: "Mira F.",     player_id: playerId, price_per_card: 10.50, quantity: 2, filled: 0, remaining: 2, status: "open", created_at: "2026-05-04T08:33:00Z" },
  ]

  return (
    <div className="space-y-5">
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
        OfferDetailModal · marketplace sub-surface
      </p>

      <div className="rounded-lg border border-border-subtle bg-surface-base p-8 text-center">
        <p className="font-display uppercase tracking-tight text-xl text-text-primary">
          Mbappé · open offers ladder
        </p>
        <p className="text-[13px] text-text-secondary mt-2 max-w-md mx-auto leading-relaxed">
          6 sample offers across two carousel pages. Click an offer
          to see the row chrome; accept / cancel actions go through
          the production marketplace functions but will fail without
          a backend session — visual review only.
        </p>
        <div className="mt-6">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="bg-primary text-background font-display tracking-tight uppercase text-sm px-6 py-3 rounded-md hover:opacity-90 transition-opacity"
          >
            Open offers modal
          </button>
        </div>
      </div>

      {open && (
        <OfferDetailModal
          playerId={playerId}
          onClose={() => setOpen(false)}
          // 'preview-user' is treated as the seller of the card so
          // the modal renders the accept-row UI variant too. iOwn flag
          // is derived from cards prop matching playerId — pass an
          // owned card to surface the seller chrome.
          userId="preview-user"
          cards={generateMockOwnedCards([getPlayerById(playerId)!])}
          openOffers={mockOffers}
          onRefresh={() => { /* no-op: nothing to refresh in preview */ }}
          // No-op: in production the Marketplace shell owns the
          // confirmation modal that this callback triggers. In
          // preview we silently swallow the request — Accept / Cancel
          // clicks register as visual feedback only, no follow-up
          // confirm dialog renders.
          setConfirmAction={() => {}}
        />
      )}
    </div>
  )
}

function MarketplaceScreen({ scenario }: { scenario: PreviewScenario }) {
  // Mock listings drive the Browse tab against deterministic data
  // so designers can review row layout, filters, sort menu, and
  // pagination chrome with realistic prices and seller names. Other
  // tabs (My Cards, Open Offers, Barter, Activity) continue to use
  // their live fetch paths — those return empty without a session,
  // so the tabs show their respective empty states.
  const previewMode = useMemo(
    () => generateMockMarketplaceListings(scenario, 36),
    [scenario],
  )

  return (
    <div className="space-y-5">
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
        Marketplace · /marketplace shell mounted inline
      </p>

      <div className="rounded-lg border border-dashed border-border-subtle p-4 bg-surface-elevated/40">
        <p className="mono uppercase text-[10px] tracking-[0.14em] text-text-secondary font-semibold">
          Preview scope
        </p>
        <p className="text-[12px] text-text-secondary leading-relaxed mt-2">
          Browse tab renders against {previewMode.listings.length} mock
          listings (rating-banded prices, realistic seller names, ~40%
          with open offers). Per-row stats are absent in preview — rows
          fall back to the EMPTY_BROWSE_STATS placeholder. My Cards /
          Open Offers / Barter / Activity tabs hit their live endpoints
          and stay in their empty states without a session.
        </p>
      </div>

      <div className="rounded-lg border border-border-subtle overflow-hidden">
        <Marketplace previewMode={previewMode} />
      </div>
    </div>
  )
}

function OnboardingGatesScreen() {
  // AgeGate still mocks store state (it gates on store flags directly).
  // GeoBanner + WelcomeBack now have previewMode props that bypass
  // their API + localStorage paths cleanly — no store mutation needed.
  const [showAge, setShowAge] = useState(false)
  const [welcomePreview, setWelcomePreview] = useState<WelcomeBackPreview | null>(null)
  const [geoPreview, setGeoPreview] = useState<GeoBannerPreview | null>(null)
  const [showCoachMarks, setShowCoachMarks] = useState(false)

  const launchAge = () => {
    useAppStore.setState({
      isAuthenticated: true,
      userId: "preview-user",
      termsAcceptedAt: null,
    })
    setShowAge(true)
  }

  // Sample welcome-back data — covers both branches of the JSX
  // (items present vs no items, "you've been gone X days").
  const launchWelcome = () => {
    setWelcomePreview({
      shouldShow: true,
      daysAway: 14,
      displayName: "Vicente",
      items: [
        { id: "1", type: "settlement", title: "Group stage settled", message: "You earned $4.80 in Luka's Vision · #18 of 5,103", glyph: "settlement" },
        { id: "2", type: "alert", title: "Mbappé locked you in", message: "MD3 vs ESP starts in 2h", glyph: "alert" },
        { id: "3", type: "trade", title: "Offer received", message: "Someone offered $14 for your Pedri", glyph: "trade" },
        { id: "4", type: "info", title: "Round 3 results", message: "You finished MD3 #247 of 8,420", glyph: "info" },
      ],
    })
  }

  const resetAll = () => {
    useAppStore.setState({
      isAuthenticated: false,
      userId: null,
      termsAcceptedAt: undefined,
    })
    setShowAge(false)
    setWelcomePreview(null)
    setGeoPreview(null)
    setShowCoachMarks(false)
  }

  const gates: { name: string; what: string; trigger: string; launchEl: React.ReactNode; note?: string }[] = [
    {
      name: "AgeGate",
      what: "First-login modal — confirms 18+ + Season Zero is free-to-play. Blocks accept until both checkboxes ticked.",
      trigger: "Logged in user with users.terms_accepted_at = null. Production check: useAppStore termsAcceptedAt === null.",
      launchEl: <LaunchBtn onClick={launchAge}>Launch</LaunchBtn>,
      note: "Accept button POSTs /api/user — will fail in preview (no session). Close the modal manually after visual review; click 'Reset all' below to clear store state.",
    },
    {
      name: "WelcomeBack",
      what: "Returning-user popup — shows up to 5 'what changed while you were away' line items. Fires once per session for users >7 days idle.",
      trigger: "Userid present + /api/welcome-back returns shouldShow=true. Production data: notifications since last_seen_at.",
      launchEl: <LaunchBtn onClick={launchWelcome}>Launch with sample data</LaunchBtn>,
    },
    {
      name: "GeoBanner",
      what: "Regional notice — informational, sticky on first dismiss. Targets DE / UK / GA / AZ / NY users.",
      trigger: "/api/geo returns a flagged country/region AND localStorage 'teamfooty.geoBannerDismissed.v1' is unset.",
      launchEl: (
        <div className="flex flex-wrap gap-1.5 justify-end">
          <LaunchBtn small onClick={() => setGeoPreview({ country: "DE" })}>DE</LaunchBtn>
          <LaunchBtn small onClick={() => setGeoPreview({ country: "GB" })}>GB</LaunchBtn>
          <LaunchBtn small onClick={() => setGeoPreview({ country: "US", region: "GA" })}>US-GA</LaunchBtn>
          <LaunchBtn small onClick={() => setGeoPreview({ country: "US", region: "NY" })}>US-NY</LaunchBtn>
        </div>
      ),
    },
    {
      name: "CoachMarks (OnboardingGate body)",
      what: "First-run coach marks tour. 4 sequential cards orienting a brand-new user — claim pack → six comps → trade for fit → mock-USDC payouts. OnboardingGate is just a thin store-gated wrapper around this.",
      trigger: "Logged in + onboardingCompleted=false. The wrapper mounts CoachMarks; CoachMarks owns the visual surface.",
      launchEl: <LaunchBtn onClick={() => setShowCoachMarks(true)}>Launch tour</LaunchBtn>,
      note: "CTA buttons on each step deep-link to /profile, /team, /marketplace, /rules — clicking those navigates away from the preview. Dismissing via Esc / X / final-step Done returns to the preview shell.",
    },
  ]

  return (
    <div className="space-y-5">
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
        Onboarding gates · launchers + caveats
      </p>

      <div className="space-y-4">
        {gates.map((g) => (
          <div key={g.name} className="rounded-lg border border-border-subtle bg-surface-base p-5">
            <div className="flex items-baseline justify-between gap-4 mb-2">
              <p className="font-display tracking-tight text-lg text-text-primary">
                {g.name}
              </p>
              {g.launchEl}
            </div>
            <p className="text-[12px] text-text-secondary leading-relaxed">
              {g.what}
            </p>
            <p className="mono uppercase text-[9px] tracking-[0.14em] text-text-quaternary mt-3">
              Trigger
            </p>
            <p className="text-[11px] text-muted leading-snug mt-1">
              {g.trigger}
            </p>
            {g.note && (
              <p className="text-[11px] text-text-secondary leading-snug mt-3 italic">
                {g.note}
              </p>
            )}
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-dashed border-border-subtle p-4 flex items-center justify-between gap-4">
        <p className="text-[12px] text-muted leading-snug">
          AgeGate mutates useAppStore to surface; GeoBanner + WelcomeBack
          use previewMode props that bypass their API/localStorage paths.
          Click <strong>Reset all</strong> to clear state before navigating away.
        </p>
        <button
          type="button"
          onClick={resetAll}
          className="bg-surface-elevated text-text-primary border border-border-subtle mono uppercase text-[10px] tracking-[0.14em] font-bold px-3 py-1.5 rounded-md hover:bg-surface-raised transition-colors shrink-0"
        >
          Reset all
        </button>
      </div>

      {showAge && <AgeGate />}
      {welcomePreview && <WelcomeBack previewMode={welcomePreview} />}
      {geoPreview && <GeoBanner previewMode={geoPreview} />}
      {showCoachMarks && (
        <CoachMarks
          // null userId means CoachMarks won't try to persist
          // 'complete-onboarding' to /api/user when the tour finishes
          // — desirable in preview where we have no session.
          userId={null}
          hasCompletedOnboarding={false}
          onFinished={() => setShowCoachMarks(false)}
        />
      )}
    </div>
  )
}

function LaunchBtn({ children, onClick, small }: { children: React.ReactNode; onClick: () => void; small?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "bg-primary text-background mono uppercase font-bold rounded-md hover:opacity-90 transition-opacity",
        small ? "text-[9px] tracking-[0.12em] px-2 py-1" : "text-[10px] tracking-[0.14em] px-3 py-1.5",
      )}
    >
      {children}
    </button>
  )
}

function SettlementModalScreen() {
  // Four archetypal settlements covering the cells of the 2x2:
  //   (group / final) × (paid / outside-paying-ranks).
  // Each variant is the shape returned by /api/user-earnings →
  // /api/settlement-detail; we stub them statically here so the
  // copy + chrome can be reviewed without a backend round-trip.
  // Lazy useState init — runs once at mount and is treated as pure
  // by the React 19 lint (impure reads inside render bodies / hook
  // factories are flagged otherwise). All deliveredAt offsets are
  // relative to this snapshot.
  const [mountNow] = useState(() => Date.now())
  const cases = useMemo<{ label: string; detail: SettlementDetail }[]>(() => {
    const now = mountNow
    return [
    {
      label: "Final · winner",
      detail: {
        id: "settle_winner",
        compId: "wc2026-vicentes",
        compName: "Vicente's Patience",
        phase: "final",
        rank: 1,
        amountUsdc: 4250.00,
        status: "delivered",
        deliveredAt: new Date(now -6 * 60 * 60_000).toISOString(),
        txHash: "0x7c3a5b9d4e21a6b8c5f0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2",
        walletAddress: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045",
        totalEntries: 8420,
        placesPaid: 842,
      },
    },
    {
      label: "Final · paid (mid)",
      detail: {
        id: "settle_mid",
        compId: "wc2026-cristianos",
        compName: "Cristiano's Verdict",
        phase: "final",
        rank: 247,
        amountUsdc: 12.40,
        status: "delivered",
        deliveredAt: new Date(now -3 * 60 * 60_000).toISOString(),
        txHash: "0x4a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b",
        walletAddress: "0xa929b8c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1",
        totalEntries: 8420,
        placesPaid: 842,
      },
    },
    {
      label: "Group stage · paid",
      detail: {
        id: "settle_group_paid",
        compId: "wc2026-lukas",
        compName: "Luka's Vision",
        phase: "group",
        rank: 18,
        amountUsdc: 4.80,
        status: "delivered",
        deliveredAt: new Date(now -24 * 60 * 60_000).toISOString(),
        txHash: "0x9f8e7d6c5b4a3210fedcba9876543210abcdef0123456789fedcba9876543210",
        walletAddress: "0x3f5cc8c7c1b3a4d5e6f7a8b9c0d1e2f3a4b5c6d7",
        totalEntries: 5103,
        placesPaid: 510,
      },
    },
    {
      label: "Outside paying ranks",
      detail: {
        id: "settle_outside",
        compId: "wc2026-lionels",
        compName: "Lionel's Needle",
        phase: "final",
        rank: 1842,
        amountUsdc: 0,
        status: "delivered",
        deliveredAt: new Date(now -12 * 60 * 60_000).toISOString(),
        txHash: null,
        walletAddress: null,
        totalEntries: 6200,
        placesPaid: 620,
      },
    },
    ]
  }, [mountNow])

  const [open, setOpen] = useState<SettlementDetail | null>(null)

  return (
    <div className="space-y-5">
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
        SettlementDetailModal · post-WC payout breakdown
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {cases.map((c) => (
          <button
            key={c.detail.id}
            type="button"
            onClick={() => setOpen(c.detail)}
            className="text-left rounded-lg border border-border-subtle bg-surface-base p-5 hover:bg-surface-elevated transition-colors"
          >
            <p className="mono uppercase text-[10px] tracking-[0.14em] text-text-quaternary font-semibold">
              {c.label}
            </p>
            <p className="font-display tracking-tight text-lg text-text-primary mt-2">
              {c.detail.compName}
            </p>
            <p className="text-[12px] text-text-secondary mt-1">
              #{c.detail.rank.toLocaleString()} of {c.detail.totalEntries.toLocaleString()} ·{" "}
              {c.detail.amountUsdc > 0
                ? `$${c.detail.amountUsdc.toFixed(2)} test-USDC`
                : "Outside top 10%"}
            </p>
            <p className="mono uppercase text-[9px] tracking-[0.14em] text-primary mt-3">
              Tap to inspect →
            </p>
          </button>
        ))}
      </div>

      <SettlementDetailModal detail={open} onClose={() => setOpen(null)} />
    </div>
  )
}

function CardModalScreen() {
  // Slide picker — boots the modal directly onto the chosen slide so
  // designers can review the bio / positions / key-stats panels
  // without paging there manually each time.
  const [previewPlayerId, setPreviewPlayerId] = useState<string>(PREVIEW_PLAYER_IDS[0].id)
  const [initialSlide, setInitialSlide] = useState<"face" | "bio" | "positions" | "key-stats">("face")
  const [open, setOpen] = useState(false)

  const player = useMemo(() => getPlayerById(previewPlayerId), [previewPlayerId])
  // Build a single mock card from the picked player. Mint number is
  // deliberately small + Series 1 to surface the rank-banded chrome.
  const card = useMemo(() => {
    if (!player) return null
    return generateMockOwnedCards([player])[0]
  }, [player])

  const SLIDE_LABELS: { id: typeof initialSlide; label: string }[] = [
    { id: "face",      label: "Face" },
    { id: "bio",       label: "Bio" },
    { id: "positions", label: "Positions" },
    { id: "key-stats", label: "Key stats" },
  ]

  return (
    <div className="space-y-5">
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
        CompositeCardModal · 4-slide read-only inspector
      </p>

      <Toolbar label="Player">
        {PREVIEW_PLAYER_IDS.map((p) => (
          <Chip
            key={p.id}
            active={previewPlayerId === p.id}
            onClick={() => setPreviewPlayerId(p.id)}
          >
            {p.positionLabel}
          </Chip>
        ))}
      </Toolbar>

      <Toolbar label="Open on slide">
        {SLIDE_LABELS.map((s) => (
          <Chip
            key={s.id}
            active={initialSlide === s.id}
            onClick={() => setInitialSlide(s.id)}
          >
            {s.label}
          </Chip>
        ))}
      </Toolbar>

      <div className="rounded-lg border border-border-subtle bg-surface-base p-8 text-center">
        <p className="font-display uppercase tracking-tight text-xl text-text-primary">
          {player ? `Inspect ${player.shortName ?? player.name}` : "No player"}
        </p>
        <p className="text-[13px] text-text-secondary mt-2">
          Boots on the <strong>{initialSlide}</strong> slide.
          Swipe / arrow-key to advance; close to return here.
        </p>
        <div className="mt-6">
          <button
            type="button"
            onClick={() => setOpen(true)}
            disabled={!card}
            className="bg-primary text-background font-display tracking-tight uppercase text-sm px-6 py-3 rounded-md hover:opacity-90 disabled:opacity-40 transition-opacity"
          >
            Open card modal
          </button>
        </div>
      </div>

      {open && card && (
        <CompositeCardModal
          card={card}
          initialSlide={initialSlide}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  )
}

function PackOpeningScreen() {
  // Each click of "Open mock pack" mints a fresh Pack so designers
  // can review the per-card commentary against varying rank pulls.
  // Stored in state so the open animation always runs against the
  // pack the user just minted, not a stale one.
  const [pack, setPack] = useState<ReturnType<typeof generatePack> | null>(null)

  const launch = () => {
    setPack(generatePack(`preview-${Date.now()}`))
  }

  return (
    <div className="space-y-6">
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
        PackOpening · new-user flow (sealed → reveal → complete → comps)
      </p>

      <div className="rounded-lg border border-border-subtle bg-surface-base p-8 text-center">
        <p className="font-display uppercase tracking-tight text-xl text-text-primary">
          Mint + open a starter pack
        </p>
        <p className="text-[13px] text-text-secondary mt-2 leading-relaxed max-w-md mx-auto">
          Generates a fresh 11-card pack via the production
          pack-generator (rarity curves + position spread are
          identical to live mints). Launches the same overlay users
          see in production. Close any phase to return here; click
          again to see a different pull.
        </p>
        <div className="mt-6">
          <button
            type="button"
            onClick={launch}
            className="bg-primary text-background font-display tracking-tight uppercase text-sm px-6 py-3 rounded-md hover:opacity-90 transition-opacity"
          >
            Open mock pack
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-dashed border-border-subtle p-4">
        <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
          Phases
        </p>
        <ol className="text-[12px] text-text-secondary mt-2 space-y-1 leading-relaxed list-decimal pl-5">
          <li><strong>Sealed</strong> · newsprint pack art, single tap to begin.</li>
          <li><strong>Opening</strong> · brief shake + scale animation (1.5s).</li>
          <li><strong>Revealing</strong> · one card at a time with rank-tinted ray-burst backdrop. Sticky-bottom CTA advances; skip jumps straight to the haul.</li>
          <li><strong>Complete</strong> · scoreboard panel (World Class · Elite · Others) + grid of every card in the pull.</li>
          <li><strong>Competitions</strong> · 6-comp tile grid showing prefill status. Primary CTA hands off to /team in production; here it just closes the overlay.</li>
        </ol>
      </div>

      {pack && (
        <PackOpening
          pack={pack}
          onComplete={() => setPack(null)}
        />
      )}
    </div>
  )
}

function LockBannerScreen() {
  // Fixed bracket schedule — anchor everything off MD1's lock so the
  // visualised states (T-3d, T-1h, mid-MD1, ...) line up with the
  // tournament lifecycle the user described. lockAt and endAt for
  // each round are fictional but proportional to a real WC schedule:
  // 4 days between matchday locks, ~24h match window per round.
  const md1Lock = new Date("2026-06-11T16:00:00Z").getTime()
  const dayMs = 24 * 60 * 60_000
  const hourMs = 60 * 60_000
  const minMs = 60_000

  const rounds: LockBannerRound[] = [
    { id: "md1", roundLabel: "MD1", lockAt: iso(md1Lock + 0 * 4 * dayMs),       endAt: iso(md1Lock + 0 * 4 * dayMs + 28 * hourMs) },
    { id: "md2", roundLabel: "MD2", lockAt: iso(md1Lock + 1 * 4 * dayMs),       endAt: iso(md1Lock + 1 * 4 * dayMs + 28 * hourMs) },
    { id: "md3", roundLabel: "MD3", lockAt: iso(md1Lock + 2 * 4 * dayMs),       endAt: iso(md1Lock + 2 * 4 * dayMs + 28 * hourMs) },
    { id: "qf",  roundLabel: "QF",  lockAt: iso(md1Lock + 4 * 4 * dayMs),       endAt: iso(md1Lock + 4 * 4 * dayMs + 28 * hourMs) },
  ]

  // Each row sets a different fake "now" relative to MD1Lock so the
  // banner's visibility logic gets exercised across the full
  // lifecycle. The label + caption explain what state we're seeing.
  const cases: { label: string; caption: string; nowOffsetMs: number }[] = [
    { label: "T-7 days · pre-tournament gate",         caption: "Hidden — outside the T-48h pre-MD1 window.",                                  nowOffsetMs: -7 * dayMs },
    { label: "T-1d 12h · brand tone (default)",         caption: "Banner appears once we cross T-48h. Muted + brand text.",                     nowOffsetMs: -36 * hourMs },
    { label: "T-1h 30m · close (<2h, brand)",           caption: "Brand tint deepens; clock glyph.",                                            nowOffsetMs: -90 * minMs },
    { label: "T-45m · urgent (<1h, warning)",           caption: "Amber tone, alert glyph. Notif fires at T-30m / T-1h.",                       nowOffsetMs: -45 * minMs },
    { label: "T-15m · critical (<30m, danger + pulse)", caption: "Red bg, animated pulse to break the chrome's stillness.",                     nowOffsetMs: -15 * minMs },
    { label: "Mid-MD1 (in flight)",                     caption: "Hidden — round is in flight (lockAt < now < endAt). Squad is locked.",        nowOffsetMs: 4 * hourMs },
    { label: "After MD1 ends · ticking to MD2",         caption: "Reappears immediately when previous round ends. Pre-tournament gate is off.", nowOffsetMs: 30 * hourMs },
    { label: "Tournament over",                         caption: "Hidden — no future-locking round left.",                                      nowOffsetMs: 5 * 4 * dayMs + 5 * dayMs },
  ]

  return (
    <div className="space-y-6">
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
        LockBanner · sticky strip under the navbar (always-on chrome)
      </p>
      <div className="space-y-5">
        {cases.map((c) => {
          const fakeNow = new Date(md1Lock + c.nowOffsetMs)
          return (
            <div key={c.label} className="rounded-lg border border-border-subtle overflow-hidden">
              <div className="px-4 py-2.5 bg-surface-elevated/40 flex items-baseline justify-between gap-4">
                <p className="mono uppercase text-[10px] tracking-[0.14em] text-text-secondary font-semibold">
                  {c.label}
                </p>
                <p className="mono uppercase text-[9px] tracking-[0.14em] text-text-quaternary">
                  now = {fakeNow.toISOString().slice(0, 16).replace("T", " ")}
                </p>
              </div>
              {/* Fake "navbar" so the banner reads in context. Just a
                  thin dark strip with the wordmark. */}
              <div className="bg-background border-b border-border-subtle px-4 py-2.5 flex items-center">
                <span className="font-display tracking-tight text-base">
                  team<span className="text-primary">footy</span>
                </span>
              </div>
              {/* The real banner — keyed by the offset so React
                  remounts when the row's fake "now" changes. */}
              <LockBanner key={c.nowOffsetMs} rounds={rounds} nowOverride={fakeNow} />
              {/* Body of the row — caption + a "(hidden)" pill when
                  the banner returns null. */}
              <div className="px-4 py-3 flex items-center gap-3">
                <p className="text-[12px] text-muted leading-snug flex-1">
                  {c.caption}
                </p>
              </div>
            </div>
          )
        })}
      </div>
      <div className="rounded-lg border border-dashed border-border-subtle p-4">
        <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
          Visibility rules
        </p>
        <ol className="text-[12px] text-text-secondary mt-2 space-y-1 leading-relaxed list-decimal pl-5">
          <li>Hidden whenever any round is in flight (lockAt &lt; now &lt; endAt).</li>
          <li>Pre-tournament: only appears within T-48h of MD1&apos;s lock.</li>
          <li>After at least one round has ended: reappears immediately when matches finish, no T-48h gate.</li>
          <li>Hidden once the final round&apos;s last match has played (no future lock left).</li>
        </ol>
        <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary mt-4">
          Tone tiers
        </p>
        <ul className="text-[12px] text-text-secondary mt-2 space-y-1 leading-relaxed list-disc pl-5">
          <li><strong>&gt;2h</strong> · muted bg, secondary text, clock glyph.</li>
          <li><strong>&lt;2h</strong> · brand tint.</li>
          <li><strong>&lt;1h</strong> · state-warning amber, alert glyph.</li>
          <li><strong>&lt;30m</strong> · state-danger red, animated pulse.</li>
        </ul>
      </div>
    </div>
  )
}

function iso(ms: number): string {
  return new Date(ms).toISOString()
}

function LockCountdownScreen() {
  // Tick every second so the live countdowns refresh in this view
  // even when LockCountdown's own internal interval is cycling at 60s
  // (the "hours away" branch). Means a designer reviewing the chip
  // sees its tone shift in real time as it crosses thresholds.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(id)
  }, [])

  // Each row anchors its lockAt off `now` so the relative offsets
  // stay meaningful — e.g. "1h 30m away" really IS 1h30m from this
  // instant, not from page mount.
  const cases: { label: string; description: string; lockAt: Date | null }[] = [
    { label: "Far out · default tone",   description: "Lock more than 2h away. Muted text, clock glyph.",                       lockAt: new Date(now + 1.5 * 24 * 60 * 60_000) },
    { label: "Close (<2h) · brand tint", description: "Lock between 1h and 2h away. Brand-colored, clock glyph.",                lockAt: new Date(now + 1.5 * 60 * 60_000) },
    { label: "Urgent (<1h) · warning",   description: "Lock under an hour away. State-warning amber, alert glyph.",              lockAt: new Date(now + 30 * 60_000) },
    { label: "Critical (<5m) · warning", description: "Same urgent tone. Internal interval ticks at 1s — watch the seconds.",    lockAt: new Date(now + 90_000) },
    { label: "Locked",                    description: "lockAt has passed. State-danger red + lock glyph; chip text reads 'Locked'.", lockAt: new Date(now - 60_000) },
    { label: "No lock",                   description: "lockAt = null returns null (chip hides entirely).",                       lockAt: null },
  ]

  return (
    <div className="space-y-6">
      <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
        LockCountdown · /team chrome
      </p>
      <div className="rounded-lg border border-border-subtle bg-surface-base divide-y divide-border-subtle">
        {cases.map((c) => (
          <div key={c.label} className="grid grid-cols-12 gap-4 px-5 py-4 items-center">
            <div className="col-span-5">
              <p className="mono uppercase text-[10px] tracking-[0.14em] text-text-secondary font-semibold">
                {c.label}
              </p>
              <p className="text-[12px] text-muted leading-snug mt-1">
                {c.description}
              </p>
            </div>
            <div className="col-span-4 flex items-center">
              <LockCountdown lockAt={c.lockAt} />
              {c.lockAt === null && (
                <span className="mono uppercase text-[9px] tracking-[0.14em] text-text-quaternary">
                  (renders nothing)
                </span>
              )}
            </div>
            <div className="col-span-3 flex items-center justify-end">
              <LockCountdown lockAt={c.lockAt} compact />
              {c.lockAt === null && (
                <span className="mono uppercase text-[9px] tracking-[0.14em] text-text-quaternary">
                  (renders nothing)
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="rounded-lg border border-dashed border-border-subtle p-4">
        <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
          Notes
        </p>
        <ul className="text-[12px] text-text-secondary mt-2 space-y-1 leading-relaxed list-disc pl-5">
          <li>Update interval auto-switches between 60s (far) and 1s (under 5m).</li>
          <li>Compact variant drops the leading icon and uses 9px text — used in tight cells.</li>
          <li>Tone tiers: muted · brand (&lt;2h) · state-warning (&lt;1h) · state-danger (locked).</li>
        </ul>
      </div>
    </div>
  )
}

function TeamAnalyzeScreen({
  compId, scenario,
}: {
  compId: string
  scenario: PreviewScenario
}) {
  const comp = useMemo(() => getCompMeta(compId), [compId])
  const mockCards = useMemo(() => (comp ? buildAnalyzeCards(comp) : []), [comp])

  // Match log provider — AnalyzeSection passes the picker's selected
  // playerId in; we resolve via getPlayerById and project onto the
  // analyze row shape. Memoised on `scenario` so flipping scenarios
  // re-keys the provider and refreshes the chart.
  const provider = useMemo(
    () => (playerId: string) => {
      const player = getPlayerById(playerId)
      if (!player) return []
      return generateMockAnalyzeLog(player, scenario)
    },
    [scenario],
  )

  if (!comp) {
    return (
      <div className="rounded-lg border border-dashed border-border-subtle p-12 text-center">
        <p className="font-display uppercase tracking-tight text-xl text-text-secondary">
          Comp not found
        </p>
        <p className="mt-2 text-[12px] text-text-quaternary">
          Picker id <code>{compId}</code> isn&apos;t in <code>competitions-meta.ts</code>.
        </p>
      </div>
    )
  }

  if (mockCards.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border-subtle p-12 text-center">
        <p className="font-display uppercase tracking-tight text-xl text-text-secondary">
          No eligible cards for {comp.shortName}
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-border-subtle bg-surface-base p-5">
      <AnalyzeSection
        comp={comp}
        cards={mockCards}
        mockMatchLogProvider={provider}
      />
    </div>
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
