"use client"

// LockBanner — persistent thin strip rendered under the navbar.
// Shows the time until the next round's lock_at, with tone-tier
// urgency (muted → brand → state-warning → state-danger).
//
// Visibility lifecycle
// The banner is intentionally hidden whenever the user has nothing
// to do (matches in flight, tournament not yet within reach, or
// tournament finished). Rules:
//
//   1. Hidden if no future-locking round exists (final has played).
//   2. Hidden while ANY round is in flight — between its lockAt
//      and endAt, matches are happening and the squad is locked.
//   3. Pre-season gate: if no round has ended yet, the banner only
//      appears once we're inside T-48h of the first gameweek's lock,
//      so the strip doesn't sit in the chrome for weeks beforehand.
//   4. After at least one round has ended, the banner reappears
//      immediately when matches finish, ticking down to the next
//      round's lock regardless of how far out it is.
//
// Tone tiers
//   >2h        muted bg + foreground text
//   <2h        brand-tinted bg
//   <1h        state-warning amber bg
//   <30m       state-danger red bg + pulse
//
// Data shape
// rounds is the chronological list of rounds for the active
// competition. Each round needs lockAt + endAt timestamps; the
// banner picks the right one to render automatically.

import { useEffect, useState } from "react"
import { Clock, AlertTriangle } from "lucide-react"
import { cn } from "@/lib/utils"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { currentPermission, subscribeToPush } from "@/lib/push-client"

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
  /** Optional inline CTA rendered to the right of the lock message —
   *  used by LockBannerLive to surface an "Enable reminders" prompt
   *  while the user's push permission is still 'default'. Stays
   *  optional so /dev/preview renders the bare banner. */
  permissionPrompt?: React.ReactNode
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

export function LockBanner({ rounds, nowOverride, permissionPrompt, className }: LockBannerProps) {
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
      {permissionPrompt && (
        <>
          <span aria-hidden className="opacity-50 mx-1">·</span>
          {permissionPrompt}
        </>
      )}
    </div>
  )
}

/** Helper used by the interval setter to choose tick cadence. */
function pickRemainingMs(rounds: LockBannerRound[], nowMs: number): number | null {
  const active = pickActiveLockRound(rounds, nowMs)
  if (!active) return null
  return new Date(active.lockAt).getTime() - nowMs
}

// LockBannerLive — production wrapper.
//
// Fetches the active competition's round metadata and pipes it into
// LockBanner. Lives in the same file as the presentational component
// so the data + view contract stays in one place.
//
// Rounds are fetched once on mount, for Pep's Madness. The five
// domestic comps share one round set, so any of them gives the same
// timeline.
//
// ⚠ Carlo's Stoicism does NOT. The UCL runs midweek on its own
// calendar, so a user whose next lock is a Champions League round sees
// the domestic one counted down instead. Fixing it properly means
// fetching both and taking whichever locks sooner; left as-is until
// the UCL draw exists and the continental rounds are real.
//
// ── endAt approximation ──
//
// /api/competition-rounds returns lockAt + firstKickoffAt but no
// "round ended" timestamp, so endAt is approximated.
//
// It used to be firstKickoff + 28h, sized for "a WC group day's
// spread". A club gameweek is not a day — it runs Friday evening to
// Monday night, and with a midweek round attached it can stretch
// further. At 28h the banner would un-hide itself on the Saturday and
// start counting down to the NEXT gameweek's lock while that
// gameweek's matches were still being played, which is the exact
// failure the approximation exists to avoid.
//
// 96h covers Friday→Monday with room. Over-shooting only delays the
// banner's return; under-shooting shows a wrong countdown.

interface ApiRoundInfo {
  id: string
  roundLabel: string
  lockAt: string
  firstKickoffAt: string
}

const ROUND_END_BUFFER_MS = 96 * 60 * 60_000

export function LockBannerLive({ className }: { className?: string }) {
  const [rounds, setRounds] = useState<LockBannerRound[]>([])

  useEffect(() => {
    let cancelled = false
    // DEFAULT_COMP_ID inlined here to avoid pulling competitions-meta
    // into this file's import graph; the value is stable.
    fetch(`/api/competition-rounds?compId=s2627-peps`)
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

  // Permission CTA — surfaces when the banner appears AND the user
  // hasn't been asked yet. Once they grant or deny, the prompt
  // disappears for good (the browser keeps the choice; we never
  // re-prompt). Lives behind the LockBanner so the visibility logic
  // automatically silences the CTA between rounds + during matches.
  const prompt = <EnableRemindersPrompt />

  return <LockBanner rounds={rounds} permissionPrompt={prompt} className={className} />
}

/**
 * Inline "Enable reminders" CTA. Renders as nothing in three states:
 *   - push isn't supported (older browsers, iOS non-PWA)
 *   - user is logged out (no userId in store)
 *   - permission has already been answered (granted or denied)
 *
 * Otherwise renders a small underlined link that triggers the
 * existing subscribeToPush flow. Same plumbing the /profile push
 * toggle uses — DRY rather than reimplementing the subscription
 * dance here.
 */
function EnableRemindersPrompt() {
  const authFetch = useAuthFetch()
  const userId = useAppStore((s) => s.userId)
  // Permission state — initialized lazily from the browser so we
  // don't have to setState in an effect (React 19 lint flag). Both
  // helpers are SSR-safe (return "unsupported" off-window) so the
  // first render on the client matches what the user actually sees.
  // Refreshed after every click attempt so the CTA hides the moment
  // the user picks "Allow" or "Block".
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(
    () => currentPermission(),
  )
  const [pending, setPending] = useState(false)

  if (!userId) return null
  if (permission !== "default") return null

  const handleEnable = async () => {
    if (pending || !userId) return
    setPending(true)
    const result = await subscribeToPush(userId, authFetch)
    // Snap to whatever the browser settled on — `granted` hides the
    // CTA via the gate above; `denied` does the same. `default` (user
    // dismissed the prompt without choosing) leaves the CTA in place
    // so they can try again.
    setPermission(result.ok ? "granted" : currentPermission())
    setPending(false)
  }

  return (
    <button
      type="button"
      onClick={handleEnable}
      disabled={pending}
      className="underline underline-offset-2 hover:opacity-80 disabled:opacity-50 transition-opacity"
    >
      {pending ? "Enabling…" : "Enable reminders"}
    </button>
  )
}
