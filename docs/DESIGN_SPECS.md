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

---

# Round 2 — Profile, Sidebar, Settings, Marketplace drilldown

Five surfaces: Profile top + comp toggle, Sidebar redesign, `/settings` route shell, `/settings/keys` reveal flow, Top-Rated 8-axis dropdown, Marketplace player-row inline expand.

## 1. Profile page top + comp toggle

Currently `/profile` renders: profile-image header → PortfolioBlock → stats mosaic → tabs. Scrap the header, elevate Portfolio, add comp toggle scoped to the points/cards/pool block.

```
┌─ Profile (top) ────────────────────────────────────────────────┐
│                                                                  │
│  ┌─ PORTFOLIO ──────────────────┐  ┌─ CASH ───────────────────┐ │
│  │ PORTFOLIO VALUE               │  │ CASH                     │ │
│  │ $1,247                        │  │ $100.00                  │ │
│  │ +$84 (24h) · 22 cards         │  │ Mock USDC · S0           │ │
│  │ [Deposit]  [Withdraw]         │  │ [Faucet ✓ claimed]       │ │
│  └───────────────────────────────┘  └──────────────────────────┘ │
│                                                                  │
│  ─────────────────────────────────────────────────────           │
│                                                                  │
│  [VICENTE'S PATIENCE ▾]                                          │   ← Comp dropdown (pill mode)
│                                                                  │
│  ┌─ Stats mosaic (changes per comp) ──────────────────────┐     │
│  │  POINTS    CARDS     SEASON POOL     YOUR TIER         │     │
│  │  84        22 / 22   $4,720          Tier III · 2 EL   │     │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
┌─ Tabs (existing — Collection / Trade / Forge) ─────────────────┐
└─────────────────────────────────────────────────────────────────┘
```

**Layout:**
- Desktop: Portfolio + Cash side-by-side, 50/50 columns. Stats mosaic 4-cols × 1-row below.
- Mobile: Portfolio + Cash stacked. Stats mosaic 2-cols × 2-rows.

**Comp toggle scope:**
- Toggling Vicente's → Cristiano's swaps Points (Vicente's points → Cristiano's points), Season Pool (Vicente's pool → Cristiano's pool), and **Tier / Pool Share Estimate** (Vicente's tier semantic → Cristiano's pool-share estimate semantic — see below).
- **Cards count stays global** (22/22 = your total inventory regardless of comp).

**Tier cell semantics — per comp variant:**

| Comp type | Cell label | Cell value | Sub-line |
|---|---|---|---|
| Vicente's | YOUR TIER | "Tier III" | "2 Elite cards" |
| Stat comps (S0) | POOL SHARE EST. | "$4.20" | "Top 50 paid this stage" |
| Stat comps, user outside paying ranks | POOL SHARE EST. | "—" | "Rank #X · top Y paid" |

Pool Share Estimate calculation: at the user's current rank, what would their share be if settlement happened now? Reads from `competition_prize_pools.accrued_usdc × this-stage's % share × distribution-curve[user's rank]`. Updates live as accrued pool grows.

**Cash block details:**
- Mock-USDC balance (Season Zero only)
- Faucet button merges in (one-time $100 grant per S0)
- "Deposit / Withdraw" greyed — these are S26/27 features, present as preview
- Reuses logic from current `handleClaimFaucet` in `/profile/page.tsx`

---

## 2. Sidebar redesign

Two contexts: desktop persistent sidebar + mobile drawer (triggered by avatar tap in top chrome).

### Desktop sidebar (existing structure, three changes)

```
┌─ Sidebar (240px wide, sticky, h-screen) ───────────────────┐
│                                                              │
│  TEAM FOOTY                                                  │   ← Wordmark (kept, unchanged)
│  World Cup · 2026                                            │
│  ──────────────────────                                      │
│                                                              │
│  ▸ Home                                                      │   ← Primary nav (unchanged)
│    Market                                                    │
│    Team                                                      │
│    Profile                                                   │
│  ──────────────────────                                      │
│  MORE                                                        │   ← "More" subhead (kept)
│    Ranks                                                     │
│    Forge                                                     │
│    Rules                                                     │
│    Account Keys                                              │   ← NEW under More
│  ──────────────────────                                      │
│                                                              │
│  ┌─ Season Pool widget (kept) ──────────────────┐           │
│  │ SEASON POOL                                   │           │
│  │ $24,890                                       │           │
│  │ Cash payouts launch S26/27...                 │           │
│  └────────────────────────────────────────────────┘           │
│                                                              │
│  ┌─ User chip (RESHAPED) ──────────────────────┐             │
│  │  [Avatar]  Mbappé          $1,247  🔔  ✏️  │             │   ← Avatar | name + portfolio | bell | pencil
│  │            S0 · Founder                      │             │   ← Founder chip below name
│  └──────────────────────────────────────────────┘             │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

**User chip changes:**
- Gear icon → pencil icon (links to `/settings`, no longer opens drawer)
- "$1,247" portfolio balance shown to right of username, mono tab
- Bell stays inline (notification access)
- Avatar size unchanged (32px), pulls from `useAppStore.avatarUrl`

**Removed:**
- `SettingsDrawer` entirely. The drawer was a modal — `/settings` is now a route.
- Gear icon and its onClick → setSettingsOpen logic.

### Mobile chrome (top-right pair)

```
┌─ Mobile chrome (h-12, sticky top-0) ──────────────────────┐
│  TEAM FOOTY                                  🔔  [Avatar]  │
└────────────────────────────────────────────────────────────┘
```

- Bell = existing `NotificationBell` component
- Avatar tap = opens sidebar as left drawer (slide-in from left, ~240px wide, full-height, backdrop)
- Drawer content = identical to desktop sidebar (same nav, same widgets, same user chip)
- Tap backdrop / swipe-left = close

**Implementation note:** sidebar component becomes responsive with `md:flex md:static` for desktop, `fixed inset-y-0 left-0 transform` for mobile drawer, controlled by a Zustand `sidebarOpen` state.

---

## 3. `/settings` route shell

Replaces `SettingsDrawer` modal. Full page route at `/settings`. Avatar upload deferred — OAuth pull only for v0.

```
┌─ /settings ───────────────────────────────────────────────┐
│  ← Back                                                    │
│                                                            │
│  SETTINGS                                                  │   ← page-header (eyebrow + serif)
│  Manage your profile, preferences, and account             │
│  ──────────────────                                        │
│                                                            │
│  PROFILE                                                   │   ← eyebrow section
│  ┌────────────────────────────────────────────────────┐   │
│  │  [Avatar 64px]                                      │   │
│  │  Synced from Google                                 │   │   ← Read-only avatar source
│  │                                                      │   │
│  │  Username                                            │   │
│  │  [Mbappé_____________________]  [Save]             │   │
│  │                                                      │   │
│  │  Email                                               │   │
│  │  k.mbappe@example.com (linked via Google)           │   │   ← Read-only, shows OAuth source
│  └──────────────────────────────────────────────────────┘   │
│                                                            │
│  PREFERENCES                                               │
│  ┌────────────────────────────────────────────────────┐   │
│  │  Theme                              [Dark ●]        │   │
│  │  Push notifications                 [Enabled ●]     │   │
│  │  Round-lock reminders               [On ●]          │   │   ← Single toggle. On = 2h + 1h reminders.
│  └──────────────────────────────────────────────────────┘   │
│                                                            │
│  ACCOUNT                                                   │
│  ┌────────────────────────────────────────────────────┐   │
│  │  Account keys                              [Manage →]│   │
│  │  Wallet address, recovery phrase                    │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                            │
│  ┌────────────────────────────────────────────────────┐   │
│  │  Sign out                                  [Sign out]│   │
│  │  Age verification confirmed                          │   │   ← Read-only state
│  │  Terms accepted · Apr 11, 2026                       │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                            │
└────────────────────────────────────────────────────────────┘
```

**Migration from existing `SettingsDrawer`:**
- Username edit form: lift directly (`editingName`, `nameInput`, `nameStatus` state).
- Theme toggle: lift `<ThemeToggle>` component.
- Push toggle: lift `<PushToggle>` from `@/components/notifications/push-toggle`.
- Sign-out + confirm modal: lift `setShowSignoutConfirm` + `ConfirmModal`.
- Avatar upload: deferred to post-WC. OAuth-pulled image is the only source for v0.
- New: round-lock reminder toggle. On = 2h + 1h reminders fire before each round lock. Off = no reminders.

**Page layout:** standard page chrome with back button. No sidebar context (full-width on mobile, max-w-2xl on desktop).

---

## 4. `/settings/keys` reveal flow

Sensitive surface. Two distinct asset levels:

| Asset | Sensitivity | Surface |
|---|---|---|
| Wallet address | Public | Always visible, copy button |
| Recovery phrase | Critical | Reveal-on-tap with friction layers |

```
┌─ /settings/keys ──────────────────────────────────────────┐
│  ← Settings                                                │
│                                                            │
│  ACCOUNT KEYS                                              │
│  Wallet and recovery for your embedded TeamFooty wallet    │
│  ──────────────────                                        │
│                                                            │
│  WALLET ADDRESS                                            │
│  ┌────────────────────────────────────────────────────┐   │
│  │  0x1234...abcd                          [Copy]      │   │
│  │  Embedded · Base Sepolia                            │   │   ← Network + wallet type
│  │  View on BaseScan ↗                                 │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                            │
│  ┌─ ⚠️  Warning band (state-warning bg) ──────────────┐   │
│  │  Your recovery phrase controls all assets in this   │   │
│  │  wallet. Anyone with it can move your cards and     │   │
│  │  balance. Never share it. Never enter it on a       │   │
│  │  website that asks for it.                          │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                            │
│  RECOVERY PHRASE                                           │
│  ┌────────────────────────────────────────────────────┐   │
│  │  Export your 12-word recovery phrase via secure     │   │
│  │  Privy verification.                                │   │
│  │                                                      │   │
│  │  [I understand — start export →]                    │   │   ← Friction tier 1
│  └──────────────────────────────────────────────────────┘   │
│                                                            │
└────────────────────────────────────────────────────────────┘
```

**Friction layers when user taps Export:**

1. **Button copy** ("I understand") — establishes intent
2. **Confirmation modal**:
   ```
   ┌─ Confirm export ─────────────────────────────────┐
   │  Are you on a private device?                     │
   │                                                    │
   │  Your recovery phrase will appear on screen.      │
   │  Anyone watching will see it.                     │
   │                                                    │
   │  [Cancel]                          [Show phrase]  │
   └────────────────────────────────────────────────────┘
   ```
3. **Privy `exportWallet()` modal** — handled by Privy SDK. Requires email/passkey verification. Phrase displayed within Privy's secure iframe, not our DOM.

We don't ever render the phrase in our UI — Privy's modal handles display + auto-hide. Our role is the friction wrapper before triggering Privy's flow.

**Implementation note:** Privy SDK's `usePrivy().exportWallet()` does the heavy lifting. Wrap with our confirm modal.

---

## 5. Top-Rated 8-axis dropdown

Reuses Comp Dropdown (pill mode). Different option list — 8 stat axes including the placeholder-comp stats (Cards, Setpiece) since those stats exist in nature regardless of which comp scores them.

```
┌─ Top Rated section ────────────────────────────────────────┐
│                                                             │
│  TOP RATED                              [POINTS ▾]          │   ← Pill (comp dropdown reused)
│  Best point earners                                         │
│                                                             │
│  ┌─ Open menu ─────────────────────────┐                    │
│  │  ● Points    (Vicente's)             │   ← Currently selected (green dot)
│  │    Goals     (Cristiano's)           │
│  │    Assists   (Lionel's)              │
│  │    Saves     (Thibaut's)             │
│  │    Cards     (Sergio's)              │
│  │    Setpiece  (Juninho's)             │
│  │    Defense   (Ngolo's)               │
│  │    Passing   (Luka's)                │
│  └──────────────────────────────────────┘                    │
│                                                             │
│  [card grid: top 10 cards in selected stat, mode = inline]  │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

**Per-row menu item:**
- Stat name (left, primary text)
- Comp name in parens (right, mono uppercase 9px, muted) — disambiguates "which stat is this"
- Selected: green dot left + primary color text
- Hover: bg-foreground/5

**Sub-sentence below "Top Rated" header changes per axis:**

| Axis | Sub-sentence |
|---|---|
| Points | Best point earners |
| Goals | Top scorers this tournament |
| Assists | Most assists this tournament |
| Saves | Busiest GKs |
| Cards | Yellow + red card leaders |
| Setpiece | Setpiece specialists |
| Defense | Top defenders |
| Passing | Top creators |

---

## 6. Marketplace player-row inline expand

Browse default = player-rows. Tap row to expand; expanded row reveals listings stack horizontally.

```
┌─ Browse view ──────────────────────────────────────────────┐
│                                                             │
│  ┌────────────────────────────────────────────────────┐    │
│  │  Search [...........................]      ▽       │    │   ← Search + sort funnel
│  └──────────────────────────────────────────────────────┘    │
│                                                             │
│  Filters:                                                   │
│  Position: [All] [GK] [DEF] [MID] [FWD]                     │
│  Rank:     [WC] [EL] [FT] [SP]                              │
│  [Listed only ○ off]                                        │
│                                                             │
│  ─────────────────────────────────────────────────────      │
│                                                             │
│  ┌─ Row (collapsed) ──────────────────────────────────┐    │
│  │ [👤] M.Salah          EGY · MID · WC                │    │
│  │ Floor $87  ·  12 listed  ·  Last round 23 pts       │    │   ← Collapsed: floor + count + last-round pts
│  │                                                  ▽   │    │   ← Expand chevron
│  └──────────────────────────────────────────────────────┘    │
│                                                             │
│  ┌─ Row (expanded) ───────────────────────────────────┐    │
│  │ [👤] K.Mbappé         FRA · FWD · WC                │    │
│  │ Floor $124 · 8 listed · Last round 31 pts           │    │
│  │                                                  ▲   │    │
│  │ ─────────────────────────────────────────────────  │    │
│  │ [card $124] [card $135] [card $140] [card $148] →  │    │   ← Listings stack (horizontal scroll)
│  │  mint #847   #623        #891        #455           │    │   ← Mint number under each
│  │ ─────────────────────────────────────────────────  │    │
│  │ Recent sales · 24h                                   │    │   ← Optional sub-section if data available
│  │ Avg $129 · 3 sold                                    │    │
│  └──────────────────────────────────────────────────────┘    │
│                                                             │
│  ┌─ Row (no listings, lower opacity) ─────────────────┐    │
│  │ [👤] R.Lewandowski   POL · FWD · WC                 │    │
│  │ —  ·  No active listings  ·  Last round 8 pts       │    │
│  │  (tap → synthesised CardDetailModal preview)         │    │
│  └──────────────────────────────────────────────────────┘    │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

**Row spec:**
- 56px tall mobile / 48px desktop
- Avatar/silhouette 32×32 left
- Name + nation/pos/rank chips center, two lines stacked mobile, single line desktop
- Right-aligned: Floor / listings count / last-round pts
- Tap area = whole row
- Tap → expand inline (animated, max-height transition)
- Expand chevron right side (▼ collapsed → ▲ expanded)
- Only one row expanded at a time (tap another row collapses the previous)

**Expanded content:**
- Horizontal scroll of listing cards (existing PlayerCardComponent at sm size)
- Price tag under each card (serif tab)
- Mint number under price (mono)
- Tap any card → opens existing `CardDetailModal`
- Optional: 24h sales stats sub-line if ≥1 sale in window

**No-listings rows:**
- Lower opacity (60%)
- Floor shows "—"
- Listings count "No active listings"
- Tap → opens synthesised `CardDetailModal` in preview mode (reuses existing pattern in `dashboard.tsx:openPlayerFloor` — builds a preview PlayerCard with mintNumber=0, isListed=false, ownerId="", so the modal renders face/stats/bio normally and the viewer can still make an open offer or barter proposal)
- "Listed only" toggle hides these entirely

**Sort interaction:**
- Floor low→high: sort by floor, no-listing rows fall to end (or hidden if "Listed only" on)
- Floor high→low: same, reversed
- Last-round points: sort by last-round, no-listing rows sort by their points value
- Total points: sort by total
- Rating: sort by static base rating

---

## Round 2 implementation notes

1. **Comp dropdown reused on Profile** — same `<CompDropdown>` component as Homepage rails and Team page heading. Pill mode here.
2. **Pool Share Estimate** is a derived calc — `src/lib/pool-share-estimate.ts` with `estimateUserShare(compId, userRank, accruedPool, stage): number`. Used by Profile stats mosaic and (optionally) the Carousel slide bottom row for stat comps.
3. **Sidebar drawer state** lives in Zustand (`sidebarOpen: boolean`, `setSidebarOpen`). Mobile chrome's avatar onClick → `setSidebarOpen(true)`. Drawer + backdrop only render when `sidebarOpen` on mobile.
4. **`/settings/keys` reveal** — wraps Privy's `usePrivy().exportWallet()` with the confirm modal. No phrase ever touches our DOM.
5. **Player-row drilldown** is a refactor of the existing card-grid in `marketplace.tsx:Browse`. Aggregate listings by `playerId` server-side via a new `/api/marketplace/players` endpoint that returns one row per WC player with `floor`, `listingCount`, `lastRoundPoints`, `totalPoints` pre-computed. Saves N×M client-side aggregation.
6. **Synthesised modal preview** for no-listings rows — call signature already exists in `dashboard.tsx:openPlayerFloor`. Extract to `src/lib/preview-card.ts` so both dashboard and marketplace use the same builder.
