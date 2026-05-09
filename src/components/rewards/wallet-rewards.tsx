"use client"

// Wallet — sealed packs section.
//
// What lives here: every gold pack a user has earned and claimed
// from a finished tournament, sitting sealed until its scheduled
// unlock (S26/27 kickoff for WC '26 rewards). Each pack renders the
// ClaimPack card; queued rewards still show the claim CTA, sealed
// rewards show the locked-state banner.
//
// Empty state nudges users back to the leaderboard distro so they
// see what they'd need to finish to earn one.

import { ClaimPack, type BadgePlacement } from "@/components/rewards/claim-pack"
import type { MockReward } from "@/lib/preview-data"
import { cn } from "@/lib/utils"

interface WalletRewardsProps {
  rewards: MockReward[]
  tournamentShortName?: string
  /** Toggle for the on-pack vs adjacent badge — wired to /dev/preview. */
  badgePlacement?: BadgePlacement
  /** ISO datetime of the next-season unlock; rendered as a countdown chip. */
  unlocksAt?: string
  className?: string
}

export function WalletRewards({
  rewards,
  tournamentShortName = "WC '26",
  badgePlacement = "on-pack",
  unlocksAt,
  className,
}: WalletRewardsProps) {
  return (
    <section
      aria-label="Sealed reward packs"
      className={cn("rounded-lg border border-border-subtle bg-surface-base p-5", className)}
    >
      <header className="flex items-baseline justify-between mb-4">
        <div>
          <h2 className="font-display uppercase tracking-tight text-2xl leading-none">
            Sealed packs
          </h2>
          <p className="mono uppercase text-[9px] tracking-[0.18em] text-text-quaternary mt-1">
            {rewards.length === 0
              ? "Earn one by finishing top 10%"
              : `${rewards.length} pack${rewards.length === 1 ? "" : "s"} in your wallet`}
          </p>
        </div>
        {unlocksAt && rewards.length > 0 && (
          <UnlockChip unlocksAt={unlocksAt} />
        )}
      </header>

      {rewards.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {rewards.map((r) => (
            <ClaimPack
              key={r.id}
              reward={r}
              tournamentShortName={tournamentShortName}
              badgePlacement={badgePlacement}
              unlockLabel={unlocksAt ? formatUnlockLabel(unlocksAt) : "Unlocks at 26/27 kickoff"}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function EmptyState() {
  return (
    <div className="rounded-md border border-dashed border-border-subtle p-8 text-center">
      <p className="font-display uppercase tracking-tight text-lg text-text-secondary">
        No sealed packs yet
      </p>
      <p className="mt-2 text-[12px] text-text-quaternary leading-relaxed max-w-sm mx-auto">
        Climb into the top 10% of the WC &apos;26 leaderboard to earn a sealed gold pack — the higher
        you finish, the more it draws open at S26/27 kickoff.
      </p>
    </div>
  )
}

function UnlockChip({ unlocksAt }: { unlocksAt: string }) {
  const days = daysUntil(unlocksAt)
  return (
    <div className="mono uppercase text-[10px] tracking-[0.16em] text-amber-300 border border-amber-400/30 bg-amber-400/5 rounded px-2.5 py-1.5">
      Unlocks in {days}d
    </div>
  )
}

function daysUntil(iso: string): number {
  const ms = new Date(iso).getTime() - Date.now()
  return Math.max(0, Math.ceil(ms / 86_400_000))
}

function formatUnlockLabel(iso: string): string {
  const d = new Date(iso)
  // Short, human form — "Aug 15" rather than the full date.
  return `Unlocks ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
}
