"use client"

// Knockout bracket — SofaScore-style tree.
//
// Layout algorithm
// ----------------
//   1. Find the final node and walk feedFromMatchIds down to the
//      leaves. Depth-first traversal yields canonical leaf order —
//      exactly the row order a printed bracket uses.
//   2. Each leaf occupies one "row slot" of fixed height. The slot
//      height = the smallest cell's height + gap, so leaf cells fit
//      with breathing room above and below.
//   3. Per stage, cells get their own width × height (R16 small,
//      Final large). Higher rounds also get a bigger gap from their
//      column to read more like a final-act focal point.
//   4. Each parent cell's centre Y is the midpoint of its two
//      children's centre Ys. Cell top = centre − height/2.
//   5. Stage → column maps from a fixed tournament-order list, so
//      WC '26 (with R32) auto-extends without code changes.
//
// Render: single relative canvas with two layers — SVG L-shaped
// connector polylines, then absolutely-positioned cells over the top.
// All dimensions are deterministic so SVG paths compute without
// touching the DOM.
//
// 3rd-place sits outside the main tree (parallel match, no children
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

// Per-stage cell dimensions. Cells grow round-by-round so the Final
// reads as the climax. Padding / font sizes are picked off the same
// tier (see CELL_SIZE_TIER) — single source of truth.
const STAGE_DIMS: Record<MatchStage, { w: number; h: number }> = {
  group: { w: 130, h: 60 },
  r32:   { w: 122, h: 58 },
  r16:   { w: 134, h: 62 },
  qf:    { w: 154, h: 74 },
  sf:    { w: 178, h: 86 },
  "3rd": { w: 198, h: 96 },
  final: { w: 210, h: 102 },
}

// "tier" classifies the visual density: which font sizes / paddings
// the cell uses. Coarser than per-stage so the styling library stays
// small.
type SizeTier = "sm" | "md" | "lg" | "xl"
const STAGE_TIER: Record<MatchStage, SizeTier> = {
  group: "sm",
  r32:   "sm",
  r16:   "sm",
  qf:    "md",
  sf:    "lg",
  "3rd": "xl",
  final: "xl",
}

const GAP_X = 36     // horizontal gap between rounds
const LEAF_GAP_Y = 12 // gap between leaf cells (R16 row pitch)
const HEADER_H = 28

interface CellLayout {
  matchId: string
  stage: MatchStage
  x: number
  y: number
  w: number
  h: number
  centreY: number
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

  // Cumulative column x positions.
  const colX: number[] = []
  {
    let cursor = 0
    for (let i = 0; i < stagesPresent.length; i++) {
      colX.push(cursor)
      cursor += STAGE_DIMS[stagesPresent[i]].w
      if (i < stagesPresent.length - 1) cursor += GAP_X
    }
  }

  // Leaf row pitch — based on the smallest cell so they fit cleanly.
  const leafStage = stagesPresent[0]
  const leafCellH = STAGE_DIMS[leafStage].h
  const leafRowPitch = leafCellH + LEAF_GAP_Y

  const layout = new Map<string, CellLayout>()
  let leafCounter = 0

  function visit(matchId: string): { centreY: number } | null {
    const node = nodeById.get(matchId)
    if (!node) return null
    const dims = STAGE_DIMS[node.stage]
    const colIdx = stagesPresent.indexOf(node.stage)
    if (colIdx < 0) return null
    const x = colX[colIdx]
    const [a, b] = node.feedFromMatchIds

    if (!a || !b) {
      const centreY = (leafCounter + 0.5) * leafRowPitch
      leafCounter += 1
      const y = centreY - dims.h / 2
      layout.set(matchId, { matchId, stage: node.stage, x, y, w: dims.w, h: dims.h, centreY })
      return { centreY }
    }

    const left = visit(a)
    const right = visit(b)
    if (!left || !right) return null
    const centreY = (left.centreY + right.centreY) / 2
    const y = centreY - dims.h / 2
    layout.set(matchId, { matchId, stage: node.stage, x, y, w: dims.w, h: dims.h, centreY })
    return { centreY }
  }

  visit(finalNode.matchId)

  const lastCol = stagesPresent.length - 1
  const canvasW = colX[lastCol] + STAGE_DIMS[stagesPresent[lastCol]].w
  const canvasH = leafCounter * leafRowPitch

  // Connector paths — one per child→parent edge, L-shaped polyline.
  const connectors: { d: string; key: string }[] = []
  for (const node of data.bracket) {
    const parent = layout.get(node.matchId)
    if (!parent) continue
    for (const childId of node.feedFromMatchIds) {
      if (!childId) continue
      const child = layout.get(childId)
      if (!child) continue
      const startX = child.x + child.w
      const startY = child.centreY
      const endX = parent.x
      const endY = parent.centreY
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
        {/* Round header strip — labels align over each column at the
            x-position computed for that stage. */}
        <div className="relative" style={{ width: canvasW, height: HEADER_H }}>
          {stagesPresent.map((s, i) => {
            const w = STAGE_DIMS[s].w
            return (
              <div
                key={s}
                className="absolute mono uppercase text-[9px] tracking-[0.18em] text-text-quaternary text-center"
                style={{ left: colX[i], top: 0, width: w, height: HEADER_H, lineHeight: `${HEADER_H}px` }}
              >
                {STAGE_LABELS[s]}
              </div>
            )
          })}
        </div>

        <div className="relative mt-2" style={{ width: canvasW, height: canvasH }}>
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
            return (
              <div
                key={c.matchId}
                className="absolute"
                style={{ left: c.x, top: c.y, width: c.w, height: c.h }}
              >
                <BracketCell
                  match={m}
                  teamMap={teamMap}
                  tier={STAGE_TIER[c.stage]}
                  highlight={c.stage === "final"}
                />
              </div>
            )
          })}
        </div>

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
            <div style={{ width: STAGE_DIMS["3rd"].w, height: STAGE_DIMS["3rd"].h }}>
              <BracketCell match={thirdPlaceMatch} teamMap={teamMap} tier={STAGE_TIER["3rd"]} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ---- cell ----

const TIER_STYLES: Record<SizeTier, {
  pad: string
  rowPad: string
  flag: string
  name: string
  score: string
  pen: string
  border: string
}> = {
  sm: {
    pad: "px-2 py-1.5",
    rowPad: "py-0.5",
    flag: "text-sm",
    name: "text-[10px]",
    score: "text-[12px]",
    pen: "text-[9px]",
    border: "border",
  },
  md: {
    pad: "px-2.5 py-2",
    rowPad: "py-0.5",
    flag: "text-base",
    name: "text-[11px]",
    score: "text-[13px]",
    pen: "text-[9.5px]",
    border: "border",
  },
  lg: {
    pad: "px-3 py-2.5",
    rowPad: "py-1",
    flag: "text-lg",
    name: "text-[12px]",
    score: "text-[15px]",
    pen: "text-[10px]",
    border: "border",
  },
  xl: {
    pad: "px-3.5 py-3",
    rowPad: "py-1",
    flag: "text-xl",
    name: "text-[13px]",
    score: "text-[17px]",
    pen: "text-[10.5px]",
    border: "border-2",
  },
}

function BracketCell({
  match, teamMap, tier, highlight,
}: {
  match: MatchFixture
  teamMap: Map<string, TeamRef>
  tier: SizeTier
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

  const styles = TIER_STYLES[tier]
  const live = match.status === "live" || match.status === "ht"

  return (
    <div
      className={cn(
        "h-full rounded-md bg-surface-elevated flex flex-col justify-center",
        styles.pad,
        styles.border,
        highlight ? "border-primary tf-shadow-offset-sm" : "border-border-subtle",
      )}
    >
      <BracketRow
        code={match.homeCode}
        name={home?.name}
        score={match.homeScore}
        pens={hasShootout ? match.homeShootoutScore : null}
        won={homeWon}
        live={live}
        styles={styles}
      />
      <BracketRow
        code={match.awayCode}
        name={away?.name}
        score={match.awayScore}
        pens={hasShootout ? match.awayShootoutScore : null}
        won={awayWon}
        live={live}
        styles={styles}
      />
    </div>
  )
}

function BracketRow({
  code, name, score, pens, won, live, styles,
}: {
  code: string
  name?: string
  score: number | null
  pens: number | null | undefined
  won: boolean
  live: boolean
  styles: typeof TIER_STYLES[SizeTier]
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-1.5",
        styles.rowPad,
        won ? "text-text-primary font-semibold" : "text-text-secondary",
      )}
    >
      <span className={cn("leading-none shrink-0", styles.flag)} aria-hidden>{flagFromFifa(code)}</span>
      <span className={cn("mono uppercase tracking-[0.06em] flex-1 truncate", styles.name)}>
        {name ?? code}
      </span>
      <span
        className={cn(
          "mono tabular-nums shrink-0",
          styles.score,
          live && "text-primary",
        )}
      >
        {score ?? "—"}
        {pens !== null && pens !== undefined && (
          <span className={cn("ml-0.5 text-text-quaternary", styles.pen)}>({pens})</span>
        )}
      </span>
    </div>
  )
}
