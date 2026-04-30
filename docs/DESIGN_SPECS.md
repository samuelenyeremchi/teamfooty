# TeamFooty Design Specs — Post-Pivot

> Companion to `docs/WC_BUILD_PLAN.md`. Captures the visual + interaction
> spec for the surfaces that change with the 6-competition pivot. Round 1
> covers shared dropdown component, Homepage carousel, Team-page
> doubleheader. Subsequent rounds extend to Profile, Sidebar, /settings,
> and Marketplace player-row drilldown.

---

## Shared component: Comp Dropdown

One component, two render modes — used on Homepage rails, Team page heading, and Profile.

### Page-mode (Team page heading)

Display typography, integrates as the page title. Tap whole title to open menu.

```
┌──────────────────────────────────────────────────┐
│                                                  │
│  VICENTE'S PATIENCE  ▾                           │   ← font-display, ~28px desktop / 22px mobile
│  Pick 8 starters, set captain, save lineup       │   ← text-muted text-sm (subtitle)
│                                                  │
└──────────────────────────────────────────────────┘
```

### Pill-mode (Homepage Wunderkinds, Top-Rated, Profile section toggles)

Compact, lives inline next to a section header. Tap pill to open menu.

```
┌─ Section header row ──────────────────────────────┐
│                                                    │
│  WUNDERKINDS               [VICENTE'S PATIENCE ▾]  │   ← Right side: the pill
│  Best managers last round                          │
│                                                    │
└────────────────────────────────────────────────────┘
```

Pill spec:
- Shape: `rounded-md`, border 1px `var(--border-subtle)`, `bg-surface-elevated`
- Padding: 6px 12px
- Typography: mono uppercase 11px + chevron right (Lucide `ChevronDown` 14px)
- Hover: `bg-surface-raised`
- Open: chevron rotates 180deg

Dropdown menu (both modes):
- Same width as trigger, anchored below
- Background `bg-surface-raised`, border 1px `border-subtle`, `rounded-md`, shadow
- Each option: 36px tall, padding 8px 12px, mono name + (optional) "ranked #X" right-aligned
- Selected option: green dot left, primary color text
- Hover: `bg-foreground/5`
- Active comps only — placeholders absent (Juninho's + Sergio's hidden during WC)

Top-Rated dropdown variant: 8 stat axes (Points / Goals / Assists / Saves / Cards / Setpiece / Defense / Passing). Visually identical pill, different option list — Cards + Setpiece appear here even though their parent comps (Sergio's / Juninho's) are hidden in the carousel and Team-page dropdowns. Top Rated sorts by stat, not comp participation.

---

## Homepage carousel slide template

Two variants of the same shell — Vicente's-flavor (lineup) and stat-comp-flavor (3+2 picks).

### Container

- Width: full-width with 16px gutter on mobile, max-width ~720px centered on desktop
- Aspect: ~16:7 desktop, ~16:9 mobile (single canvas across slides so transitions don't reflow)
- Border: 1px `var(--border-subtle)`, `rounded-xl`
- Background: `bg-surface-elevated`
- Padding: 20px 24px desktop, 16px 18px mobile

### Variant A — Vicente's Patience (lineup comp)

```
┌─ Slide canvas (rounded-xl, bg-surface-elevated) ──────────────┐
│                                                                │
│  ▸ MATCHDAY 1 · VICENTE'S PATIENCE              View all →     │   ← Header (eyebrow): round + comp name, link right
│  ──────────────────────────────────────────────────────────    │   ← Hairline (border-subtle)
│                                                                │
│  PRIZE POOL        ACTIVE MGRS         BEST PERFORMANCE        │   ← Top row labels (eyebrow 9px mono)
│  $24,890           2,400               [👤] M.Salah · 117      │   ← Top row values (serif tab 28px)
│                                                                │
│  ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─           │   ← Soft divider (opacity 0.4)
│                                                                │
│  YOUR POINTS       RANK                SQUAD STR               │   ← Bottom row labels
│  84                #2,341              720                     │   ← Bottom row values (serif tab 22px, brand-color tinted)
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

**Cell typography:**
- Label: mono uppercase 9px, tracking 0.14em, `var(--text-muted)`
- Value: serif tab, top row 28px desktop / 24px mobile, bottom row 22px / 20px (slightly smaller for personal)
- Bottom row values colored `var(--brand)` to read as "yours"
- Best Performance avatar = 20×20 circular, name truncated, "117" tab-aligned right

**Empty states:**
- Pre-tournament: top row shows "—" for Best Performance + Active Mgrs, Prize Pool shows accrued amount
- User not signed in OR no picks: bottom row shows "—" with subtitle "sign in to track"
- User signed in but no rank yet: "—" with subtitle "earn points first round"

### Variant B — Stat comps (Cristiano's / Lionel's / Luka's / Ngolo's / Thibaut's)

Same shell, **bottom row drops Squad Str** — 2 metrics centered.

```
┌─ Slide canvas ────────────────────────────────────────────────┐
│                                                                │
│  ▸ MATCHDAY 1 · CRISTIANO'S VERDICT             View all →     │
│  ──────────────────────────────────────────────────────────    │
│                                                                │
│  PRIZE POOL        ACTIVE MGRS         BEST PERFORMANCE        │
│  $4,720            1,820               [👤] H.Kane · 18 G      │   ← "Best Performance" reframed: leading PLAYER not user
│                                                                │
│  ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─           │
│                                                                │
│              YOUR POINTS               RANK                    │   ← 2 cols, centered
│              12                        #1,142                  │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

**"Best Performance" semantics:**
- Vicente's: top scoring USER this round (with avatar)
- Stat comps: top scoring CARD this round in that stat (with player avatar) — e.g. "H.Kane · 18 G" for Cristiano's, "T.Alexander-Arnold · 6 A" for Lionel's
- Same surface, different data source. API needs both.

### Carousel motion

- Auto-advance every **6s**.
- Transition: vertical slide-up (outgoing pushes UP, incoming enters from BELOW).
- Easing `cubic-bezier(0.2, 0.8, 0.2, 1)`, duration 400ms.
- Pause on hover (desktop) / touch-hold (mobile).
- Manual swipe (vertical or horizontal both accept) overrides + resets timer.
- Dots below: 6 dots, current = 24px wide brand pill, others = 6px circle muted, 4px gaps.

### Hot-news ticker (above carousel)

```
┌─ Edge-to-edge marquee (no border, bg-surface-base, h-7) ──────┐
│  ▸ Lewandowski sub'd off injured · 18m  ▸  Spain top Group A · 41m  ▸  ...  │
└────────────────────────────────────────────────────────────────┘
```

- Single line, mono 11px tracking 0.04em, color `text-secondary`
- Items concatenated end-to-end with a `▸` separator (`var(--brand)` tinted)
- Translation: ~80px/s constant, looped seamlessly
- No interaction, no dwell, no dots, no chevron

---

## Team page doubleheader

### Vicente's Patience view (default)

```
┌─ Page chrome ──────────────────────────────────────────────────┐
│                                                                 │
│  VICENTE'S PATIENCE  ▾                                          │   ← Comp dropdown (page-mode)
│  Pick 8 starters, set captain, lock 1h before kickoff           │   ← subtitle
│                                                                 │
│  [Edit Formation]  [Save Lineup]  [Lineup Fill ●]               │   ← Toolbar (3 buttons inline desktop, wraps to 2 lines mobile)
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
┌─ Pitch (compressed: ~70% of current height) ───────────────────┐
│                                                                 │
│                       [GK]                                      │
│                                                                 │
│                  [DEF] [DEF] [DEF]                              │
│                                                                 │
│                  [MID] [MID] [MID]                              │
│                                                                 │
│                       [FWD]                                     │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
┌─ Bench (3 slots, horizontal under pitch) ──────────────────────┐
│  BENCH    [B1]  [B2]  [B3]                                     │
└─────────────────────────────────────────────────────────────────┘
┌─ Details band (6 fields) ──────────────────────────────────────┐
│                                                                 │
│  LAST ROUND     ROUND 1         PROJECTED                       │   ← Desktop: 6 cols × 1 row
│  117            —               96                              │
│  CAPTAIN        FORMATION       SQUAD STR                       │
│  Mbappé         1-3-3-1         720                             │
│                                                                 │
│  (mobile: 3 rows × 2 cols)                                      │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
┌─ Available (horizontal scroll, owned cards not in lineup) ─────┐
│  AVAILABLE   [card] [card] [card] [card] [card] →              │
└─────────────────────────────────────────────────────────────────┘
┌─ Logs (bar chart, your points per round) ──────────────────────┐
│                                                                 │
│  POINTS EARNED                                                  │
│  ▏    ▎    ▍    ▌    ▋    ▊    ▉                                │
│  R1   R2   R3   R4   R5   R6   R7                               │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
┌─ Analyze (single-player drilldown) ────────────────────────────┐
│                                                                 │
│  ANALYZE A PLAYER                                               │
│  [Mbappé ▾] (picker scope: your owned cards)                   │
│                                                                 │
│  Total: 4G · 2A · 23 pts · 8.5 avg rating · 4 matches          │
│  [bar chart per match]                                          │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

**Section spacing:** 24px between sections desktop, 16px mobile. Hairline-only dividers (no per-section background) so pitch and bench feel unified.

### Stat-comp view (Cristiano's / Lionel's / Luka's / Ngolo's / Thibaut's)

```
┌─ Page chrome ──────────────────────────────────────────────────┐
│                                                                 │
│  CRISTIANO'S VERDICT  ▾                                         │
│  Pick 3 best goalscorers, swap until 1h before kickoff          │
│                                                                 │
│  [Lineup Fill ●]                                                │   ← One toggle, no Save button (autosave per pick)
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
┌─ Lineup (3 slots — 2 for Thibaut's) ───────────────────────────┐
│  LINEUP   [P1]  [P2]  [P3]                                     │
└─────────────────────────────────────────────────────────────────┘
┌─ Bench (2 slots — 1 for Thibaut's) ────────────────────────────┐
│  BENCH    [B1]  [B2]                                            │
└─────────────────────────────────────────────────────────────────┘
┌─ Details band (2 fields) ──────────────────────────────────────┐
│                                                                 │
│  LAST ROUND       ROUND 1                                       │   ← Desktop & mobile both: 2 cols
│  4                —                                             │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
┌─ Available (horizontal scroll, ELIGIBLE cards only) ───────────┐
│  AVAILABLE   [card] [card] [card] →                            │   ← Thibaut's = GKs only; others = all owned
└─────────────────────────────────────────────────────────────────┘
┌─ Logs (your points per round, this comp) ──────────────────────┐
│  POINTS EARNED                                                  │
│  ▏    ▎    ▍    ▌    ▋                                          │
│  R1   R2   R3                                                   │
└─────────────────────────────────────────────────────────────────┘
┌─ Analyze (single-player drilldown, comp-relevant stats) ───────┐
│                                                                 │
│  ANALYZE A PLAYER                                               │
│  [Mbappé ▾] (eligible: forwards & attacking mids only)         │
│                                                                 │
│  Total: 4G this comp (3 in-box, 1 FK · 0 outside-box · 0 pen)  │
│  [bar chart per match — points scaled to this comp's rules]    │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

**Key differences from Vicente's view:**

| Element | Vicente's | Stat comp |
|---|---|---|
| Lineup shape | 8 starters in 1-3-3-1 pitch | 3 slots in row (2 for Thibaut's) |
| Bench | 3 slots | 2 slots (1 for Thibaut's) |
| Toolbar | 3 buttons (Edit Formation / Save / Fill toggle) | 1 toggle (Fill only — autosave) |
| Details band | 6 fields (incl. Captain / Formation / Squad Str) | 2 fields (Last Round / Round X) |
| Analyze picker scope | Any owned card | Comp-eligible cards only |
| Analyze stats shown | Standard fantasy stats | Comp-relevant breakdown (e.g. goal-type for Cristiano's, save-type for Thibaut's) |

### Slot UX (shared by both views)

Empty slot:
- Dashed border 1px `var(--border-subtle)`, `rounded-md`
- Center icon: position glyph (GK/DEF/MID/FWD shield) at 30% opacity
- Caption: position label
- Tap → opens picker overlay filtered to eligible cards in inventory

Filled slot:
- Renders `PlayerCardComponent` at compressed size (sm)
- Long-press / right-click → swap or remove
- Heuristic-pre-filled cards: thin brand-tinted ring + tooltip "Pre-filled — tap to swap"
- Captain badge (Vicente's only): green C circle on top-right of card

Locked slot (round in progress):
- 50% opacity overlay
- Lock icon top-right
- Tap → toast "Round 1 locked. Edit Round 2 picks above."

---

## Implementation notes

1. **Carousel slide canvas reuses one component.** Pass `comp` and `variant` props; variant determines bottom-row layout (3-col vs 2-col centered).
2. **Comp dropdown component lives in `src/components/ui/comp-dropdown.tsx`** — accepts `mode: "page" | "pill"` and renders accordingly.
3. **Logs bar chart is the same `<MatchLogChart>` already inside `composite-card-modal.tsx` slide 4.** Extract to `src/components/ui/match-log-chart.tsx` and import from both modal and team page.
4. **Available rail is a horizontal scroll** — reuse the existing card grid component but force `flex-row overflow-x-auto` and a fixed card width.
5. **Page-chrome header (above all sections)** — drop the existing `PageHeader` import on `/team` since the comp dropdown becomes the title. Same pattern recommended for `/marketplace`.
6. **Stat-comp slot count branching** — single source: `getCompSlotConfig(compId): { starters: number; bench: number }`. Returns `{ 3, 2 }` for most, `{ 2, 1 }` for Thibaut's.
