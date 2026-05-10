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

type ScreenId = "wallet" | "leaderboard" | "claim-hero" | "player-detail" | "team-logs" | "team-analyze" | "lock-countdown" | "lock-banner" | "pack-opening" | "card-modal"

const SCREENS: { id: ScreenId; label: string; description: string }[] = [
  { id: "wallet",          label: "Wallet · sealed packs",   description: "Where claimed reward packs live until S26/27 unlocks them." },
  { id: "leaderboard",     label: "Leaderboard + distro",    description: "Top of the leaderboard with the prize map underneath." },
  { id: "claim-hero",      label: "Claim hero (single)",     description: "One reward in hero mode — the post-WC celebration moment." },
  { id: "player-detail",   label: "Player detail",           description: "The 'see more' page from the composite-card-modal — bio, hexagon, tournament stats, performance log." },
  { id: "team-logs",       label: "Team · logs",             description: "Team page Logs section — points per round bar chart for the selected comp." },
  { id: "team-analyze",    label: "Team · analyze",          description: "Team page Analyze section — pick a player to drill into their match log + comp-aware summary line." },
  { id: "lock-countdown",  label: "Lock countdown",          description: "The 'Locks in Xh Ym' chip that surfaces on /team chrome — every urgency state side-by-side, full + compact variants." },
  { id: "lock-banner",     label: "Lock banner",             description: "Persistent strip under the navbar — every lifecycle state stacked: pre-tournament gate, urgency tones, mid-round hidden, between-rounds." },
  { id: "pack-opening",    label: "Pack opening",            description: "New-user starter pack flow — sealed → reveal → complete → comps handoff. Click to launch the fullscreen experience against a mock pack." },
  { id: "card-modal",      label: "Composite card modal",    description: "4-slide read-only card detail — face → bio → positions → key stats. Pick a player to inspect; modal opens on the chosen slide." },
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
