# Session handoff — `claude/review-planned-features-PvHe7`

> Paste this into the next session as context. It captures where we
> stopped, what's pushed, what's pending, and the conventions the user
> has been holding the work to.

## Branch + working state

* Branch: `claude/review-planned-features-PvHe7` (worktree clean, all
  pushed).
* Repo: `wizardroyal/teamfooty` (TeamFooty World Cup 2026 — Next.js 16
  App Router, Tailwind v4, Supabase, Privy, Base Sepolia).
* See `docs/ROADMAP.md` for the four-phase plan
  (Straight away / Ahead of v0 / Ahead of v1 / Later). The user
  is working through items in order; section 1 is skipped, section
  2 onwards is in flight.

## Last three commits (this conversation)

| SHA       | Headline                                              |
| --------- | ----------------------------------------------------- |
| `3e13352` | match-log: react-icons for goals/assists/MOTM         |
| `be20397` | marketplace: tighten card detail modal                |
| `16647c7` | profile: render OAuth provider avatar (letter→image)  |

### `3e13352` — match-log icons

Hand-rolled pentagon football + boot SVGs read poorly at 11px. Swapped
for `GiSoccerBall` / `GiRunningShoe` (react-icons/gi) and Lucide `Star`
with `fill="currentColor"`. Added `react-icons` to `package.json`.

### `be20397` — marketplace modal redesign

`src/components/ui/card-detail-modal.tsx` rewritten:

* dropped the 6-stat strip (PAC/SHO/PAS/DRI/DEF/PHY), the rating/rank/
  status grid, the Evolution History block, and Price History.
* buyer Details = `Price / Top Offer / Expiry / Owner` ledger rows
  (no platform-fee row — that's seller-side).
* seller's "List" tab folded into Details. Listed sellers get
  `Floor / Top Offer / Your Price / Expiry` plus inline price input,
  expiry picker, Update + Cancel. Unlisted sellers get
  `Floor / Top Offer` plus a "Set to Floor" shortcut, price input,
  "You receive" line, expiry picker, List for Sale.
* buyer Offers tab: new "Set to Top Offer ($X)" shortcut, hidden when
  no live top offer or when editing an existing offer.
* duration pill row → qty + unit dropdown (`hour/day/week/month`) via
  new `src/components/ui/expiry-picker.tsx`. Old `duration-picker.tsx`
  deleted (was only used by this modal).
* backend: `src/app/api/marketplace/route.ts` `resolveExpiresAt` now
  range-checks (1h–365d) instead of an allow-list of 5 values.

### `16647c7` — profile avatar

Pull provider profile picture on Privy login, persist to
`users.avatar_url`, render image (with onError → gradient-letter
fallback) in three sites.

* New `src/components/ui/user-avatar.tsx` (plain `<img>`,
  `referrerPolicy="no-referrer"`, no next/image to avoid maintaining a
  remotePatterns whitelist).
* `src/lib/auth-sync.ts` adds `pickAvatarUrl(user)` — typed runtime
  probe (`profilePictureUrl` / `pfp` / `photoUrl`) walking
  google → twitter → line → farcaster → telegram. Privy's exported
  `Google` interface omits `profilePictureUrl` even though it's in
  the runtime payload, hence the probe.
* `/api/user POST` accepts `avatarUrl`, refreshes when provider
  rotates the URL, returns it.
* `/api/collection` returns `avatarUrl` (so `PublicProfile` renders
  it without a separate fetch).
* `useAppStore` gains `avatarUrl` (persisted) so sidebar shows the
  picture immediately on reload.
* Render sites swapped: `Sidebar`, own profile `(app)/profile/page.tsx`,
  `PublicProfile`.
* Apple sign-in doesn't expose a picture → those users keep the
  gradient letter.

## What was discussed but NOT built

* **Profile image — "Phase B" upload from device.** Phase A (provider
  pull) is shipped above. The user accepted a follow-up of Supabase
  Storage bucket + RLS + upload API + file picker UI. Not started.
* The "stats grid" the user asked to remove was on the marketplace
  modal — they did not ask to remove the player-card-front stats yet.

## User's communication style (what to mirror)

* Hates narration. Wants short status lines, results, and links to file
  paths. End-of-turn = one or two sentences.
* "Go through this slowly" / "in chunks" → many small `Edit` calls,
  commit between meaningful units, push after each.
* Authorizes only what's asked. Never bundle in cleanup, refactors,
  or extra features the user didn't request.
* Will course-correct hard if visuals are off ("ugly as hell", "not
  the click target") — listen and re-do, don't defend the previous
  attempt.
* Uses TodoWrite for multi-step tasks, but doesn't want it for trivial
  one-shot edits.

## Conventions

* Markdown frontmatter / docstrings: avoid. Code comments only when
  the *why* isn't obvious from the code; prose-style not bulleted.
* Default no comments unless they explain a non-obvious constraint.
* Don't introduce backwards-compat shims, dead `_var` renames, or
  `// removed` markers. Delete unused code outright.
* Tailwind v4 (CSS-based config — no `tailwind.config.js`). Brand
  colours via CSS vars (`--brand`, `--brand-soft`, `--brand-emphasis`).
* Privy is the wallet/auth provider. Keep crypto invisible: the user
  never sees an address.
* GitHub MCP is restricted to `wizardroyal/teamfooty`. Don't create
  PRs unless explicitly asked.
* Pre-existing lint warnings to leave alone:
  - `auth-sync.ts` exhaustive-deps on `resolveUser`
  - `marketplace/route.ts` unused `MAX_CARDS_PER_USER` and `req`
  - `(app)/profile/page.tsx` `any` at line ~149 and unused vars

## Files most likely to come up next

* `src/components/ui/card-detail-modal.tsx` — recent rewrite, may need
  follow-up polish.
* `src/components/ui/composite-card-modal.tsx` — read-only profile/
  dashboard inspect modal (not the same as the marketplace modal).
* `src/components/ui/user-avatar.tsx` — new shared avatar.
* `src/lib/auth-sync.ts` — provider probe lives here.
* `docs/ROADMAP.md` — source of truth for "what's next".

## Stack reminder (project guard rails)

* Next.js 16 / React 19 — APIs differ from training data. Read
  `node_modules/next/dist/docs/` before guessing route conventions.
* Today's date in this project is **2026-04-30**. WC2026 launch target
  is late May 2026.
* Season Zero (WC2026) is non-cash — rewards = packs + Elite cards.
  Cash payouts begin Season 1 (2026/27). Marketplace fee 5% funds the
  pool; barters are 0%.
