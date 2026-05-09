"use client"

// Leaderboard distro legend — the prize table printed UNDER the
// leaderboard. Shows what each tier earns when WC '26 wraps so users
// can see the prize map while standings are still moving.
//
// Highlights the row matching the current user's projected rank
// (when provided) so they read at a glance "if the tournament
// finished now, I'd get a 4th-10th pack". The same gold pack is
// awarded across every tier; only the badge + contents differ.

import { TIER_DEFS, TIER_ORDER, tierForRank, type BadgeTier } from "@/lib/rewards-tiers"
import { cn } from "@/lib/utils"

interface LeaderboardDistroLegendProps {
  /** The current user's live rank, used to highlight the matching tier row. */
  currentUserRank?: number | null
  /** Total managers in the leaderboard — needed for top 1% / top 10% bucket math. */
  totalManagers?: number
  /** Tournament short name shown in the header chip. */
  tournamentShortName?: string
  className?: string
}

export function LeaderboardDistroLegend({
  currentUserRank,
  totalManagers,
  tournamentShortName = "WC '26",
  className,
}: LeaderboardDistroLegendProps) {
  const userTier: BadgeTier | null =
    currentUserRank && totalManagers
      ? tierForRank(currentUserRank, totalManagers)
      : null

  return (
    <section
      aria-label="Prize distribution"
      className={cn(
        "rounded-lg border border-border-subtle bg-surface-elevated overflow-hidden",
        className,
      )}
    >
      <header className="flex items-center justify-between px-4 py-3 border-b border-border-subtle">
        <h3 className="mono uppercase text-[10px] tracking-[0.18em] font-semibold text-text-secondary">
          Prize distribution
        </h3>
        <span className="mono uppercase text-[9px] tracking-[0.18em] text-text-quaternary">
          {tournamentShortName} · sealed until S26/27
        </span>
      </header>

      <ul role="list" className="divide-y divide-border-subtle">
        {TIER_ORDER.map((tierId) => {
          const tier = TIER_DEFS[tierId]
          const isUserRow = userTier === tierId
          return (
            <li
              key={tierId}
              className={cn(
                "flex items-center justify-between gap-3 px-4 py-3 transition-colors",
                isUserRow && "bg-amber-400/10",
              )}
            >
              <div className="flex items-center gap-3 min-w-0">
                <TierMark tier={tierId} highlighted={isUserRow} />
                <div className="min-w-0">
                  <div
                    className={cn(
                      "mono uppercase text-[10px] tracking-[0.16em] font-semibold",
                      isUserRow ? "text-amber-200" : "text-text-primary",
                    )}
                  >
                    {tier.rangeLabel}
                  </div>
                  {isUserRow && (
                    <div className="mono uppercase text-[8px] tracking-[0.18em] text-amber-300/80 mt-0.5">
                      Your projected tier
                    </div>
                  )}
                </div>
              </div>
              <div
                className={cn(
                  "text-[11px] text-right shrink-0",
                  isUserRow ? "text-amber-100" : "text-text-secondary",
                )}
              >
                {tier.contentsLabel}
              </div>
            </li>
          )
        })}
        {currentUserRank && totalManagers && userTier === null && (
          <li className="px-4 py-3 mono uppercase text-[10px] tracking-[0.16em] text-text-quaternary">
            You&apos;re outside the prize range — climb into the top 10% to earn a sealed pack.
          </li>
        )}
      </ul>
    </section>
  )
}

/**
 * Tier marker — a small wax-seal disc that mirrors the on-pack badge
 * so the legend visually matches what the user sees in their wallet.
 */
function TierMark({ tier, highlighted }: { tier: BadgeTier; highlighted: boolean }) {
  const intensity = TIER_INTENSITY[tier]
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block rounded-full shrink-0",
        highlighted ? "ring-2 ring-amber-300/40" : "",
      )}
      style={{
        width: "0.85rem",
        height: "0.85rem",
        background:
          intensity === "elite"
            ? "radial-gradient(circle at 30% 25%, #fde68a 0%, #f59e0b 55%, #b45309 100%)"
            : intensity === "mid"
              ? "radial-gradient(circle at 30% 25%, #fde68a 0%, #f59e0b 60%, #92400e 100%)"
              : "radial-gradient(circle at 30% 25%, #fcd34d 0%, #d97706 70%, #78350f 100%)",
        boxShadow: "0 1px 0 rgba(255,255,255,0.45) inset, 0 -1px 2px rgba(124,45,18,0.45) inset",
      }}
    />
  )
}

const TIER_INTENSITY: Record<BadgeTier, "elite" | "mid" | "low"> = {
  winner: "elite",
  podium: "elite",
  top10: "mid",
  top1pct: "mid",
  top10pct: "low",
}
