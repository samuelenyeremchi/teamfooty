"use client"

// LockBanner — persistent thin strip rendered under the navbar.
// Shows the time until the next round's lock_at, with tone-tier
// urgency (muted → brand → state-warning → state-danger).
//
// Visibility lifecycle
// --------------------
// The banner is intentionally hidden whenever the user has nothing
// to do (matches in flight, tournament not yet within reach, or
// tournament finished). Rules:
//
//   1. Hidden if no future-locking round exists (final has played).
//   2. Hidden while ANY round is in flight — between its lockAt
//      and endAt, matches are happening and the squad is locked.
//   3. Pre-tournament gate: if no round has ended yet, the banner
//      only appears once we're inside T-48h of MD1's lock. Designed
//      so the strip doesn't sit in the chrome for weeks before
//      kickoff — the WC promo lives elsewhere.
//   4. After at least one round has ended, the banner reappears
//      immediately when matches finish, ticking down to the next
//      round's lock regardless of how far out it is.
//
// Tone tiers
// ----------
//   >2h        muted bg + foreground text
//   <2h        brand-tinted bg
//   <1h        state-warning amber bg
//   <30m       state-danger red bg + pulse
//
// Data shape
// ----------
// rounds is the chronological list of rounds for the active
// competition. Each round needs lockAt + endAt timestamps; the
// banner picks the right one to render automatically.

import { useEffect, useState } from "react"
import { Clock, AlertTriangle } from "lucide-react"
import { cn } from "@/lib/utils"

export interface LockBannerRound {
  id: string
  /** Display label e.g. "MD1", "QF". */
  roundLabel: string
  /** ISO timestamp of squad lock (typically first kickoff of the round). */
  lockAt: string
  /** ISO timestamp of when the round's last match finishes. */
  endAt: string
}

interface LockBannerProps {
  rounds: LockBannerRound[]
  /** Override "now" for /dev/preview deterministic rendering. */
  nowOverride?: Date
  className?: string
}

/** Window before MD1 in which the banner is allowed to appear. */
const PRE_TOURNAMENT_WINDOW_MS = 48 * 60 * 60_000

function formatRelative(ms: number): string {
  if (ms <= 0) return "Locked"
  const seconds = Math.floor(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  if (days > 0) return `${days}d ${hours % 24}h`
  if (hours > 0) return `${hours}h ${minutes % 60}m`
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`
  return `${seconds}s`
}

/**
 * Decide which round (if any) the banner should be ticking down to,
 * given the current time. Encodes the four lifecycle rules above.
 */
export function pickActiveLockRound(
  rounds: LockBannerRound[],
  nowMs: number,
): LockBannerRound | null {
  if (rounds.length === 0) return null

  // Rule 2: any round in flight (between its lockAt and endAt) hides
  // the banner outright. Catches mid-matchday cleanly.
  for (const r of rounds) {
    const lockMs = new Date(r.lockAt).getTime()
    const endMs = new Date(r.endAt).getTime()
    if (lockMs <= nowMs && nowMs < endMs) return null
  }

  // Rule 1: find the next future-locking round.
  const next = rounds.find((r) => new Date(r.lockAt).getTime() > nowMs)
  if (!next) return null

  // Rule 3 vs 4: pre-tournament gate. If no round has ended yet, we
  // only show within T-48h of the next lock. Once any round has
  // ended, the gate falls away — the banner reappears between rounds
  // regardless of how far out the next lock is.
  const anyRoundEnded = rounds.some((r) => new Date(r.endAt).getTime() <= nowMs)
  if (!anyRoundEnded) {
    const lockMs = new Date(next.lockAt).getTime()
    if (lockMs - nowMs > PRE_TOURNAMENT_WINDOW_MS) return null
  }

  return next
}

export function LockBanner({ rounds, nowOverride, className }: LockBannerProps) {
  // Two paths for "now":
  //   - Live: state updated by an interval. Cadence picks 1s when
  //     within 5min of the next lock, 60s otherwise.
  //   - Override (preview): the prop drives "now" directly with no
  //     state at all — avoids a setState-in-effect (React 19 lint).
  const isOverride = nowOverride !== undefined
  const [tickedNow, setTickedNow] = useState(() => Date.now())
  const now = isOverride ? nowOverride.getTime() : tickedNow

  useEffect(() => {
    if (isOverride) return
    const remaining = pickRemainingMs(rounds, Date.now())
    const interval = remaining !== null && remaining < 5 * 60_000 ? 1_000 : 60_000
    const id = setInterval(() => setTickedNow(Date.now()), interval)
    return () => clearInterval(id)
  }, [rounds, isOverride])

  const active = pickActiveLockRound(rounds, now)
  if (!active) return null

  const remaining = new Date(active.lockAt).getTime() - now
  const urgent   = remaining < 60 * 60_000
  const close    = !urgent && remaining < 2 * 60 * 60_000
  const critical = remaining < 30 * 60_000

  // Tone tier classes — dark surface bases that read well under a
  // dark navbar but still differentiate by urgency.
  const toneCls = critical
    ? "bg-state-danger/15 text-state-danger border-state-danger/30"
    : urgent
      ? "bg-state-warning/15 text-state-warning border-state-warning/30"
      : close
        ? "bg-primary/10 text-primary border-primary/30"
        : "bg-surface-elevated text-text-secondary border-border-subtle"

  const Icon = urgent ? AlertTriangle : Clock

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "w-full border-b px-4 py-2 flex items-center justify-center gap-2",
        "mono uppercase text-[11px] tracking-[0.14em] font-semibold",
        toneCls,
        critical && "animate-pulse",
        className,
      )}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={2.4} />
      <span>
        {active.roundLabel} locks in{" "}
        <span className="serif tab normal-case tracking-normal text-[13px] font-bold ml-1">
          {formatRelative(remaining)}
        </span>
      </span>
    </div>
  )
}

/** Helper used by the interval setter to choose tick cadence. */
function pickRemainingMs(rounds: LockBannerRound[], nowMs: number): number | null {
  const active = pickActiveLockRound(rounds, nowMs)
  if (!active) return null
  return new Date(active.lockAt).getTime() - nowMs
}

// ---------------------------------------------------------------------
// LockBannerLive — production wrapper.
//
// Fetches the active competition's round metadata and pipes it into
// LockBanner. Lives in the same file as the presentational component
// so the data + view contract stays in one place.
//
// Rounds are fetched once on mount. lockAt is shared across all
// active comps (per design spec, every comp's leaderboard locks on
// the same WC fixture window), so fetching one comp's rounds is
// sufficient — every comp would produce the same timeline.
//
// endAt approximation
// -------------------
// /api/competition-rounds returns lockAt + firstKickoffAt but no
// "round ended" timestamp. We approximate endAt = firstKickoffAt +
// 28h, which comfortably covers a WC group day's spread (matches
// across ~10h + 90min play time + buffer). Knockout days have fewer
// matches but we keep the same window — too-long is safer than
// too-short here, since under-shooting would resurface the banner
// while matches were still in progress.
// ---------------------------------------------------------------------

interface ApiRoundInfo {
  id: string
  roundLabel: string
  lockAt: string
  firstKickoffAt: string
}

const ROUND_END_BUFFER_MS = 28 * 60 * 60_000

export function LockBannerLive({ className }: { className?: string }) {
  const [rounds, setRounds] = useState<LockBannerRound[]>([])

  useEffect(() => {
    let cancelled = false
    // DEFAULT_COMP_ID inlined here to avoid pulling competitions-meta
    // into this file's import graph; the value is stable.
    fetch(`/api/competition-rounds?compId=wc2026-vicentes`)
      .then((r) => r.json())
      .then((d: { rounds?: ApiRoundInfo[] }) => {
        if (cancelled) return
        const mapped = (d.rounds ?? []).map((r) => ({
          id: r.id,
          roundLabel: r.roundLabel,
          lockAt: r.lockAt,
          endAt: new Date(new Date(r.firstKickoffAt).getTime() + ROUND_END_BUFFER_MS).toISOString(),
        }))
        setRounds(mapped)
      })
      .catch(() => {
        // Silent fail — banner just stays hidden until next mount.
        // Not critical chrome; better to render nothing than throw.
      })
    return () => { cancelled = true }
  }, [])

  return <LockBanner rounds={rounds} className={className} />
}
