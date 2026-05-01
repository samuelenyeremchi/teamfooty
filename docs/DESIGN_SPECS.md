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

---

# Round 3 — Leaderboard + Pack-open onboarding

## Leaderboard page redesign

Comp dropdown × per-round tabs × per-comp pool widget × Pool Share Estimate per row.

```
┌─ /leaderboard ─────────────────────────────────────────────────┐
│                                                                 │
│  [VICENTE'S PATIENCE  ▾]                                        │   ← Comp dropdown (page-mode)
│  Best lineup managers · 2,400 active                            │
│                                                                 │
│  ┌─ Pool widget ───────────────────────────────────────────┐   │
│  │  PRIZE POOL          PAID THIS STAGE                     │   │
│  │  $24,890             Top 50 (10%)        [How payouts ↗]│   │
│  │  ▰▰▰▰▰▰▱▱▱  62% to final stage                          │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                 │
│  ┌─ Round tabs ──────────────────────────────────────────┐     │
│  │  TOTAL  | MD1 | MD2 | MD3 | R32 | R16 | QF | SF | F   │     │
│  └────────────────────────────────────────────────────────┘     │
│                                                                 │
│  ┌─ Your row (sticky, highlighted) ─────────────────────┐       │
│  │  YOUR POSITION                                        │       │
│  │  #142   Mbappé (you)   84 pts   $2.50 est.           │       │
│  │  Top 6% · 50 places paid                              │       │
│  └────────────────────────────────────────────────────────┘     │
│                                                                 │
│  ┌─ Rankings list ──────────────────────────────────────┐       │
│  │  1   K.Mbappé      117 pts    $2,738 est.    🥇      │       │
│  │  2   J.Bellingham  112 pts    $1,743 est.    🥈      │       │
│  │  3   E.Haaland     108 pts    $1,245 est.    🥉      │       │
│  │  ─────────────────────────────────────────────        │       │
│  │  4   N.Williams     94 pts    $623 est.               │       │
│  │  ...                                                   │       │
│  │  10  L.Yamal        76 pts    $623 est.               │       │
│  │  ─────────────────────────────────────────────        │       │
│  │  11  V.van Dijk     72 pts    $56 est.                │       │
│  │  50  R.Sané         44 pts    $1.10 est.    ($1 floor)│       │
│  │  ─────────────────────────────────────────────        │       │
│  │  51  J.Musiala      43 pts    —                       │       │
│  └────────────────────────────────────────────────────────┘       │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### Pool widget spec

- Prize Pool (left): serif tab 28px, accrued mock-USDC for this comp's bucket
- Paid this stage (center): "Top 50 (10%)" derived from active-users-in-comp + Top-N curve
- How payouts (right): text-link, opens explainer modal
- Background: brand-soft tint, border 1px var(--border-subtle), rounded-md
- Optional progress bar showing % of pool paid (0% pre-tournament)

### Per-round tabs

- Default: **Total** (cumulative)
- Per-round: MD1, MD2, MD3, R32, R16, QF, SF, F
- Pre-tournament: only Total visible, all per-round greyed
- Each tab = independent standings

### Per-row Pool Share Estimate

- `accrued_pool × stage% × distribution-curve[rank]`
- Format: "$2.50 est."
- Mono tab font, right-aligned after points
- Updates live as accrued pool grows
- Outside paying ranks: "—"

### Variant: stat-comp leaderboard

Same shell, sub-line + leading-stat changes per comp:

| Comp | Column header | Tooltip detail |
|---|---|---|
| Vicente's | Points | Match-by-match breakdown |
| Cristiano's | Goal points | "12 G · 4 in-box, 3 outside, 2 FK, 3 pen" |
| Lionel's | Assist points | "8 A · all kinds" |
| Luka's | Creator points | "12 CC, 4 big-CC" |
| Ngolo's | Defense points | "32 tackles, 18 ints, 4 GLC" |
| Thibaut's | GK points | "21 saves, 1 pen-save, 5 CS" |

### Pre-tournament empty

Reuses existing `PreTournamentState` component; copy refresh:

```
[trophy icon]
Leaderboard opens at kickoff
41 days · 7 hours to go
Submit your picks before MD1 to compete.
Lineup Fill is on by default.
[Customize your picks →]
```

---

## Pack-open onboarding flow

Insert pre-fill confirmation phase between Complete and Team page.

### New phase sequence

```
sealed → opening → revealing → complete → competitions → /team
```

### "competitions" phase screen

```
┌─ Pack-open: competitions phase (full-screen overlay) ──────────┐
│                                                                  │
│  YOU'RE IN 6 COMPETITIONS                                       │
│  We picked your stat-comp lineups. Customize anytime.            │
│                                                                  │
│  ─────────────────────────────────────────                      │
│                                                                  │
│  ┌─ VICENTE'S PATIENCE                            [empty] ──┐  │
│  │  Build your 8-starter lineup                              │  │
│  │  ⚠️  Not yet built — set before MD1 lock                  │  │
│  └────────────────────────────────────────────────────────────┘ │
│                                                                  │
│  ┌─ CRISTIANO'S VERDICT                  ✓ Pre-filled ──────┐  │
│  │  Best 3 goalscorers in your pack                          │  │
│  │  [card] [card] [card]                                      │  │
│  │  Bench: [card] [card]                                      │  │
│  └────────────────────────────────────────────────────────────┘ │
│                                                                  │
│  ... (Lionel's, Luka's, Ngolo's, Thibaut's tiles follow)        │
│                                                                  │
│  ─────────────────────────────────────────                      │
│                                                                  │
│              [Customize picks]    [Build my Vicente's →]        │
│                                                                  │
└──────────────────────────────────────────────────────────────────┘
```

### Tile spec

- Background bg-surface-elevated, border 1px var(--border-subtle), rounded-md, padding 14px 16px
- Header: comp name (mono uppercase) + status badge ("✓ Pre-filled" / "[empty]" / "⚠️ Required")
- Sub-line: short comp description
- Picks row: mini player cards at xs size (40×56px), starters | bench
- Tap tile → inline picker overlay (same picker as Team page)
- Order: Vicente's first (empty, needs attention), then 5 stat comps

### Vicente's tile is special

- Pre-fill heuristic does NOT run for Vicente's
- Tile shows "[empty]" + warning sub-line
- Tap → routes to /team Vicente's view

### CTAs

- Primary: "Build my Vicente's →" routes to `/team`
- Secondary: "Customize picks" stays on screen, tile picker opens inline
- Skip link bottom-center: "Skip — I'll set up later" routes to /team

### Pre-fill semantics per tile

| Comp | Sub-line on first paint |
|---|---|
| Cristiano's Verdict | "Best 3 goalscorers in your pack" |
| Lionel's Needle | "Best 3 assisters in your pack" |
| Luka's Lenses | "Best 3 creators in your pack" |
| Ngolo's Shield | "Best 3 defenders in your pack" |
| Thibaut's Wall | "Your 2 GKs (3rd slot empty — bench fills if you trade)" |

For un-fillable comps: "Best available — your pack is forward-heavy. Trade for {position} to compete." → marketplace nudge.

### Animation

- "complete" grid fades out (200ms)
- Tiles slide-up from below in stagger (60ms between tiles, 350ms each)
- Headline + sub fade in last
- Total entrance: ~700ms

---

## Pre-tournament empty states (cross-page)

### Carousel slide pre-tournament

```
▸ PRE-TOURNAMENT · VICENTE'S PATIENCE              View all →

PRIZE POOL          ACTIVE MGRS         BEST PERFORMANCE
$24,890             2,400               —

YOUR POINTS         RANK                SQUAD STR
0                   —                   720
```

### Top-Rated pre-tournament

- Points axis: sort by player base rating (existing Featured Players pattern)
- Goals/Assists/etc.: prior-tournament stats fallback (e.g. Euros 2024) or base rating
- Sub-line: "Pre-tournament — real stats from MD1"

### Wunderkinds pre-tournament

```
WUNDERKINDS                    [VICENTE'S PATIENCE ▾]
Best managers last round  →  No rounds played yet
"Manager rankings unlock at MD1 kickoff"
[CTA: Be among the first — claim your pack]
```

### Team page pre-tournament

- Round selector defaults to "MD1 (locks Jun 11, 1h before kickoff)"
- All "Last round" / "Round X" cells = dash
- Logs section: "No matchdays played yet"
- Lineup-fill toggle still functional

---

## Round 3 implementation notes

1. **Per-round tabs** driven by `competition_rounds` table (migration 043). Visible only if `lock_at < now()`.
2. **Pool Share Estimate** = same util `estimateUserShare(compId, userRank, accruedPool, stage)` used on Profile.
3. **Pack-open "competitions" phase** — extend `Phase` enum in `pack-opening.tsx`. New API call: `POST /api/picks/prefill`.
4. **Top-Rated pre-tournament fallback** — `/api/players/featured?axis=goals&fallback=base-rating`.
5. **Leaderboard `/api/leaderboard?compId=X&roundId=Y`** — extend existing endpoint with `compId` and `roundId` params.

---

# Round 4 — Lock countdown, Settlements, Landing draft, Pack-claim policy

## Round-lock countdown UI

Two layers: passive per-comp indicator + active global banner.

### Layer A — passive lock chip

Inline on Homepage carousel slide, Team-page chrome, Leaderboard pool widget.

```
◷ Locks in 4d 12h          ← Default: muted, mono
◷ Locks in 1h 47m          ← <2h: brand-tinted
⚠ Locks in 47m             ← <1h: state-warning amber
🔒 Locked · MD1 in play    ← Locked: state-danger red
```

- Mono uppercase 10px tracking 0.06em
- Lucide icon left (`Clock`, `AlertTriangle`, `Lock`)
- Updates live (60s normal, 1s when <5m)

### Layer B — active global banner (<4h to lock)

```
┌─ Sticky banner below hot-news ticker ─────────────────────┐
│  ⚠  MD1 locks in 47 minutes — customize your picks now    │
│  Vicente's · Cristiano's · Lionel's · Luka's · Ngolo's ·   │
│  Thibaut's all lock at the same time                       │
│  [Customize →]                                       [✕]   │
└────────────────────────────────────────────────────────────┘
```

- Fixed top, h-12 desktop / h-14 mobile
- Background: state-warning soft (amber-tinted)
- Customize CTA → `/team`
- Dismissable per-session, reappears next session if still <4h
- Auto-dismiss when locked, replaced with calmer "Round in play" version

### State transitions

| State | Banner |
|---|---|
| >4h | Hidden |
| <4h | Amber, normal weight |
| <1h | Bold, "47 minutes" anchored as font-display |
| Locked | "Round in play · next swap window opens after final whistle" (state-info, calmer) |

---

## Settlement / payout notification flow

Three touchpoints: push (out-of-app), inbox (in-app passive), modal (interactive).

### Push notification

```
TeamFooty
Settlement complete · Cristiano's Verdict
You placed #142 of 1,820 · earned $2.50 test USDC
[Tap to view]
```

- Fired when `prize_distributions.status` flips to `delivered`
- Per-comp per-stage = one push (max 12 per user across WC)
- Deep-links to `/profile?tab=earnings&settlement=<id>` → opens modal directly

### Inbox (notification bell)

New `notification.type`: `'settlement_paid'`. Bundle 6 simultaneous comp-settlements into ONE entry:

```
💰  Settlement complete · 6 comps
    Earned $14.20 test USDC across paying ranks
    2m ago · tap to expand
```

Even no-payout settlements appear (honest about participation).

### Settlement detail modal

```
┌─ Settlement detail modal (max-w-md, centered) ─────────────┐
│  CRISTIANO'S VERDICT · GROUP STAGE                          │
│                                                              │
│  ┌─ Placement card ────────────────────────────────────┐   │
│  │  #142 of 1,820                                       │   │
│  │  Top 8%                                              │   │
│  │  ─────────────────                                   │   │
│  │  YOU EARNED                                          │   │
│  │  $2.50 test USDC                                     │   │
│  │  Sent to 0x1234...abcd                               │   │
│  └────────────────────────────────────────────────────────┘ │
│                                                              │
│  HOW IT BREAKS DOWN                                          │
│  Pool accrued (group 10%)         $4,720 × 10%              │
│  Top 50 paid this stage                                      │
│  You're ranked #142                                          │
│  ─────────────────                                           │
│  Your share                                  $2.50           │
│                                                              │
│  CURVE VIZ                                                   │
│  [bar chart by paid place — your position marker below]     │
│                                                              │
│  [How payouts work ↗]    [View leaderboard →]                │
└──────────────────────────────────────────────────────────────┘
```

For outside-paying-ranks case, modal reframes:

```
#142 of 1,820 · Top 8%
OUTSIDE PAYING RANKS THIS STAGE
What got paid: $4,720 × 10% = $472 split across 50 places.
$1 minimum floor was respected.
[Final stage pays 90% — keep going]
```

### Profile Earnings sub-section

```
EARNINGS THIS SEASON
$14.20 test USDC across 6 settlements

Group stage payouts:
  Vicente's Patience      Top 3% · #84      $4.50
  Cristiano's Verdict     Top 8% · #142     $2.50
  Lionel's Needle         Top 28% · #523    —
  Luka's Lenses           Top 15% · #271    $1.80
  Ngolo's Shield          Top 22% · #401    $1.20
  Thibaut's Wall          Top 4% · #65      $4.20
GROUP STAGE TOTAL                          $14.20

Final stage payouts:
  (locked until final settles)
```

- Each row tappable → opens settlement detail modal
- Running totals per stage + season
- Pre-tournament empty: "Settlements arrive at end of group stage"

---

## Landing page (DRAFT — copy to refine separately)

Reframe from "fantasy football game" to "platform of competitions".

```
HERO
Six ways to win the World Cup.
Your cards. Your competitions.

Claim your free pack of 11 players. Build a lineup, pick
goalscorers, assisters, defenders — your cards work
across every competition.

[Countdown: 41 days · 7 hours · 12 minutes]
[Claim your free pack →]    [How it works ↓]

THE COMPETITIONS  (2×3 grid, 1 col mobile)
┌──────────────────┐  ┌──────────────────┐
│ VICENTE'S        │  │ CRISTIANO'S      │
│ PATIENCE         │  │ VERDICT          │
│ Build a lineup.  │  │ Pick the goal-   │
│ Compete for      │  │ scorers. 4pt for │
│ tournament       │  │ outside-box,     │
│ glory.           │  │ 5pt for FK.      │
└──────────────────┘  └──────────────────┘
┌──────────────────┐  ┌──────────────────┐
│ LIONEL'S NEEDLE  │  │ LUKA'S LENSES    │
│ ...              │  │ ...              │
└──────────────────┘  └──────────────────┘
┌──────────────────┐  ┌──────────────────┐
│ NGOLO'S SHIELD   │  │ THIBAUT'S WALL   │
│ ...              │  │ ...              │
└──────────────────┘  └──────────────────┘
[Browse the database →]

HOW IT WORKS
1. Claim your free pack of 11 players
2. Your stat-comp picks are pre-filled — customize anytime
3. Build your Vicente's Patience lineup (8 starters + 3 bench)
4. Lock 1h before kickoff · 8 rounds across the World Cup
5. Test-USDC payouts at group stage + final · top 10% paid
6. Real cash starts S26/27

WHY MULTI-USE CARDS
One Mbappé works in Vicente's Patience, Cristiano's Verdict,
Lionel's Needle, and Luka's Lenses. Trade for the players
who fit how you want to win.
[Visit the marketplace →]

PRIZE POOLS
Each competition has its own prize pool, fed by 5% of
marketplace fees. Test-USDC payouts at group stage and final.

Vicente's Patience          $24,890
Cristiano's Verdict         $4,720
Lionel's Needle             $3,890
Luka's Lenses               $3,210
Ngolo's Shield              $2,840
Thibaut's Wall              $1,950

Real cash launches Season 26/27.

FOOTER (existing)
```

**Sections to refresh from current landing:**
- Hero — keep showcase cards + countdown + CTA, swap headline
- How it works — extend from 4 to 6 steps
- Card tier explainer — drop or fold under "the cards"
- Prize pool banner — expand to per-comp pools
- New: "The competitions" 2×3 grid
- New: "Why multi-use cards" mini-section

---

## Pack-claim cadence (locked policy)

WC: **1 free pack per user**, persistent prompt until claimed (no auto-open).

Post-WC season cadence (S26/27 build, no WC design surface):

| Event | When | Composition |
|---|---|---|
| Pack 1 | Domestic season start (Aug 2026) | League pack — full league roster |
| Pack 2 | UCL group-stage kickoff (Sep 2026) | UCL pack — every UCL club's roster (top-5 leagues + qualified non-top-5) |
| Pack 3 | January transfer window (Jan 2027) | Refresh pack — players on new clubs after winter window |

Pack 1 + 2 are paid ($2-5 anti-bot). Pack 3 cheap/faucet.

---

# Round 5 — Sort overcrowding solved + Welcome-back popup

## Sort overcrowding (sectioned menu)

12+ axes can't sit in flat menu. Single funnel icon → menu with three labelled sections.

```
┌─ Sort menu (anchored to funnel, ~280px wide) ─────────────┐
│  SORT BY                                                    │
│                                                              │
│  ─── MARKET ───────────                                     │
│  ○ Floor — low to high                                      │
│  ○ Floor — high to low                                      │
│                                                              │
│  ─── PERFORMANCE ──────                                     │
│  ● Total points · this season                               │
│  ○ Last-round points                                        │
│  ○ Rating                                                   │
│                                                              │
│  ─── COMP STATS ───────                                     │
│  ○ Goals             ·  Cristiano's                         │
│  ○ Assists           ·  Lionel's                            │
│  ○ Chances created   ·  Luka's                              │
│  ○ Saves             ·  Thibaut's                           │
│  ○ Defense           ·  Ngolo's                             │
│  ○ Setpieces         ·  Juninho's                           │
│  ○ Cards             ·  Sergio's                            │
└──────────────────────────────────────────────────────────────┘
```

### Why three sections

- **Market** = financial axes
- **Performance** = composite/general
- **Comp stats** = granular per-comp scoring

Different mental modes, different sections.

### Funnel state + hint line

```
┌─ Search row ───────────────────────────────────────┐
│  [search input................]              ▽•   │
│  Sorted by Goals · Cristiano's                  ✕ │   ← Hint + clear
└─────────────────────────────────────────────────────┘
```

- Default: bare funnel ▽
- Sort applied (non-default): ▽• with small dot
- Hint line below search shows current sort, tappable to clear

### Mobile bottom sheet

Same content, slides up from bottom, 60% viewport height. Tap option applies + closes (no Apply button).

### Filter chips stay separate

Position chips + Rank chips remain above search row. Filtering and sorting are different operations.

```
Position:  [ALL]  [GK]  [DEF]  [MID]  [FWD]
Rank:      [WC]  [EL]  [FT]  [SP]
[Listed only ○ off]
```

Composes naturally with sort (filter to DEF, sort by Goals).

---

## Welcome-back popup

Lightweight modal, fires once per session when user returns after >7 days idle.

```
┌─ Welcome-back modal (max-w-md, centered) ──────────────────┐
│                                              [✕]            │
│  WELCOME BACK, MBAPPÉ                                       │
│                                                              │
│  You've been gone 12 days. Here's what changed:             │
│                                                              │
│  ✓  Group stage settled — you placed #84 in Vicente's       │
│     and earned $4.50 test USDC                              │
│  ✓  3 of your players advanced to the Round of 32           │
│  ✓  R32 lineups lock in 2 days · MD picks pre-filled        │
│  ⚠  4 marketplace offers expired while you were away        │
│                                                              │
│  [See what's new →]      [Skip]                              │
└──────────────────────────────────────────────────────────────┘
```

### Trigger logic

- Fires on first page load after `last_seen_at < now() - INTERVAL '7 days'`
- Once dismissed, `last_seen_at` updates so it doesn't re-fire
- One-time per absence

### Content rules (≤ 5 line items)

Pull from high-value events:
- Settlements that landed in absence
- Tournament-stage transitions
- Round locks coming up
- Players advancing
- Expired offers / marketplace activity
- Pack drops (post-WC)

Sort by relevance, cap at 5. Mix ✓ (positive) and ⚠ (action-needed) glyphs.

### Edge cases

- New user (never logged in): doesn't fire, standard onboarding instead
- Returning user with nothing: "You've been gone 12 days · nothing changed · pick up where you left off"

### Schema

Migration 049: `users.last_seen_at TIMESTAMPTZ`. Update on every authenticated request.

---

# Round 6 — /rules reframe + Notifications inbox + claim-pack persistence

## /rules page reframe

TOC sidebar (sticky desktop, dropdown mobile) + sectioned long-form.

### Section breakdown

```
THE GAME
├── What is TeamFooty
├── Multi-use cards (the platform thesis)
└── Season Zero (WC) vs Season 26/27 (real cash)

COMPETITIONS
├── Vicente's Patience    ← Lineup, 8+3, captain 1.5x
├── Cristiano's Verdict   ← 3+2, goals scoring
├── Lionel's Needle       ← 3+2, assists
├── Luka's Lenses         ← 3+2, chances created
├── Ngolo's Shield        ← 3+2, defensive actions
└── Thibaut's Wall        ← 2+1, saves/CS

HOW IT WORKS
├── Submission cadence    ← 8 rounds, lock 1h before kickoff
├── Lineup Fill           ← Toggle, post-WC feature flag
└── Pre-filled stat picks ← Pack-open heuristic, customize anytime

CARDS & PACKS
├── Ranks                 ← WC / Elite / 1st / Squad
├── Mint numbers          ← Series 1 · WC26
├── Free pack             ← 11 cards, one per user during WC
├── Card cap              ← 22 during WC, 30 from S26/27
└── On-chain ownership    ← ERC-1155 on Base Sepolia (S0 testnet)

PAYOUTS
├── Test-USDC (Season Zero)
├── Top-N curve           ← stepped tiers
├── Within-N distribution ← 22/14/10/5×7/0.45×40/0.025×450
├── $1 minimum floor
└── Cash payouts (S26/27 preview)

MARKETPLACE
├── Fees                  ← 6% = 1% platform + 1.5% Vicente's + 0.5%×7 stat
├── Listings
├── Offers
└── Barters

BURN, COMBINE & REPLACE
├── Burn                  ← Eliminated team cards → knockout pack
├── Combine               ← Combine duplicates
└── Replace               ← Same-class swap

FAQ
```

### Per-comp section template

```markdown
### [Comp name]
[One-sentence comp summary]

**Format**
- N starters + M bench
- Position eligibility: [open / GK only / etc.]
- Captain: [yes (1.5×) / no]
- Submission lock: 1h before round's first match

**Scoring**
| Action | Points |
|---|---|

**Tips** *(optional)*
[How to compete well]
```

### Test-USDC payout explainer

Critical subsection — users will ask "is this real money":

```markdown
## Test-USDC payouts (Season Zero)

During the World Cup, payouts are in mock USDC on Base Sepolia testnet.
The system pays you for real — same mechanism that will pay real cash from
S26/27 — but during WC the currency has no real-world value.

Why?
- Real cash payouts require legal lift (KYC, ToS, age-gate hardening)
- Running test-USDC end-to-end during WC proves the system works

What you can do: accumulates in your TeamFooty wallet
What you cannot do: withdraw, send, or convert
```

### Visual treatment

- Tables for scoring rules
- Code-block-style for formulas
- Inline links to relevant pages
- Callout boxes for critical rules
- Footnotes referencing migrations / spec files

---

## Notifications inbox at scale

### Structure

```
┌─ Notifications drawer (right-side, 360px) ────────────────┐
│  NOTIFICATIONS                                  [✕]        │
│                                                             │
│  ALL · 12      COMPS · 4      MARKET · 6      SYSTEM · 2   │
│                                                             │
│  [Mark all read]                              [Filter ▾]   │
│                                                             │
│  ─── TODAY ───                                              │
│  ● 💰  Settlements complete · 6 comps                      │
│        Earned $14.20 test USDC across paying ranks          │
│        2m ago                                               │
│                                                             │
│  ● ⚠   R32 lineups lock in 2h                              │
│        All 6 comps share the same lock window               │
│        14m ago                                              │
│                                                             │
│  ─── YESTERDAY ───                                          │
│  💸  K.De Bruyne · offer accepted                           │
│      Sold for $124 · 5% fee = $6.20 to Vicente's pool       │
│      1d ago                                                 │
│                                                             │
│  ─── EARLIER ───                                            │
│  (older entries, lower opacity)                             │
│                                                             │
│  Older than 30 days are archived ↗                          │
└─────────────────────────────────────────────────────────────┘
```

### Filter tabs

| Tab | Includes |
|---|---|
| All | Everything |
| Comps | Settlements, lock reminders, payouts, comp events |
| Market | Offers, barters, accepted/declined, expired listings |
| System | News, updates, age-gate, ToS changes |

### Read/unread

- Unread = green dot + bolder text
- Read = no dot, regular weight
- Tap → marks read + opens detail
- "Mark all read" bulk operation per filter

### Time grouping + auto-archive

- TODAY (last 24h)
- YESTERDAY (24-48h)
- THIS WEEK (2-7d)
- EARLIER (7-30d, lower opacity)
- ARCHIVED (>30d, hidden by default, accessible via link)

### Bundling

6 simultaneous comp-settlements bundle into ONE entry. Tap → expands or opens aggregate modal. Each settlement has its own `prize_distributions` row; bundling is UI-only via `notifications.bundle_key`.

### Pinning

Round-lock reminders ≤4h auto-promote to pinned-at-top. Once locked, return to time-grouped flow.

### Glyphs by type

- 💰 Settlement / payout
- ⚠ Lock approaching
- 🔒 Lock locked
- 💸 Offer accepted
- 🎯 Offer received
- 🤝 Barter activity
- 📰 News / system
- ✓ Action complete

### Push vs inbox-only

| Type | Push? |
|---|---|
| Settlement complete | ✓ |
| Round lock <2h | ✓ |
| Round lock <30m | ✓ |
| Offer received | ✓ |
| Offer accepted | ✓ |
| Listing expired | ✗ inbox only |
| Barter message | ✗ inbox only |
| News / system | ✗ inbox only |

### Schema (migration 050)

- `notifications.bundle_key` — for grouping settlement events
- `notifications.pinned_until` — for pinning lock alerts
- Index on `(user_id, created_at DESC, read_at)` for inbox query
- Bundling logic server-side: ONE notification with `bundle_key` + per-comp breakdown in `payload JSONB`

---

## Persistent claim-pack prompt

Auto-open-after-2h removed. Claim-pack CTA persists everywhere it currently appears:

- **Profile page** — existing claim section stays
- **Dashboard** — existing claim CTA stays
- **TodoBar** — claim-pack chip becomes non-dismissable until claimed
- **Welcome-back popup** — top item if returning user hasn't claimed
- **Sidebar** — small persistent banner "Claim your free pack ↗" beneath Season Pool

Removed entirely once claimed. Post-WC the entire prompt system gets revisited with paid packs.

---

# Round 7 — Empty states, Toasts, Modal patterns, Loading skeletons

## Empty-state library

### Component shape

```ts
interface EmptyStateProps {
  icon?: LucideIcon
  tone?: "default" | "encouraging" | "calm" | "warning"
  headline: string
  body?: string
  primary?: { label: string; href?: string; onClick?: () => void }
  secondary?: { label: string; href?: string; onClick?: () => void }
}
```

### Tone matrix

| Tone | When | Icon color | Body color |
|---|---|---|---|
| default | Neutral void | muted | muted |
| encouraging | Pre-event, action available | brand-tinted | foreground |
| calm | Post-event, complete | muted | muted |
| warning | Failure, retry available | state-warning | foreground |

### Inventory

| Surface | Tone | Headline | CTAs |
|---|---|---|---|
| Leaderboard pre-tournament | encouraging | "Leaderboard opens at kickoff" | Customize → /team |
| Inbox empty | default | "Your inbox is empty" | — |
| Available rail empty | calm | "All your cards are in lineups" | Browse → /marketplace |
| Browse no results | default | "No players match your filters" | Clear filters |
| Logs no matches | calm | "No matches played yet" | — |
| Earnings empty | calm | "Settlements arrive at end of group stage" | View pool curve |
| Pre-fill insufficient | warning | "Not enough eligible cards" | Browse → /marketplace |
| Burn pre-group-end | calm | "Group stage hasn't ended" | — |
| Profile activity empty | default | "Your activity history starts here" | — |
| Pack already claimed | calm | "Your pack is claimed" | Build → /team |
| Settlement no payout | calm | "Outside paying ranks this stage" | View leaderboard |

### Layout

- Desktop: 320px-wide content centered, vertical padding 48px
- Mobile: full-width minus 32px gutter, vertical padding 32px
- Icon size: 32×32 desktop, 28×28 mobile

---

## Toast / status message system

### Toast types

| Type | Color | Glyph | Auto-dismiss | Manual dismiss | Stack-priority |
|---|---|---|---|---|---|
| Success | var(--brand) | ✓ | 3s | — | low |
| Info | var(--text-muted) | ⓘ | 4s | — | low |
| Warning | var(--state-warning) | ⚠ | 5s | ✕ | medium |
| Error | var(--state-danger) | ✕ | manual | ✕ | high |
| Action | var(--brand-soft) | varies | 5s | ✕ | medium |

### Behavior

- Position: bottom-center mobile (above mobile nav), bottom-right desktop (above prize pool widget)
- Stack: vertical, max 3 visible
- Width: 320px desktop, full-width mobile minus 16px gutter
- Padding: 12px 16px, rounded-md, subtle shadow
- Animation: slide-in from edge (300ms), fade-out + collapse (200ms)

### Action pattern

Toasts can carry CTAs (Retry on error, View on settlement). CTA + close both available.

### Implementation

Single Zustand-driven queue in `src/lib/toast.ts`:
```ts
toast.success("Saved your lineup")
toast.error("Failed to save", { action: { label: "Retry", onClick: () => save() } })
```

`<ToastContainer />` in root layout. Replace ad-hoc `setStatus(...)` across components.

---

## Modal flow component

### `<Modal>` — single-page

Used by: CardDetailModal, settings prompts, confirm dialogs, settlement detail.

```ts
interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  eyebrow?: string
  body: ReactNode
  footer?: ReactNode
  size?: "sm" | "md" | "lg" | "xl"  // 360 / 480 / 640 / 800 width
}
```

### `<MultiStepModal>` — multi-slide

Used by: CompositeCardModal (existing 4-slide), Settlement detail breakdown, Pre-fill Confirm, Welcome Back.

```ts
interface MultiStepModalProps {
  open: boolean
  onClose: () => void
  steps: { key: string; render: () => ReactNode }[]
  initialStepKey?: string
  onComplete?: () => void
  transition?: "slide" | "fade"
}
```

Animations:
- `slide` — outgoing pushes left/right, incoming opposite (existing CompositeCardModal pattern)
- `fade` — cross-fade, no translation (calmer for non-progress flows)

Skip-to-step via dot tap. Forward/back via arrow keys.

### Migrations

- CompositeCardModal → uses `<MultiStepModal transition="slide">` with 4 slides
- CardDetailModal → uses `<Modal>` (single-page)
- Settlement Detail → uses `<Modal>` (single-page)
- Welcome Back → uses `<Modal>` or `<MultiStepModal>`
- Pre-fill Confirm → uses `<MultiStepModal>` with one step per comp tile

### Confirm-dialog variant

`<ConfirmModal>` (existing) becomes a constrained `<Modal size="sm">` with built-in [Cancel] [Confirm] footer + danger-tone variant.

---

## Loading skeletons

### Primitives

```
<Skeleton />            — bg-surface-elevated, rounded, shimmer
<SkeletonCard />        — player-card silhouette (63×88 ratio)
<SkeletonRow />         — list row (rank cell + avatar + text + value)
<SkeletonHeader />      — title + subtitle pair
<SkeletonStat />        — single stat cell (label + value)
```

### Per-page compositions

**Dashboard:** hero band → 4-up SkeletonStat row → carousel slide (Skeleton 720×280) → 6 dots → 4 sections of (SkeletonHeader + 5 SkeletonRow)

**Marketplace browse:** search row → filter chips → 12 SkeletonRow

**Team page:** SkeletonHeader → pitch (8 circle silhouettes) → bench (3 circles) → 6 SkeletonStat

**Leaderboard:** comp dropdown placeholder → pool widget (Skeleton 100% × 80px) → tab strip → 10 SkeletonRow

**Profile:** 2-up SkeletonStat × 2 → comp pill → 4-up SkeletonStat → tab strip → 6 SkeletonCard

### Animation

- Shimmer: 1.5s loop, linear gradient sweep
- From: bg-surface-elevated
- To: bg-surface-raised
- Apply via Tailwind animation class
