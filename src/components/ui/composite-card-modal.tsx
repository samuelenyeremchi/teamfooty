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
import { fetchListings } from "@/lib/marketplace"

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
    <div className="flex flex-col items-center gap-3">
      <PlayerCardComponent player={player} card={card} size="xl" tiltable />
      <div className="text-center">
        <h3 className="text-foreground font-semibold text-base leading-tight">{player.name}</h3>
        <p className="mono text-[10px] text-muted tracking-widest uppercase mt-1">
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
  card, floorPrice, listingCount, loading,
}: {
  card: PlayerCard
  floorPrice: number | null
  listingCount: number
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

      {/* Floor + deep-link. Single CTA out to /marketplace — the
          transactional UI used to be inline here; lifting it to the
          marketplace surface keeps this modal an inspect-only object. */}
      <div className="bg-background rounded-md px-4 py-3 flex items-center justify-between">
        <div className="min-w-0">
          <p className="mono text-[10px] text-muted tracking-widest uppercase">Floor price</p>
          {loading ? (
            <p className="serif tab text-2xl text-muted/50 mt-0.5">—</p>
          ) : floorPrice != null ? (
            <div className="flex items-baseline gap-1 mt-0.5">
              <span className="serif text-base text-muted">$</span>
              <span className="serif tab text-2xl leading-none text-foreground">
                {floorPrice.toFixed(2)}
              </span>
              <span className="mono text-[9px] text-muted/70 tracking-wider ml-2">
                {listingCount} active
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
            <p className="serif tab text-3xl leading-none text-foreground mt-1">{totalPoints}</p>
          </div>
          <div className="text-right">
            <p className="mono text-[10px] text-muted tracking-widest uppercase">Last round</p>
            <p className={cn("serif tab text-3xl leading-none mt-1", rank.text)}>+{lastRound}</p>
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

// ---------------- Slide 4: Match log ----------------
// Per-fixture table — newest matchday first, filtered to fixtures the
// player actually played in. Rating column tints performances ≥ 8.0
// with the rank colour so "performer" matches stand out from average
// ones. Replaced with a horizontal-bar visualization in PR 2.

function MatchLogSlide({
  card, events, loading,
}: {
  card: PlayerCard
  events: MatchLogEvent[]
  loading: boolean
}) {
  const { player } = card
  const rank = RANK_COLORS[player.rank]
  const played = events.filter((e) => e.minutesPlayed > 0)
  const totalPts = played.reduce((s, e) => s + e.totalPoints, 0)
  const avgRating = played.length > 0
    ? played.reduce((s, e) => s + e.rating, 0) / played.length
    : 0

  return (
    <div className="space-y-3">
      <HeaderBand card={card} />

      <div className="grid grid-cols-3 border border-card-border bg-background">
        {[
          { l: "Matches",   v: String(played.length),                                accent: false },
          { l: "Total pts", v: played.length > 0 ? totalPts.toLocaleString() : "—", accent: true  },
          { l: "Avg rtg",   v: played.length > 0 ? avgRating.toFixed(1) : "—",      accent: false },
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
        <div className="bg-background border border-card-border">
          <div
            className="grid items-center px-3 py-2 gap-2 bg-surface-elevated border-b border-card-border"
            style={{ gridTemplateColumns: "44px 1fr 24px 24px 36px 36px" }}
          >
            {["MD", "Opp", "G", "A", "Rtg", "Pts"].map((h, i) => (
              <span
                key={h}
                className={cn("mono uppercase text-[9px] text-muted tracking-[0.14em] font-bold", i >= 2 && "text-right")}
                title={h === "Rtg" ? "Estimated rating — derived from goals, assists, clean sheets, MOTM and cards. Real provider rating lands when paid match-data API is wired." : undefined}
              >
                {h}
              </span>
            ))}
          </div>
          {played.map((e, i) => (
            <div
              key={e.matchId}
              className="grid items-center px-3 py-2 gap-2"
              style={{
                gridTemplateColumns: "44px 1fr 24px 24px 36px 36px",
                borderBottom: i < played.length - 1 ? "1px solid var(--border-subtle)" : "none",
              }}
            >
              <span className="mono text-[11px] text-text-secondary font-bold tracking-[0.06em]">
                {matchdayLabel(e.matchday)}
              </span>
              <span className="mono uppercase text-[10px] text-muted tracking-[0.1em] truncate">
                {e.opponentTla ? `vs ${e.opponentTla}` : "—"}
              </span>
              <span className="mono tab text-[11px] font-bold text-foreground text-right">{e.goals}</span>
              <span className="mono tab text-[11px] font-bold text-foreground text-right">{e.assists}</span>
              <span className={cn("serif tab text-[14px] text-right", e.rating >= 8 ? rank.text : "text-foreground")}>
                {e.rating.toFixed(1)}
              </span>
              <span className={cn("serif tab text-[14px] text-right", rank.text)}>
                {e.totalPoints}
              </span>
            </div>
          ))}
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
  // Market+Barter slides in PR 1.
  const [floorPrice, setFloorPrice] = useState<number | null>(null)
  const [listingCount, setListingCount] = useState(0)
  const [matchLog, setMatchLog] = useState<MatchLogEvent[]>([])
  const [loadingData, setLoadingData] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const matchLogPromise = fetch(`/api/match-log?playerId=${encodeURIComponent(card.playerId)}`)
        .then((r) => r.json())
        .then((d: { matches?: MatchLogEvent[] }) => Array.isArray(d?.matches) ? d.matches : [])
        .catch(() => [] as MatchLogEvent[])
      const [listingsRes, log] = await Promise.all([
        fetchListings(),
        matchLogPromise,
      ])
      if (cancelled) return
      const forPlayer = listingsRes.listings.filter((l) => l.playerId === card.playerId)
      setListingCount(forPlayer.length)
      setFloorPrice(forPlayer.length ? Math.min(...forPlayer.map((l) => l.price)) : null)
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
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${player.shortName} card`}
        // Phone-ish dimensions; same canvas size across slides so swap
        // doesn't reflow. Slab framing styling is here at the modal
        // level so the header / footer cert bands persist while only
        // the inner content swaps on slide change.
        style={{
          width: "min(420px, calc(100vw - 24px))",
          height: "min(620px, calc(100vh - 48px))",
          border: `1px solid color-mix(in srgb, var(${rankVar}) 28%, transparent)`,
          background: `color-mix(in srgb, var(${rankVar}) 4%, transparent), var(--card)`,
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
            overflows the fixed canvas. */}
        <div className="flex-1 overflow-hidden relative">
          <button
            type="button"
            onClick={() => paginate(-1)}
            disabled={slideIdx === 0}
            aria-label="Previous slide"
            className={cn(
              "absolute top-1/2 left-2 -translate-y-1/2 z-20 w-9 h-9 flex items-center justify-center rounded-full border border-border-soft bg-surface-base/80 backdrop-blur-sm transition-opacity",
              slideIdx === 0 ? "opacity-25 pointer-events-none" : "opacity-90 hover:opacity-100",
            )}
          >
            <ChevronLeft className="w-4 h-4 text-foreground" strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={() => paginate(1)}
            disabled={slideIdx === SLIDES.length - 1}
            aria-label="Next slide"
            className={cn(
              "absolute top-1/2 right-2 -translate-y-1/2 z-20 w-9 h-9 flex items-center justify-center rounded-full border border-border-soft bg-surface-base/80 backdrop-blur-sm transition-opacity",
              slideIdx === SLIDES.length - 1 ? "opacity-25 pointer-events-none" : "opacity-90 hover:opacity-100",
            )}
          >
            <ChevronRight className="w-4 h-4 text-foreground" strokeWidth={2} />
          </button>

          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={slideIdx}
              custom={direction}
              initial={{ x: direction === 0 ? 0 : direction * 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -direction * 40, opacity: 0 }}
              transition={{ duration: 0.18 }}
              drag="x"
              dragSnapToOrigin
              dragElastic={0.2}
              dragConstraints={{ left: 0, right: 0 }}
              onDragEnd={(_e, info: PanInfo) => {
                if (info.offset.x < -60 && slideIdx < SLIDES.length - 1) paginate(1)
                else if (info.offset.x > 60 && slideIdx > 0) paginate(-1)
              }}
              style={{ touchAction: "pan-y" }}
              className="h-full"
            >
              <div className="h-full overflow-y-auto px-5 py-4 overscroll-contain">
                {SLIDES[slideIdx] === "face" && <FaceSlide card={card} />}
                {SLIDES[slideIdx] === "bio" && (
                  <BioSlide card={card} floorPrice={floorPrice} listingCount={listingCount} loading={loadingData} />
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
