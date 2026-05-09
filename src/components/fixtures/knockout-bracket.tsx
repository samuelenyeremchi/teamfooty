"use client"

// Knockout bracket — SofaScore-style tree.
//
// Algorithm:
//   1. Find the final node and walk feedFromMatchIds down to the leaves.
//      Depth-first traversal yields the canonical leaf order — exactly
//      the row order a printed bracket uses.
//   2. Assign each leaf a sequential row index (1..N). Parent rows /
//      spans are derived bottom-up: a parent's row = its first child's
//      row, and span = sum of child spans. So a parent always sits
//      vertically centred between its two children.
//   3. Columns map to stages in tournament order (r32 → r16 → … →
//      final). The bracket auto-extends for WC '26 (which has R32) or
//      smaller comps without writing new layout code.
//
// Rendering: relative-positioned canvas with two layers — an SVG layer
// drawing L-shaped connector polylines, then absolute-positioned cells
// over the top. Dimensions are fixed so the SVG paths can be computed
// without DOM measurement.
//
// 3rd place sits outside the main tree (separate match, no children
// fed forward) so we render it as a standalone row below the canvas.

import { cn } from "@/lib/utils"
import { flagFromFifa } from "@/lib/fifa-codes"
import type {
  KnockoutNode,
  MatchFixture,
  MatchStage,
  TeamRef,
  Tournament,
} from "@/types/fixtures"

interface KnockoutBracketProps {
  data: {
    tournament: Tournament
    teams: TeamRef[]
    matches: MatchFixture[]
    bracket: KnockoutNode[]
  }
}

// Tournament-order — used to map a stage to a column index.
const STAGE_ORDER: MatchStage[] = ["r32", "r16", "qf", "sf", "final"]

const STAGE_LABELS: Record<MatchStage, string> = {
  group: "Group",
  r32:   "Round of 32",
  r16:   "Round of 16",
  qf:    "Quarter-finals",
  sf:    "Semi-finals",
  "3rd": "Third place",
  final: "Final",
}

// Layout dimensions — fixed so SVG paths can be computed without
// measuring the DOM. Bracket scrolls horizontally on narrow screens.
const CELL_W = 138
const CELL_H = 60
const GAP_X = 32
const GAP_Y = 8
const HEADER_H = 28

interface CellLayout {
  matchId: string
  row: number       // 1-indexed grid row of this cell's first leaf
  span: number      // how many leaf rows this cell spans
  col: number       // 1-indexed grid column
}

export function KnockoutBracket({ data }: KnockoutBracketProps) {
  const matchById = new Map(data.matches.map((m) => [m.id, m]))
  const teamMap = new Map(data.teams.map((t) => [t.code, t]))
  const nodeById = new Map(data.bracket.map((n) => [n.matchId, n]))

  const finalNode = data.bracket.find((n) => n.stage === "final")
  if (!finalNode) {
    return (
      <div className="py-12 text-center">
        <div className="eyebrow eyebrow-acid mb-1.5">Bracket locked</div>
        <p className="text-sm text-muted">Knockout matches unlock after the group stage.</p>
      </div>
    )
  }

  const stagesPresent = STAGE_ORDER.filter((s) =>
    data.bracket.some((n) => n.stage === s),
  )
  const stageCol = new Map(stagesPresent.map((s, i) => [s, i + 1] as const))

  // Build layout via recursive traversal of the final's tree.
  const layout = new Map<string, CellLayout>()
  let leafCounter = 0

  function visit(matchId: string): { row: number; span: number } | null {
    const node = nodeById.get(matchId)
    if (!node) return null
    const [a, b] = node.feedFromMatchIds
    const col = stageCol.get(node.stage) ?? 1

    if (!a || !b) {
      leafCounter += 1
      const result = { row: leafCounter, span: 1 }
      layout.set(matchId, { matchId, col, ...result })
      return result
    }

    const left = visit(a)
    const right = visit(b)
    if (!left || !right) return null
    const row = left.row
    const span = right.row + right.span - left.row
    layout.set(matchId, { matchId, col, row, span })
    return { row, span }
  }

  visit(finalNode.matchId)

  const totalRows = leafCounter
  const totalCols = stagesPresent.length
  const canvasW = totalCols * CELL_W + (totalCols - 1) * GAP_X
  const canvasH = totalRows * CELL_H + (totalRows - 1) * GAP_Y

  function rectFor(c: CellLayout) {
    const x = (c.col - 1) * (CELL_W + GAP_X)
    const y = (c.row - 1) * (CELL_H + GAP_Y)
    const w = CELL_W
    const h = c.span * CELL_H + (c.span - 1) * GAP_Y
    return { x, y, w, h }
  }

  // Connector paths — one per child→parent edge.
  const connectors: { d: string; key: string }[] = []
  for (const node of data.bracket) {
    const parent = layout.get(node.matchId)
    if (!parent) continue
    const parentRect = rectFor(parent)
    for (const childId of node.feedFromMatchIds) {
      if (!childId) continue
      const child = layout.get(childId)
      if (!child) continue
      const c = rectFor(child)
      const startX = c.x + c.w
      const startY = c.y + c.h / 2
      const endX = parentRect.x
      const endY = parentRect.y + parentRect.h / 2
      const midX = startX + (endX - startX) / 2
      connectors.push({
        key: `${childId}-${node.matchId}`,
        d: `M${startX},${startY} L${midX},${startY} L${midX},${endY} L${endX},${endY}`,
      })
    }
  }

  const thirdPlaceMatch = data.matches.find((m) => m.stage === "3rd")

  return (
    <div className="-mx-4 px-4 overflow-x-auto">
      <div className="inline-block min-w-full">
        {/* Round header strip — sticky with the canvas so the column
            label is always overhead. */}
        <div
          className="grid mb-2"
          style={{
            gridTemplateColumns: `repeat(${totalCols}, ${CELL_W}px)`,
            columnGap: `${GAP_X}px`,
            width: canvasW,
          }}
        >
          {stagesPresent.map((s) => (
            <div
              key={s}
              className="mono uppercase text-[9px] tracking-[0.18em] text-text-quaternary text-center"
              style={{ height: HEADER_H, lineHeight: `${HEADER_H}px` }}
            >
              {STAGE_LABELS[s]}
            </div>
          ))}
        </div>

        {/* Canvas: SVG connectors + absolute-positioned cells. */}
        <div className="relative" style={{ width: canvasW, height: canvasH }}>
          <svg
            className="absolute inset-0 pointer-events-none"
            width={canvasW}
            height={canvasH}
            aria-hidden
          >
            {connectors.map((c) => (
              <path
                key={c.key}
                d={c.d}
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth={1.5}
              />
            ))}
          </svg>

          {Array.from(layout.values()).map((c) => {
            const m = matchById.get(c.matchId)
            if (!m) return null
            const r = rectFor(c)
            return (
              <div
                key={c.matchId}
                className="absolute"
                style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
              >
                <BracketCell
                  match={m}
                  teamMap={teamMap}
                  highlight={m.stage === "final"}
                />
              </div>
            )
          })}
        </div>

        {/* 3rd-place sits outside the main tree — separate row below.
            Width-matched to the bracket so the alignment looks deliberate. */}
        {thirdPlaceMatch && (
          <div className="mt-8 pt-5 border-t border-border-subtle/50" style={{ width: canvasW }}>
            <div className="flex items-baseline gap-3 mb-2">
              <h4 className="font-display uppercase tracking-tight text-sm leading-none">
                Third place
              </h4>
              <span className="mono uppercase text-[9px] tracking-[0.18em] text-text-quaternary">
                Bronze playoff
              </span>
            </div>
            <div style={{ width: CELL_W * 2 + GAP_X }}>
              <BracketCell match={thirdPlaceMatch} teamMap={teamMap} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ---- cell ----

function BracketCell({
  match, teamMap, highlight,
}: {
  match: MatchFixture
  teamMap: Map<string, TeamRef>
  highlight?: boolean
}) {
  const home = teamMap.get(match.homeCode)
  const away = teamMap.get(match.awayCode)
  const isFt = match.status === "ft"
  const hasShootout =
    match.homeShootoutScore !== null &&
    match.homeShootoutScore !== undefined &&
    match.awayShootoutScore !== null &&
    match.awayShootoutScore !== undefined

  const homeWon =
    isFt &&
    match.homeScore !== null &&
    match.awayScore !== null &&
    (match.homeScore > match.awayScore ||
      (hasShootout && (match.homeShootoutScore ?? 0) > (match.awayShootoutScore ?? 0)))
  const awayWon =
    isFt &&
    match.homeScore !== null &&
    match.awayScore !== null &&
    (match.awayScore > match.homeScore ||
      (hasShootout && (match.awayShootoutScore ?? 0) > (match.homeShootoutScore ?? 0)))

  return (
    <div
      className={cn(
        "h-full rounded-md border bg-surface-elevated px-2 py-1.5 flex flex-col justify-center",
        highlight ? "border-primary/60 tf-shadow-offset-sm" : "border-border-subtle",
      )}
    >
      <BracketRow
        code={match.homeCode}
        name={home?.name}
        score={match.homeScore}
        pens={hasShootout ? match.homeShootoutScore : null}
        won={homeWon}
        live={match.status === "live" || match.status === "ht"}
      />
      <BracketRow
        code={match.awayCode}
        name={away?.name}
        score={match.awayScore}
        pens={hasShootout ? match.awayShootoutScore : null}
        won={awayWon}
        live={match.status === "live" || match.status === "ht"}
      />
    </div>
  )
}

function BracketRow({
  code, name, score, pens, won, live,
}: {
  code: string
  name?: string
  score: number | null
  pens: number | null | undefined
  won: boolean
  live: boolean
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-1.5 py-0.5",
        won ? "text-text-primary font-semibold" : "text-text-secondary",
      )}
    >
      <span className="text-sm leading-none shrink-0" aria-hidden>{flagFromFifa(code)}</span>
      <span className="mono uppercase tracking-[0.06em] text-[10px] flex-1 truncate">
        {name ?? code}
      </span>
      <span
        className={cn(
          "mono tabular-nums text-[12px] shrink-0",
          live && "text-primary",
        )}
      >
        {score ?? "—"}
        {pens !== null && pens !== undefined && (
          <span className="ml-0.5 text-[9.5px] text-text-quaternary">({pens})</span>
        )}
      </span>
    </div>
  )
}
