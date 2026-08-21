"use client"

// Settlement detail modal — opens from notifications, profile
// earnings rows, leaderboard "View settlement" CTA.
//
// Per design spec round 4. Two reframes per outcome:
//   - Paid: shows placement card with rank + amount, "How it
//     breaks down" math, optional curve viz.
//   - Outside the prize tiers: reframes "what got paid · top N
//     paid · keep going for the final."
//
// Wallet address is captured at settlement time and stored on the
// prize_distributions row, so we always know where the airdrop
// landed even if Privy rotates the user's wallet later.

import Link from "next/link"
import { X as XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { compAccent, DEFAULT_COMP_ID } from "@/lib/competitions-meta"
import { formatCurrency } from "@/lib/utils"
import { txExplorerUrl } from "@/lib/contracts"

export interface SettlementDetail {
  id: string
  compId: string | null
  compName: string
  phase: "group" | "final"
  rank: number
  amountUsdc: number
  status: string
  deliveredAt: string | null
  txHash: string | null
  walletAddress: string | null
  totalEntries: number
  placesPaid: number
}

interface SettlementDetailModalProps {
  detail: SettlementDetail | null
  onClose: () => void
}

function shortenAddress(addr: string | null): string {
  if (!addr) return "—"
  if (addr.length < 10) return addr
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`
}

export function SettlementDetailModal({ detail, onClose }: SettlementDetailModalProps) {
  if (!detail) return null
  // "group" / "final" are the World Cup's two payout phases, kept on
  // historical rows. A club season settles once at the end.
  const stageLabel = detail.phase === "group" ? "Group stage" : "Season settlement"
  const isPaid = detail.amountUsdc > 0
  // The 10/90 split belonged to a two-phase payout. A single
  // settlement is the whole pool.
  const stagePct = detail.phase === "group" ? 0.10 : 1.0
  // Sprint-7 v5 — per-comp accent threaded through the moment so
  // the modal reads as a celebration of THIS comp's settlement, not
  // a generic dialog.
  const accent = compAccent(detail.compId ?? DEFAULT_COMP_ID)
  // Approximate the comp's accrued pool — derived from amount × stage% × distribution ratio
  // is non-trivial without the full payout curve; we just surface the rank context here.

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${detail.compName} settlement detail`}
    >
      <div
        className="relative bg-card border border-card-border rounded-xl max-w-md w-full overflow-hidden shadow-2xl flex flex-col max-h-[calc(100vh-2rem)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Per-comp accent stripe down the left edge — same chrome
            language as the dashboard scoreboard slide and the team
            pitch. Lights the modal in the comp colour without
            recolouring the whole surface. */}
        <div
          aria-hidden
          className="absolute left-0 top-0 bottom-0"
          style={{ width: 4, background: accent }}
        />
        <div className="pl-5 pr-5 pt-5 pb-3 flex items-start justify-between gap-3 border-b border-border-subtle shrink-0">
          <div>
            <div
              className="mono uppercase text-[10px] tracking-[0.14em]"
              style={{ color: accent }}
            >
              {detail.compName} · {stageLabel}
            </div>
            <h2 className="font-display text-2xl mt-1.5 text-text-primary">
              {isPaid ? "Settlement complete" : "Outside the prize tiers"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-muted hover:text-text-primary transition-colors -mr-1 -mt-1 p-1"
            aria-label="Close"
          >
            <XIcon className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        {/* Scrollable middle — placement card + breakdown. Caps the
            modal height; header stays pinned above and the action
            buttons stay pinned below. min-h-0 lets the flex child
            actually shrink (otherwise the auto height wins and the
            scroll never engages). */}
        <div className="flex-1 min-h-0 overflow-y-auto">

        {/* Placement card — the "moment". Massive rank number with
            hard-offset shadow in the accent colour, accent-tinted
            radial glow behind, big payout amount in accent if paid.
            Mirrors the v5 player-card rating treatment so the
            settlement reveal reads in the same scoreboard family. */}
        <div className="relative px-5 py-6 border-b border-border-subtle overflow-hidden">
          <div
            aria-hidden
            className="absolute pointer-events-none"
            style={{
              inset: 0,
              background: `radial-gradient(60% 80% at 50% 30%, color-mix(in srgb, ${accent} 18%, transparent) 0%, transparent 70%)`,
            }}
          />
          <div className="relative text-center">
            <p
              className="font-display tab leading-none text-text-primary"
              style={{
                fontSize: 84,
                letterSpacing: "-0.02em",
                textShadow: `3px 3px 0 ${accent}, 6px 6px 0 var(--ink)`,
              }}
            >
              #{detail.rank.toLocaleString()}
            </p>
            <p className="mono uppercase text-[10px] tracking-[0.14em] text-muted mt-3">
              {detail.totalEntries > 0
                ? `of ${detail.totalEntries.toLocaleString()} · top ${Math.max(1, Math.round((detail.rank / detail.totalEntries) * 100))}%`
                : `placed`}
            </p>
          </div>
          {isPaid && (
            <div className="relative mt-5 pt-5 border-t border-border-subtle/60 text-center">
              <p
                className="mono uppercase text-[10px] tracking-[0.14em]"
                style={{ color: accent }}
              >
                You earned
              </p>
              <p
                className="font-display tab leading-none mt-2"
                style={{
                  fontSize: 44,
                  color: accent,
                  letterSpacing: "-0.01em",
                }}
              >
                {formatCurrency(detail.amountUsdc)}
              </p>
              <p className="mono text-[10px] text-muted tracking-[0.06em] mt-2">
                Sent to {shortenAddress(detail.walletAddress)}
              </p>
              {detail.txHash && (
                <a
                  href={txExplorerUrl(detail.txHash)}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-block text-[11px] hover:opacity-80 transition-opacity mt-1.5"
                  style={{ color: accent }}
                >
                  View tx ↗
                </a>
              )}
            </div>
          )}
        </div>

        {/* How it breaks down */}
        <div className="px-5 py-4 border-b border-border-subtle space-y-2 text-sm">
          <p className="eyebrow text-[10px] mb-2">How it breaks down</p>
          <Row
            label={`Pool accrued (${detail.phase} ${(stagePct * 100).toFixed(0)}%)`}
            value="see leaderboard"
          />
          <Row
            label="Top paid this stage"
            value={detail.placesPaid > 0 ? `Top ${detail.placesPaid.toLocaleString()}` : "—"}
          />
          <Row
            label="You're ranked"
            value={`#${detail.rank.toLocaleString()}`}
          />
          {!isPaid && (
            <p className="text-muted text-xs leading-relaxed pt-2">
              Top {detail.placesPaid.toLocaleString()} paid this stage. $1 minimum
              floor was respected.
              {detail.phase === "group" && " Final stage pays 90% — keep going."}
            </p>
          )}
          {isPaid && (
            <div className="pt-2 border-t border-border-subtle/40 flex items-baseline justify-between">
              <span className="text-text-primary text-sm font-semibold">Your share</span>
              <span className="serif tab text-text-primary text-sm">
                {formatCurrency(detail.amountUsdc)}
              </span>
            </div>
          )}
        </div>

        </div>

        {/* Sticky footer — action buttons stay reachable even when
            the body is scrollable. shrink-0 + the border-t isolates
            them visually from the scrolled content above. min-w-0
            on each Link lets the button truncate inside its half;
            without it the flex child refuses to shrink below its
            content and the row overflows the modal. */}
        <div className="px-5 py-4 flex items-center gap-3 shrink-0 border-t border-border-subtle bg-card">
          <Link href="/rules#payouts" onClick={onClose} className="flex-1 min-w-0">
            <Button variant="outline" className="w-full" size="sm">How payouts work ↗</Button>
          </Link>
          {detail.compId && (
            <Link
              href={`/leaderboard?compId=${detail.compId}`}
              onClick={onClose}
              className="flex-1 min-w-0"
            >
              <Button className="w-full" size="sm">View leaderboard →</Button>
            </Link>
          )}
        </div>
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-text-secondary text-xs">{label}</span>
      <span className="mono tab text-text-primary text-xs">{value}</span>
    </div>
  )
}
