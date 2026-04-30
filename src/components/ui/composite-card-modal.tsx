"use client"

import { useState, useEffect, useCallback } from "react"
import { motion, AnimatePresence, type PanInfo } from "framer-motion"
import { ChevronLeft, ChevronRight, Minus } from "lucide-react"
import Link from "next/link"
import { type Player, type PlayerCard, RANK_LABELS, RANK_COLORS, getStatDisplay } from "@/types"
import { PlayerCardComponent } from "./player-card"
import { cn } from "@/lib/utils"
import { getPlayerMeta } from "@/data/player-meta"
import { getBio, isBioCurated } from "@/data/player-bios"
// fetchListings was the whole-market fetch + filter we used in the
// pre-PR1 transactional modal. The new /api/floor-stats endpoint
// returns just-this-player's floor plus a 24h trade comparison in
// one focused query — much lighter for the modal use case.
interface FloorStats {
  floor: number | null
  listingCount: number
  h24: { trades: number; avgPrice: number; deltaPct: number | null } | null
}

/**
 * 4-slide read-only composite modal.
 *
 *   0 Face   — full card, identity line, framed by the modal-level slab
 *   1 Bio    — bio narration + age/height/foot/kit + floor price + a
 *              single "Trade on marketplace" deep-link
 *   2 Stats  — numeric key stats + totals + captain projection +
 *              per-card-instance ledger stamps (Captained / MOTM / Best round /
 *              Knockouts badge)
 *   3 Log    — per-fixture match log table
 *
 * The modal is the slab — header (TEAMFOOTY · CERTIFIED) and footer
 * (Series 1 · WC26 · Rank #N) persist across slide changes; only the
 * inner content swaps. Transactional flows (list, buy, offer, barter)
 * live in /marketplace; this modal is purely an "inspect this card"
 * surface. Notification deep-links for transactional events route
 * straight to /marketplace and skip the modal entirely (see
 * notification-bell TRANSACTIONAL_TYPES).
 */
const SLIDES = ["face", "bio", "stats", "log"] as const
type SlideKey = (typeof SLIDES)[number]

interface CompositeCardModalProps {
  card: PlayerCard
  onClose: () => void
  /** No-op for v0 — kept on the prop signature so existing call sites
   *  (dashboard, profile) don't have to change. The modal no longer
   *  performs actions, so there's nothing for the parent to refresh. */
  onAction?: () => void
  initialSlide?: SlideKey
}

// Per-fixture match log event — backs the dedicated Log slide. Sourced
// from /api/match-log (which reads `match_scores` populated by the
// scoring pipeline). Empty array pre-tournament; one row per fixture
// the player's team played, ordered newest-matchday first.
interface MatchLogEvent {
  matchId: string
  matchday: number
  opponentTla: string | null
  opponentName: string | null
  goals: number
  assists: number
  minutesPlayed: number
  cleanSheet: boolean
  manOfTheMatch: boolean
  yellowCards: number
  redCards: number
  totalPoints: number
  chancesCreated: number
  keyPasses: number
  passCompletionPct: number | null
  saves: number
  goalsConceded: number
  tacklesWon: number
  interceptions: number
  blocks: number
  clearances: number
  rating: number
}

// Stage label per matchday number. Group: MD1-3. Knockouts: 4=R32,
// 5=R16, 6=QF, 7=SF, 8=F. Mirrors the scoring pipeline's mapping in
// `classifyMatchday` so the visual label tracks the underlying stage.
function matchdayLabel(md: number): string {
  switch (md) {
    case 4: return "R32"
    case 5: return "R16"
    case 6: return "QF"
    case 7: return "SF"
    case 8: return "F"
    default: return `MD${md}`
  }
}

// Format a fantasy-points value for display. Floats accumulate over a
// reduce — 9 fixtures of 3.2 each becomes 28.799999999999997 — so we
// always round to 1 decimal first. Integers render without a trailing
// ".0" so a whole-points total reads "34" rather than "34.0".
function formatPoints(n: number): string {
  const rounded = Math.round(n * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

// Tiny in-bar event icons for the Match Log slide. Drawn as inline
// SVG (not emoji) so rendering stays consistent across iOS / Android
// / desktop and respects the dark theme without colourful emoji
// blocks fighting the rank palette.
//
// Football (goal): outer circle + central pentagon + five short
// strokes radiating from the pentagon's vertices, suggesting the
// classic black-and-white panel pattern. Reads as "football" rather
// than "circle with a cross."
//
// Boot (assist): side-profile cleat. Heel curling up at the back,
// toe pointing forward, three studs along the sole. The silhouette
// is intentionally chunky — at small sizes the silhouette sells the
// "boot" read more than internal detail does.

function FootballIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="0.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="7" cy="7" r="5.6" />
      {/* Central pentagon (filled) */}
      <path d="M 7 4.4 L 9.1 6 L 8.3 8.5 L 5.7 8.5 L 4.9 6 Z" fill="currentColor" stroke="none" />
      {/* Vertex extensions — short strokes hinting at the panel pattern */}
      <line x1="7" y1="4.4" x2="7" y2="1.8" />
      <line x1="9.1" y1="6" x2="11.6" y2="5.2" />
      <line x1="4.9" y1="6" x2="2.4" y2="5.2" />
      <line x1="5.7" y1="8.5" x2="4.7" y2="11.7" />
      <line x1="8.3" y1="8.5" x2="9.3" y2="11.7" />
    </svg>
  )
}

function BootIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 14 14" fill="currentColor" stroke="currentColor" strokeWidth="0.4" strokeLinejoin="round" aria-hidden>
      {/* Boot silhouette: heel back-left rising, toe forward-right.
          Single path so the shape reads as one solid mark even at
          tiny sizes. */}
      <path d="M 1.4 10.2 Q 1.2 9 2 8.6 L 3.4 8.4 L 4.2 4.5 Q 4.4 3.5 5.4 3.5 L 6.4 3.5 Q 7.4 3.5 7.4 4.6 L 7.4 8 L 11.6 8 Q 13 8 13 9.3 L 13 10.4 Q 13 11.4 11.8 11.4 L 2.6 11.4 Q 1.5 11.4 1.4 10.2 Z" />
      {/* Studs along the sole */}
      <rect x="3.4" y="11.4" width="0.9" height="1.2" rx="0.2" stroke="none" />
      <rect x="6.4" y="11.4" width="0.9" height="1.2" rx="0.2" stroke="none" />
      <rect x="9.4" y="11.4" width="0.9" height="1.2" rx="0.2" stroke="none" />
    </svg>
  )
}

// Rank accent as a CSS-var name. Lets inline styles opacity-blend
// without fighting Tailwind JIT's dynamic-class detection.
function rankVarName(rank: PlayerCard["player"]["rank"]): string {
  return ({
    "world-class": "--rank-worldclass",
    "elite": "--rank-elite",
    "first-team": "--rank-firstteam",
    "squad-player": "--rank-squad",
  } as const)[rank]
}

// Compact header band — rating · name · pos/rank. Renders on the bio,
// stats, and log slides so the viewer keeps player identity without
// repeating the full card artwork (which lives only on slide 1).
function HeaderBand({ card }: { card: PlayerCard }) {
  const { player } = card
  const rank = RANK_COLORS[player.rank]
  return (
    <div className="flex items-center gap-3 pb-2.5 border-b border-card-border/60">
      <div className={cn("serif tab text-3xl leading-none font-normal", rank.text)}>
        {player.rating}
      </div>
      <div className="w-px h-7 bg-card-border" />
      <div className="flex-1 min-w-0">
        <p className="text-foreground text-base font-semibold truncate">{player.name}</p>
        <p className="mono text-[10px] text-muted tracking-widest uppercase mt-0.5">
          {player.position} · <span className={rank.text}>{RANK_LABELS[player.rank]}</span>
        </p>
      </div>
    </div>
  )
}

// Age / Height / Foot (+ kit if known) editorial meta strip. Opt-in on
// player meta — absent entries render nothing.
function FaceMetaStrip({ card }: { card: PlayerCard }) {
  const meta = getPlayerMeta(card.player)
  const items = [
    { l: "AGE",    v: String(meta.age) },
    { l: "HEIGHT", v: meta.height },
    { l: "FOOT",   v: meta.foot },
    ...(meta.kit != null ? [{ l: "KIT", v: `#${meta.kit}` }] : []),
  ]
  return (
    <div className="bg-background rounded-lg px-4 py-2.5 flex justify-between">
      {items.map((m) => (
        <div key={m.l} className="text-center">
          <p className="mono text-[9px] text-muted tracking-widest">{m.l}</p>
          <p className="tab text-foreground font-semibold text-sm mt-0.5">{m.v}</p>
        </div>
      ))}
    </div>
  )
}

// Position-aware season stats, aggregated from real per-fixture rows
// returned by /api/match-log. Pre-tournament (no events) we render a
// dash for each row rather than fabricating numbers — honest about
// the gap. Once a single fixture has been scored, the totals start
// counting up automatically.
function getKeyStats(player: Player, events: MatchLogEvent[]): { label: string; value: string | number }[] {
  const played = events.filter((e) => e.minutesPlayed > 0)
  const hasData = played.length > 0
  const dash = "—" as const
  const sum = (pick: (e: MatchLogEvent) => number) => played.reduce((s, e) => s + pick(e), 0)
  const avg = (pick: (e: MatchLogEvent) => number | null) => {
    const vals = played.map(pick).filter((v): v is number => v != null)
    if (vals.length === 0) return null
    return vals.reduce((s, v) => s + v, 0) / vals.length
  }

  switch (player.position) {
    case "FWD":
      return [
        { label: "Goals",           value: hasData ? sum((e) => e.goals)           : dash },
        { label: "Assists",         value: hasData ? sum((e) => e.assists)         : dash },
        { label: "Chances created", value: hasData ? sum((e) => e.chancesCreated)  : dash },
      ]
    case "MID": {
      const passPct = avg((e) => e.passCompletionPct)
      return [
        { label: "Assists",         value: hasData ? sum((e) => e.assists)         : dash },
        { label: "Chances created", value: hasData ? sum((e) => e.chancesCreated)  : dash },
        { label: "Pass completion", value: passPct == null ? dash : `${Math.round(passPct)}%` },
      ]
    }
    case "DEF":
      return [
        { label: "Clean sheets",      value: hasData ? played.filter((e) => e.cleanSheet).length : dash },
        { label: "Defensive actions", value: hasData ? sum((e) => e.tacklesWon + e.interceptions + e.blocks + e.clearances) : dash },
        { label: "Goals + Assists",   value: hasData ? sum((e) => e.goals + e.assists) : dash },
      ]
    case "GK":
      return [
        { label: "Clean sheets",   value: hasData ? played.filter((e) => e.cleanSheet).length : dash },
        { label: "Saves",          value: hasData ? sum((e) => e.saves)         : dash },
        { label: "Goals conceded", value: hasData ? sum((e) => e.goalsConceded) : dash },
      ]
  }
}

// Per-card narrative stamps, sourced from the persistent ledger columns
// on `player_cards` (migration 038). Empty pre-tournament; the scoring
// pipeline writes them as matches finish.
interface CardStamps {
  captained: number
  captainBonus: number
  motm: number
  bestRound: number | null
  bestRoundOpponent: string | null
  qualifiedToKnockouts: boolean
}

function getCardStamps(card: PlayerCard): CardStamps {
  return {
    captained: card.captainedCount ?? 0,
    captainBonus: card.captainBonusPoints == null ? 0 : Number(card.captainBonusPoints),
    motm: card.motmCount ?? 0,
    bestRound: card.bestRoundPoints == null ? null : Number(card.bestRoundPoints),
    bestRoundOpponent: card.bestRoundOpponent ?? null,
    qualifiedToKnockouts: !!card.qualifiedToKnockoutsAt,
  }
}

// ---------------- Slide 1: Face ----------------
// Just the card + identity line. The slab framing (header + footer)
// lives at the modal level and persists across all slides; this slide
// content only needs to render the card itself, not its frame.

function FaceSlide({ card }: { card: PlayerCard }) {
  const { player } = card
  const rank = RANK_COLORS[player.rank]
  return (
    <div className="flex flex-col items-center gap-2">
      <PlayerCardComponent player={player} card={card} size="xl" tiltable />
      <div className="text-center">
        <h3 className="text-foreground font-semibold text-base leading-tight">{player.name}</h3>
        <p className="mono text-[10px] text-muted tracking-widest uppercase mt-0.5">
          {player.position} · {player.nationality} · <span className={rank.text}>{RANK_LABELS[player.rank]}</span>
        </p>
      </div>
    </div>
  )
}

// ---------------- Slide 2: Bio + meta + floor ----------------
// Bio narration → age/height/foot/kit strip → divider → floor price
// (+ deep-link to /marketplace where transactions actually happen).
// The single "Trade on marketplace" button replaces the inline list /
// buy / offer / barter UI we used to render here.
//
// Pack-provenance chip (OPENED PACK #N for the first 100 packs) sits
// just above the floor row — it's a card-instance trait that pairs
// naturally with the value summary.

function BioSlide({
  card, stats, loading,
}: {
  card: PlayerCard
  stats: FloorStats | null
  loading: boolean
}) {
  const { player } = card
  const rank = RANK_COLORS[player.rank]
  const bio = getBio(player)
  const curated = isBioCurated(player.id)
  const showPackChip = card.packOrdinal != null && card.packOrdinal <= 100

  return (
    <div className="space-y-3">
      <HeaderBand card={card} />

      <div className="bg-background rounded-md p-3.5">
        <p className={cn("mono text-[10px] tracking-widest uppercase font-semibold opacity-80 mb-2", rank.text)}>
          About
        </p>
        <p className={cn("text-sm leading-relaxed", curated ? "text-foreground/90" : "text-foreground/65")}>
          {bio}
        </p>
      </div>

      <FaceMetaStrip card={card} />

      {showPackChip && (
        <div className="flex justify-center">
          <span
            className={cn(
              "mono text-[9px] tracking-widest uppercase font-semibold px-2 py-1 rounded",
              rank.text,
            )}
            style={{ background: "color-mix(in srgb, currentColor 10%, transparent)" }}
            title="This card came from one of the first 100 packs ever opened on TeamFooty."
          >
            Opened pack #{card.packOrdinal}
          </span>
        </div>
      )}

      {/* Floor + 24h delta + deep-link. The 24h % is floor vs. the
          average trade price over the last 24 hours — a "where the
          market just cleared" signal, not a snapshot of yesterday's
          floor. Hidden when no trades have settled in the window
          (showing 0% would imply no change; absence = no signal).
          Single Trade CTA deep-links into /marketplace; transactional
          UI used to be inline here, but the modal's now inspect-only. */}
      <div className="bg-background rounded-md px-4 py-3 flex items-center justify-between">
        <div className="min-w-0">
          <p className="mono text-[10px] text-muted tracking-widest uppercase">Floor price</p>
          {loading ? (
            <p className="serif tab text-2xl text-muted/50 mt-0.5">—</p>
          ) : stats?.floor != null ? (
            <div className="flex items-baseline gap-1 mt-0.5">
              <span className="serif text-base text-muted">$</span>
              <span className="serif tab text-2xl leading-none text-foreground">
                {stats.floor.toFixed(2)}
              </span>
              {stats.h24?.deltaPct != null && (
                <span
                  className={cn(
                    "mono tab text-[10px] font-bold tracking-wide ml-2",
                    stats.h24.deltaPct >= 0 ? "text-emerald-400" : "text-rose-400",
                  )}
                  title={`Floor vs. average trade price over the last 24 hours (${stats.h24.trades} trade${stats.h24.trades === 1 ? "" : "s"} · avg $${stats.h24.avgPrice.toFixed(2)})`}
                >
                  {stats.h24.deltaPct >= 0 ? "+" : ""}{stats.h24.deltaPct}%
                </span>
              )}
              <span className="mono text-[9px] text-muted/70 tracking-wider ml-2">
                {stats.listingCount} active
              </span>
            </div>
          ) : (
            <p className="serif tab text-xl text-muted/50 mt-0.5">No listings</p>
          )}
        </div>
        <Link
          href={`/marketplace?q=${encodeURIComponent(player.shortName)}`}
          className="shrink-0 px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:bg-brand-emphasis transition-colors"
        >
          Trade
        </Link>
      </div>
    </div>
  )
}

// ---------------- Slide 3: Key stats + ledger ----------------
// Numeric season stats (position-aware, aggregated from real fixtures),
// total / last-round + captain projection, and the per-card-instance
// "This card" ledger stamps. Attribute radar removed — the bottom
// stat band on the FIFA card itself already carries the 6 attribute
// values; no need for a second visualization.

function StatsSlide({
  card, events,
}: {
  card: PlayerCard
  events: MatchLogEvent[]
}) {
  const { player } = card
  const rank = RANK_COLORS[player.rank]
  const rankVar = rankVarName(player.rank)
  const keyStats = getKeyStats(player, events)
  const played = events.filter((e) => e.minutesPlayed > 0)
  const totalPoints = played.reduce((s, e) => s + e.totalPoints, 0)
  const lastRound = played[0]?.totalPoints ?? 0
  const captainProjection = lastRound > 0 ? lastRound * 0.5 : null
  const stamps = getCardStamps(card)

  return (
    <div className="space-y-3">
      <HeaderBand card={card} />

      <div className="bg-background rounded-md p-3.5 space-y-3">
        <p className={cn("mono text-[10px] tracking-widest uppercase font-semibold opacity-80", rank.text)}>
          Key stats · season
        </p>
        <div className="space-y-2.5">
          {keyStats.map((s) => (
            <div key={s.label} className="flex items-baseline gap-2">
              <span className="text-foreground/85 text-sm">{s.label}</span>
              <span className="flex-1 border-b border-dotted border-card-border -translate-y-[3px]" />
              <span className={cn("serif tab text-2xl leading-none", rank.text)}>{s.value}</span>
            </div>
          ))}
        </div>

        <div
          className="h-px"
          style={{
            background: `linear-gradient(90deg, transparent 0%, var(${rankVar}) 50%, transparent 100%)`,
            opacity: 0.35,
          }}
        />

        <div className="flex items-baseline justify-between">
          <div>
            <p className="mono text-[10px] text-muted tracking-widest uppercase">Total points</p>
            <p className="serif tab text-3xl leading-none text-foreground mt-1">{formatPoints(totalPoints)}</p>
          </div>
          <div className="text-right">
            <p className="mono text-[10px] text-muted tracking-widest uppercase">Last round</p>
            <p className={cn("serif tab text-3xl leading-none mt-1", rank.text)}>+{formatPoints(lastRound)}</p>
          </div>
        </div>

        {captainProjection != null && (
          <p className="mono text-[10px] text-muted/80 tracking-widest uppercase text-center">
            If captained last round:
            <span className={cn("ml-1.5 tab font-semibold", rank.text)}>
              +{captainProjection.toFixed(1)} pts
            </span>
            <span className="text-muted/60 ml-1.5">(×1.5)</span>
          </p>
        )}
      </div>

      {/* This card — per-instance ledger (TeamFooty signature).
          Captain picks, MOTM awards, best single-round earned while
          this owner held the card. Empty pre-tournament; the
          scoring pipeline writes these columns starting Matchday 1
          (see migration 038). */}
      <div className="bg-background rounded-md p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <p className={cn("mono text-[10px] tracking-widest uppercase font-semibold opacity-80", rank.text)}>
            This card
          </p>
          {stamps.qualifiedToKnockouts && (
            <span
              className={cn("mono text-[9px] tracking-widest uppercase font-semibold px-1.5 py-0.5 rounded", rank.text)}
              style={{ background: "color-mix(in srgb, currentColor 12%, transparent)" }}
              title="This card was held when its team qualified for the knockouts."
            >
              Knockouts
            </span>
          )}
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-foreground/85 text-sm">Captained</span>
          <span className={cn("serif tab text-xl leading-none", stamps.captained > 0 ? rank.text : "text-muted/50")}>
            × {stamps.captained}
          </span>
        </div>
        {stamps.captainBonus > 0 && (
          <div className="flex items-baseline justify-between">
            <span className="text-foreground/65 text-xs">Captain bonus</span>
            <span className={cn("mono tab text-[12px] leading-none", rank.text)}>
              +{stamps.captainBonus.toFixed(1)} pts
            </span>
          </div>
        )}
        <div className="flex items-baseline justify-between">
          <span className="text-foreground/85 text-sm">Man of the Match</span>
          <span className={cn("serif tab text-xl leading-none", stamps.motm > 0 ? rank.text : "text-muted/50")}>
            × {stamps.motm}
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-foreground/85 text-sm">Best round</span>
          {stamps.bestRound != null ? (
            <span className={cn("serif tab text-xl leading-none", rank.text)}>
              +{stamps.bestRound}
              {stamps.bestRoundOpponent && (
                <span className="mono text-[10px] text-muted/70 tracking-widest uppercase ml-1.5">
                  vs {stamps.bestRoundOpponent}
                </span>
              )}
            </span>
          ) : (
            <span className="serif tab text-xl leading-none text-muted/50">—</span>
          )}
        </div>
      </div>
    </div>
  )
}

// ---------------- Slide 4: Match log (bar chart) ----------------
// Vertical-stack horizontal bars, latest matchday at the top. Each row
// is a fixture: matchday label · opponent TLA · bar (width ∝ points)
// with the points value laid over the right end. MOTM gets a small
// star marker. Replaces the dense table from PR 1 — same data, more
// scannable visualisation. Sorare-style.
//
// Bar width = points / maxPts of the player's best fixture in this
// log, with a 4% floor so even 0-pt rows render a visible sliver.
// Bar tint = rank colour, with stronger opacity for high-scoring
// rows so the "performer" matches read as more saturated without
// adding a second colour scale.

function MatchLogSlide({
  card, events, loading,
}: {
  card: PlayerCard
  events: MatchLogEvent[]
  loading: boolean
}) {
  const { player } = card
  const rank = RANK_COLORS[player.rank]
  const rankVar = rankVarName(player.rank)
  const played = events.filter((e) => e.minutesPlayed > 0)
  const totalPts = played.reduce((s, e) => s + e.totalPoints, 0)
  const avgPts = played.length > 0 ? totalPts / played.length : 0
  // Bar scale — anchor to the best single-fixture in the log so the
  // top performer fills the bar. Below 1pt we floor to 1 so a single
  // 0-pt row doesn't divide-by-zero.
  const maxPts = Math.max(1, ...played.map((e) => Math.abs(e.totalPoints)))

  return (
    <div className="space-y-3">
      <HeaderBand card={card} />

      <div className="grid grid-cols-3 border border-card-border bg-background">
        {[
          { l: "Matches",   v: String(played.length),                                accent: false },
          { l: "Total pts", v: played.length > 0 ? formatPoints(totalPts) : "—",    accent: true  },
          { l: "Avg pts",   v: played.length > 0 ? formatPoints(avgPts) : "—",       accent: false },
        ].map((c, i) => (
          <div
            key={c.l}
            className="px-2 py-2.5 text-center"
            style={{ borderRight: i < 2 ? "1px solid var(--border-subtle)" : "none" }}
          >
            <div className="mono uppercase text-[9px] text-muted tracking-[0.14em]">{c.l}</div>
            <div className={cn("serif tab text-[20px] leading-none mt-1", c.accent ? rank.text : "text-foreground")}>
              {c.v}
            </div>
          </div>
        ))}
      </div>

      {played.length === 0 ? (
        <div className="bg-background border border-card-border px-4 py-8 text-center">
          <p className="text-muted text-sm">
            {loading ? "Loading match log…" : "No matches played yet."}
          </p>
          <p className="mono text-[9px] text-muted/70 tracking-widest uppercase mt-2">
            Updates after each fixture
          </p>
        </div>
      ) : (
        <div className="bg-background border border-card-border p-2 space-y-1">
          {played.map((e) => {
            // Width 4–100% — 4% floor so 0-pt fixtures still render a
            // visible sliver. Opacity reflects the points value
            // relative to the player's best in this log; high-scoring
            // rows get full saturation, modest rows fade back.
            const ratio = Math.abs(e.totalPoints) / maxPts
            const widthPct = Math.max(4, ratio * 100)
            const fill = e.totalPoints < 0 ? "#f43f5e" : `var(${rankVar})`
            const opacity = e.totalPoints < 0
              ? 0.85
              : Math.max(0.35, 0.4 + ratio * 0.6)
            const isHighlight = e.rating >= 8
            return (
              <div
                key={e.matchId}
                className="flex items-center gap-2 px-1.5 py-1 rounded-sm"
                style={{
                  background: "color-mix(in srgb, var(--surface-elevated) 60%, transparent)",
                }}
              >
                {/* Matchday + opponent */}
                <div className="flex flex-col w-14 shrink-0">
                  <span className="mono text-[10px] text-foreground/85 font-bold tracking-[0.06em]">
                    {matchdayLabel(e.matchday)}
                  </span>
                  <span className="mono uppercase text-[9px] text-muted/80 tracking-[0.08em] truncate">
                    {e.opponentTla ? `vs ${e.opponentTla}` : "—"}
                  </span>
                </div>
                {/* Bar + events row + points overlay. Events sit at the
                    bar's leading edge: MOTM star, goals (icon + count
                    when > 1), assists (A + count when > 1), then a
                    yellow / red card swatch. Sorare-style, scaled for
                    our horizontal-bar layout — when the bar is narrow,
                    the events row reads against the dimmer empty bar
                    track behind the fill. */}
                <div className="flex-1 relative h-7 rounded-sm overflow-hidden bg-card/40">
                  <div
                    className="absolute inset-y-0 left-0 rounded-sm transition-all"
                    style={{
                      width: `${widthPct}%`,
                      background: fill,
                      opacity,
                    }}
                  />
                  <div className="absolute left-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5 leading-none">
                    {e.manOfTheMatch && (
                      <span
                        className="text-[11px] text-foreground"
                        title="Man of the Match"
                        aria-label="Man of the Match"
                      >★</span>
                    )}
                    {e.goals > 0 && (
                      <span className="relative inline-flex text-foreground" title={`${e.goals} goal${e.goals === 1 ? "" : "s"}`}>
                        <FootballIcon />
                        {e.goals > 1 && (
                          <span className="absolute -top-1.5 -right-1 mono text-[9px] font-bold leading-none text-foreground">
                            {e.goals}
                          </span>
                        )}
                      </span>
                    )}
                    {e.assists > 0 && (
                      <span className="relative inline-flex text-foreground" title={`${e.assists} assist${e.assists === 1 ? "" : "s"}`}>
                        <BootIcon />
                        {e.assists > 1 && (
                          <span className="absolute -top-1.5 -right-1 mono text-[9px] font-bold leading-none text-foreground">
                            {e.assists}
                          </span>
                        )}
                      </span>
                    )}
                    {e.yellowCards > 0 && (
                      <span className="block w-[3px] h-3 bg-yellow-400 rounded-[1px]" title="Yellow card" aria-label="Yellow card" />
                    )}
                    {e.redCards > 0 && (
                      <span className="block w-[3px] h-3 bg-red-500 rounded-[1px]" title="Red card" aria-label="Red card" />
                    )}
                  </div>
                  <span
                    className={cn(
                      "absolute right-2 top-1/2 -translate-y-1/2 serif tab text-[13px] font-bold",
                      isHighlight ? rank.text : "text-foreground",
                    )}
                    title={`${e.goals}G · ${e.assists}A · rating ${e.rating.toFixed(1)}`}
                  >
                    {formatPoints(e.totalPoints)}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------------- Main: CompositeCardModal ----------------

export function CompositeCardModal({ card, onClose, initialSlide = "face" }: CompositeCardModalProps) {
  const player = card.player
  const rank = RANK_COLORS[player.rank]
  const rankVar = rankVarName(player.rank)
  const rank_ = card.mintNumber > 0 ? card.mintNumber : null

  // --- slide navigation ---
  const [[slideIdx, direction], setSlide] = useState<[number, number]>([
    Math.max(0, SLIDES.indexOf(initialSlide)),
    0,
  ])
  const paginate = useCallback((delta: 1 | -1) => {
    setSlide(([i]) => {
      const next = Math.max(0, Math.min(SLIDES.length - 1, i + delta))
      return [next, next > i ? 1 : -1]
    })
  }, [])
  const goto = useCallback((i: number) => {
    setSlide(([prev]) => [i, i > prev ? 1 : -1])
  }, [])

  // Keyboard: Escape closes, arrows paginate.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
      else if (e.key === "ArrowLeft") paginate(-1)
      else if (e.key === "ArrowRight") paginate(1)
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [onClose, paginate])

  // --- data fetch (floor + match log only) ---
  // The modal no longer touches offers / barters / listings beyond the
  // floor read. All transactional fetches were dropped with the
  // Market+Barter slides in PR 1; PR 2 swapped the whole-market
  // fetchListings call for a focused /api/floor-stats endpoint that
  // returns just-this-player's floor + 24h trade comparison.
  const [floorStats, setFloorStats] = useState<FloorStats | null>(null)
  const [matchLog, setMatchLog] = useState<MatchLogEvent[]>([])
  const [loadingData, setLoadingData] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const matchLogPromise = fetch(`/api/match-log?playerId=${encodeURIComponent(card.playerId)}`)
        .then((r) => r.json())
        .then((d: { matches?: MatchLogEvent[] }) => Array.isArray(d?.matches) ? d.matches : [])
        .catch(() => [] as MatchLogEvent[])
      const floorPromise = fetch(`/api/floor-stats?playerId=${encodeURIComponent(card.playerId)}`)
        .then((r) => r.json())
        .then((d: FloorStats) => d)
        .catch(() => ({ floor: null, listingCount: 0, h24: null } as FloorStats))
      const [stats, log] = await Promise.all([floorPromise, matchLogPromise])
      if (cancelled) return
      setFloorStats(stats)
      setMatchLog(log)
      setLoadingData(false)
    })()
    return () => { cancelled = true }
  }, [card.playerId])

  // --- render ---

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-3"
      onClick={onClose}
    >
      {/* Slide nav arrows — anchored to the viewport at the modal's
          vertical centre, OUTSIDE the modal canvas. No circle / no
          background — just the glyph itself, sized big enough to
          read as a tap target without competing with the slide
          content underneath. On desktop they sit in the dim
          backdrop ~24px from the modal edge; on mobile they hug the
          viewport edges and overlap minimally with the modal's
          rounded corners. stopPropagation prevents the backdrop's
          onClose from firing when an arrow is tapped. */}
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); paginate(-1) }}
        disabled={slideIdx === 0}
        aria-label="Previous slide"
        className={cn(
          "fixed left-1 md:left-6 top-1/2 -translate-y-1/2 z-[60] p-2 transition-colors",
          slideIdx === 0
            ? "text-foreground/20 cursor-not-allowed"
            : "text-foreground/85 hover:text-foreground",
        )}
      >
        <ChevronLeft className="w-8 h-8 md:w-10 md:h-10" strokeWidth={2.4} />
      </button>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); paginate(1) }}
        disabled={slideIdx === SLIDES.length - 1}
        aria-label="Next slide"
        className={cn(
          "fixed right-1 md:right-6 top-1/2 -translate-y-1/2 z-[60] p-2 transition-colors",
          slideIdx === SLIDES.length - 1
            ? "text-foreground/20 cursor-not-allowed"
            : "text-foreground/85 hover:text-foreground",
        )}
      >
        <ChevronRight className="w-8 h-8 md:w-10 md:h-10" strokeWidth={2.4} />
      </button>

      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${player.shortName} card`}
        // Phone-ish dimensions; same canvas size across slides so swap
        // doesn't reflow. Slab framing styling is here at the modal
        // level so the header / footer cert bands persist while only
        // the inner content swaps on slide change. Solid bg-card so
        // the modal doesn't show the page through it — earlier
        // transparency washed the card colours out.
        style={{
          width: "min(420px, calc(100vw - 24px))",
          height: "min(560px, calc(100vh - 48px))",
          border: `1px solid color-mix(in srgb, var(${rankVar}) 28%, transparent)`,
          boxShadow: `0 12px 32px -12px color-mix(in srgb, var(${rankVar}) 60%, transparent)`,
        }}
        className="bg-card rounded-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top nav row: dot indicators centered, close glyph at right.
            "—" reads as minimize per the user's spec — physical-app-style
            metaphor. The 1/N counter from the prior design is dropped;
            the dot row already carries position state. */}
        <div className="flex items-center justify-between px-4 pt-3 pb-2 shrink-0">
          {/* Left spacer so the dot row stays visually centered. Width
              matches the close button on the right. */}
          <span className="w-7" aria-hidden />
          <div className="flex gap-1.5" role="tablist" aria-label="Card sections">
            {SLIDES.map((s, i) => (
              <button
                key={s}
                role="tab"
                aria-selected={i === slideIdx}
                aria-label={`${s} slide`}
                onClick={() => goto(i)}
                className={cn(
                  "h-1.5 rounded-full transition-all",
                  i === slideIdx ? "w-8 bg-primary" : "w-1.5 bg-muted/40 hover:bg-muted/60",
                )}
              />
            ))}
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-7 h-7 flex items-center justify-center rounded-md text-muted hover:text-foreground hover:bg-card-border/40 transition-colors"
          >
            <Minus className="w-4 h-4" strokeWidth={2.4} />
          </button>
        </div>

        {/* Slab header — TEAMFOOTY · CERTIFIED brand mark. Persistent
            across all slides; the slab frames the whole modal now,
            not just the Face slide. */}
        <div
          className="flex items-center justify-center px-4 py-1.5 shrink-0"
          style={{
            borderBottom: `1px solid color-mix(in srgb, var(${rankVar}) 22%, transparent)`,
            background: `color-mix(in srgb, var(${rankVar}) 7%, transparent)`,
          }}
        >
          <span
            className={cn("mono text-[9px] tracking-[0.22em] uppercase font-bold", rank.text)}
            title="Issued and registered by TeamFooty."
          >
            TeamFooty · Certified
          </span>
        </div>

        {/* Slide content area. Drag for horizontal swipe gestures;
            arrow buttons sit above as a discoverable affordance. The
            inner wrapper carries vertical scroll when content
            overflows the fixed canvas.

            The container sets a 3D perspective + preserve-3d so the
            child motion.div's rotateY reads as a card flip rather
            than a flat 2D rotation. backfaceVisibility hides the
            inverted "back" of the card mid-flip — we want the
            outgoing slide to disappear at 90deg, not show its
            mirror image. */}
        <div
          className="flex-1 overflow-hidden relative"
          style={{ perspective: "1200px", transformStyle: "preserve-3d" }}
        >
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={slideIdx}
              custom={direction}
              // Card-flip: outgoing slide rotates AWAY at 90deg, incoming
              // slide rotates IN from -90deg. With backfaceVisibility:hidden
              // the slide disappears at 90deg so we never see its mirror
              // image mid-rotation. Net read: a single card flipping
              // forward (or backward when paginating left).
              initial={{ rotateY: direction === 0 ? 0 : direction * 90, opacity: 0 }}
              animate={{ rotateY: 0, opacity: 1 }}
              exit={{ rotateY: -direction * 90, opacity: 0 }}
              transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
              drag="x"
              dragSnapToOrigin
              dragElastic={0.2}
              dragConstraints={{ left: 0, right: 0 }}
              onDragEnd={(_e, info: PanInfo) => {
                if (info.offset.x < -60 && slideIdx < SLIDES.length - 1) paginate(1)
                else if (info.offset.x > 60 && slideIdx > 0) paginate(-1)
              }}
              style={{
                touchAction: "pan-y",
                backfaceVisibility: "hidden",
                transformOrigin: "center center",
              }}
              className="h-full"
            >
              <div className="h-full overflow-y-auto px-4 py-2.5 overscroll-contain">
                {SLIDES[slideIdx] === "face" && <FaceSlide card={card} />}
                {SLIDES[slideIdx] === "bio" && (
                  <BioSlide card={card} stats={floorStats} loading={loadingData} />
                )}
                {SLIDES[slideIdx] === "stats" && <StatsSlide card={card} events={matchLog} />}
                {SLIDES[slideIdx] === "log" && (
                  <MatchLogSlide card={card} events={matchLog} loading={loadingData} />
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Slab footer — Series + dynamic Rank. Persistent across all
            slides. Series fixed; Rank shifts as earlier mints burn
            (currently uses the static mint number as a placeholder
            until burns can decrement earlier mints). */}
        <div
          className="flex items-center justify-between px-4 py-1.5 shrink-0"
          style={{
            borderTop: `1px solid color-mix(in srgb, var(${rankVar}) 22%, transparent)`,
          }}
        >
          <span className="mono text-[10px] text-muted/80 tracking-widest uppercase">
            Series 1 · WC26
          </span>
          {rank_ != null && (
            <span
              className={cn("mono tab text-[10px] tracking-widest uppercase font-semibold", rank.text)}
              title="Your rank in the surviving population. Shifts as earlier cards are burned."
            >
              Rank #{rank_}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
