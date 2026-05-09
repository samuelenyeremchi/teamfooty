"use client"

// Team page Analyze section. Picker → per-player drilldown showing:
//   - Aggregate stats line (totals across this season)
//   - Match log bar chart (per fixture, points scaled to comp rules)
//
// Per design spec round 1:
//   - Vicente's: picker scope = any owned card. Stats line shows
//     standard fantasy summary (G · A · pts · avg rating · matches).
//   - Stat comps: picker scope = comp-eligible cards (Thibaut's = GK
//     only, Cristiano's = open but emphasizes scorers, etc.). Stats
//     line shows comp-relevant breakdown (Cristiano's: in-box / out
//     / FK / pen counts; Lionel's: assists; Luka's: CC / big-CC; etc).

import { useEffect, useMemo, useState } from "react"
import { ChevronDown } from "lucide-react"
import { MatchLogChart, type MatchLogChartEvent } from "@/components/ui/match-log-chart"
import { MatchPeek } from "@/components/players/player-detail-perf"
import { useAppStore } from "@/lib/store"
import { type CompMeta } from "@/lib/competitions-meta"
import type { PlayerCard, MatchLogEvent } from "@/types"
import { cn } from "@/lib/utils"

interface MatchLogRow {
  matchId: string
  matchday: number
  opponentTla: string | null
  goals: number
  assists: number
  manOfTheMatch: boolean
  yellowCards: number
  redCards: number
  totalPoints: number
  rating: number
  // Comp-stat fields (paid-API). Default 0 on free tier.
  goalsInBox?: number
  goalsOutsideBox?: number
  freekickGoals?: number
  penaltyGoals?: number
  bigChancesCreated?: number
  goalLineClearances?: number
  saves?: number
  goalsConceded?: number
  cleanSheet?: boolean
  tacklesWon?: number
  interceptions?: number
  clearances?: number
  chancesCreated?: number
  passCompletionPct?: number | null
}

interface AnalyzeSectionProps {
  comp: CompMeta
  /**
   * Override for the cards source. When undefined the section reads
   * from useAppStore (production behaviour). /dev/preview supplies a
   * curated mock array so the picker has something to render without
   * the user having a real collection in the store.
   */
  cards?: PlayerCard[]
  /**
   * Optional preview-mode hook. When provided the component skips
   * the live /api/match-log fetch and resolves the log via this
   * callback whenever the picker selects a player. Lets /dev/preview
   * keep the log in sync with the picker without coupling the parent
   * to the picker's internal state.
   */
  mockMatchLogProvider?: (playerId: string) => MatchLogRow[]
  className?: string
}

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

export function AnalyzeSection({ comp, cards: cardsProp, mockMatchLogProvider, className }: AnalyzeSectionProps) {
  const storeCards = useAppStore((s) => s.cards)
  // Prop override → store. /dev/preview drives this with a curated
  // set of cards; real callers omit the prop and inherit the user's
  // collection from the store.
  const cards = cardsProp ?? storeCards
  const usePreviewProvider = mockMatchLogProvider !== undefined
  const [pickerOpen, setPickerOpen] = useState(false)
  // User-picked card id. Null means "use the default" — derived below.
  const [pickedCardId, setPickedCardId] = useState<string | null>(null)
  const [matchLog, setMatchLog] = useState<MatchLogRow[]>([])
  // What player id was last loaded into matchLog. The fetch effect
  // uses this to short-circuit when state has just settled to the same
  // selection — and to derive the `loading` flag (selection ahead of
  // fetched id == still loading) without setLoading(true) in an
  // effect, which the React 19 lint rule blocks.
  const [lastFetched, setLastFetched] = useState<string | null>(null)

  // Eligibility-filtered card list per design spec.
  const eligibleCards = useMemo(() => {
    if (comp.positionLock) {
      return cards.filter((c) => c.player.position === comp.positionLock)
    }
    return cards
  }, [cards, comp.positionLock])

  // Effective selection — derived. Resolves null / stale ids to the
  // current head of eligibleCards. Means we don't have to setState
  // synchronously inside an effect just to re-default after the comp
  // (and therefore eligibleCards) changes.
  const selectedCardId = useMemo<string | null>(() => {
    if (eligibleCards.length === 0) return null
    if (pickedCardId && eligibleCards.some((c) => c.id === pickedCardId)) return pickedCardId
    return eligibleCards[0].id
  }, [eligibleCards, pickedCardId])

  const selectedCard = selectedCardId ? cards.find((c) => c.id === selectedCardId) ?? null : null

  // Fetch player's match log when selection changes.
  useEffect(() => {
    // /dev/preview supplies a synchronous provider — handled by
    // useMemo below, no fetch needed.
    if (usePreviewProvider) return
    if (!selectedCard) {
      // Skip the synchronous reset — render path uses an empty matchLog
      // when selectedCard is null anyway (see `played` computation).
      return
    }
    if (lastFetched === selectedCard.playerId) return  // already loaded
    let cancelled = false
    // No setLoading(true) inside the effect — derive loading from a
    // mismatch between selectedCard and lastFetched in the render path
    // instead. Avoids cascading a render here.
    fetch(`/api/match-log?playerId=${encodeURIComponent(selectedCard.playerId)}`)
      .then((r) => r.json())
      .then((d: { matches?: MatchLogRow[] }) => {
        if (cancelled) return
        setMatchLog(Array.isArray(d?.matches) ? d.matches : [])
        setLastFetched(selectedCard.playerId)
      })
      .catch(() => { if (!cancelled) { setMatchLog([]); setLastFetched(selectedCard.playerId) } })
    return () => { cancelled = true }
  }, [selectedCard, lastFetched, usePreviewProvider])

  // Preview path: derive the log from the provider every render so
  // the picker's selection drives the chart without setState in
  // effect (which the React 19 lint blocks).
  const previewLog = useMemo<MatchLogRow[] | null>(() => {
    if (!mockMatchLogProvider || !selectedCard) return null
    return mockMatchLogProvider(selectedCard.playerId)
  }, [mockMatchLogProvider, selectedCard])

  const loading = !usePreviewProvider && Boolean(selectedCard && lastFetched !== selectedCard.playerId)

  // Drop matchLog when there's no selection — derived rather than
  // reset via setState in effect (which the React 19 lint flags).
  const effectiveLog = selectedCard ? (previewLog ?? matchLog) : []
  const played = effectiveLog.filter((r) => r.totalPoints !== undefined)

  // Bar tap state — when set, opens MatchPeek for the selected fixture.
  // Stores the originating MatchLogRow so we can map it back to the
  // MatchLogEvent shape MatchPeek consumes (different optional fields
  // for the same underlying data).
  const [peekRow, setPeekRow] = useState<MatchLogRow | null>(null)

  // Aggregate stats line — comp-aware.
  const summary = (() => {
    if (played.length === 0) return null
    const sum = (pick: (r: MatchLogRow) => number) => played.reduce((s, r) => s + pick(r), 0)
    switch (comp.id) {
      case "wc2026-cristianos": {
        const totalGoals = sum((r) => r.goals)
        const inBox = sum((r) => r.goalsInBox ?? 0)
        const outside = sum((r) => r.goalsOutsideBox ?? 0)
        const fk = sum((r) => r.freekickGoals ?? 0)
        const pen = sum((r) => r.penaltyGoals ?? 0)
        return `${totalGoals}G · ${inBox} in-box · ${outside} outside · ${fk} FK · ${pen} pen`
      }
      case "wc2026-lionels":
        return `${sum((r) => r.assists)}A · all kinds`
      case "wc2026-lukas": {
        const cc = sum((r) => r.chancesCreated ?? 0)
        const bigCc = sum((r) => r.bigChancesCreated ?? 0)
        return `${cc} chances · ${bigCc} big chances`
      }
      case "wc2026-ngolos": {
        const t = sum((r) => r.tacklesWon ?? 0)
        const i = sum((r) => r.interceptions ?? 0)
        const c = sum((r) => r.clearances ?? 0)
        const glc = sum((r) => r.goalLineClearances ?? 0)
        return `${t} tackles · ${i} ints · ${c} clearances · ${glc} GLC`
      }
      case "wc2026-thibauts": {
        const s = sum((r) => r.saves ?? 0)
        const cs = played.filter((r) => r.cleanSheet).length
        return `${s} saves · ${cs} clean sheets`
      }
      default: {
        // Vicente's — standard fantasy summary
        const g = sum((r) => r.goals)
        const a = sum((r) => r.assists)
        const totalPts = sum((r) => r.totalPoints)
        const avgRating = sum((r) => r.rating) / Math.max(1, played.length)
        return `${g}G · ${a}A · ${Math.round(totalPts * 10) / 10} pts · ${avgRating.toFixed(1)} avg · ${played.length} matches`
      }
    }
  })()

  const events: MatchLogChartEvent[] = played.map((r) => ({
    matchId: r.matchId,
    label: matchdayLabel(r.matchday),
    opponentTla: r.opponentTla,
    totalPoints: r.totalPoints,
    goals: r.goals,
    assists: r.assists,
    manOfTheMatch: r.manOfTheMatch,
    yellowCards: r.yellowCards,
    redCards: r.redCards,
    rating: r.rating,
  }))

  const eligibilityHint = comp.positionLock
    ? `eligible: ${comp.positionLock} only`
    : "your owned cards"

  return (
    <section className={cn("space-y-3", className)}>
      <h3 className="eyebrow">Analyze a player</h3>

      {eligibleCards.length === 0 ? (
        <div className="bg-background border border-card-border px-4 py-6 text-center rounded-md text-muted text-sm">
          No eligible cards in your inventory.
          {comp.positionLock && (
            <span className="block mono text-[9px] uppercase tracking-wider mt-2 opacity-70">
              Trade for a {comp.positionLock} to compete in {comp.shortName}.
            </span>
          )}
        </div>
      ) : (
        <>
          {/* Picker — opens a flat scrollable list of eligible cards. */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              className={cn(
                "flex items-center gap-2 px-3 py-2 rounded-md border border-border-subtle",
                "bg-surface-elevated hover:bg-surface-raised transition-colors",
                "w-full text-left",
              )}
              aria-haspopup="listbox"
              aria-expanded={pickerOpen}
            >
              <span className="text-sm text-text-primary truncate flex-1">
                {selectedCard?.player.shortName ?? "Pick a player"}
              </span>
              <span className="mono uppercase text-[9px] text-muted tracking-[0.08em] shrink-0">
                {eligibilityHint}
              </span>
              <ChevronDown
                className={cn("w-4 h-4 text-muted transition-transform", pickerOpen && "rotate-180")}
                strokeWidth={2}
              />
            </button>
            {pickerOpen && (
              <div
                role="listbox"
                aria-label="Pick a player to analyze"
                className="absolute left-0 right-0 top-full mt-1 z-20 max-h-64 overflow-y-auto rounded-md border border-border-subtle bg-surface-raised shadow-lg"
              >
                {eligibleCards.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    role="option"
                    aria-selected={card.id === selectedCardId}
                    onClick={() => {
                      setPickedCardId(card.id)
                      setPickerOpen(false)
                    }}
                    className={cn(
                      "flex items-center gap-2 w-full px-3 py-2 text-left text-sm hover:bg-foreground/5 transition-colors",
                      card.id === selectedCardId && "text-primary font-semibold",
                    )}
                  >
                    <span
                      className={cn(
                        "w-1.5 h-1.5 rounded-full shrink-0",
                        card.id === selectedCardId ? "bg-primary" : "bg-transparent",
                      )}
                      aria-hidden
                    />
                    <span className="flex-1 truncate">{card.player.shortName}</span>
                    <span className="mono uppercase text-[9px] text-muted">
                      {card.player.position} · {card.player.nationalityCode}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Stats line */}
          {summary && (
            <p className="text-text-secondary text-sm">
              {summary}
            </p>
          )}

          {/* Bar chart per match */}
          <MatchLogChart
            events={events}
            rank={selectedCard?.player.rank}
            loading={loading}
            emptyTitle="No matches played yet"
            emptySubtitle={selectedCard ? "Updates after each fixture" : "Pick a player to analyze"}
            onTap={(ev) => {
              // Reverse-lookup the MatchLogRow that produced this
              // chart event so the popup can surface the full stat
              // line (saves, clean sheet, etc) — the chart event
              // intentionally only carries display-relevant fields.
              const row = played.find((r) => r.matchId === ev.matchId)
              if (row) setPeekRow(row)
            }}
          />
        </>
      )}

      {peekRow && selectedCard && played.some((r) => r.matchId === peekRow.matchId) && (
        // Guard: if the picker switched mid-popup the peeked row may
        // no longer belong to the active player. We hide the popup
        // rather than fight to re-resolve cross-player state.
        <MatchPeek
          event={toMatchLogEvent(peekRow)}
          isGK={selectedCard.player.position === "GK"}
          onClose={() => setPeekRow(null)}
        />
      )}
    </section>
  )
}

/** Adapt the AnalyzeSection's MatchLogRow shape to the MatchLogEvent
 *  shape MatchPeek consumes. The two carry the same underlying data
 *  with slightly different optional fields — fill the gaps with
 *  zeros / nulls for fields MatchLogRow doesn't track. */
function toMatchLogEvent(row: MatchLogRow): MatchLogEvent {
  return {
    matchId: row.matchId,
    matchday: row.matchday,
    opponentTla: row.opponentTla,
    opponentName: null,
    goals: row.goals,
    assists: row.assists,
    minutesPlayed: 90,  // MatchLogRow doesn't carry minutes; assume full match.
    cleanSheet: row.cleanSheet ?? false,
    manOfTheMatch: row.manOfTheMatch,
    yellowCards: row.yellowCards,
    redCards: row.redCards,
    totalPoints: row.totalPoints,
    chancesCreated: row.chancesCreated ?? 0,
    keyPasses: 0,
    passCompletionPct: row.passCompletionPct ?? null,
    saves: row.saves ?? 0,
    goalsConceded: row.goalsConceded ?? 0,
    tacklesWon: row.tacklesWon ?? 0,
    interceptions: row.interceptions ?? 0,
    blocks: 0,
    clearances: row.clearances ?? 0,
    rating: row.rating,
  }
}
