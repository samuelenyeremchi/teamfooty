# Contributing to TeamFooty

These are the conventions the codebase has settled on. Following them keeps PRs reviewable and the codebase from drifting.

## Branching

- Branch off `deployprizepool` (current integration branch) unless told otherwise.
- Naming: `<author>/<topic>` for humans, `claude/<topic>` for AI-assisted work.
- One feature per branch. Don't pile unrelated cleanups onto a feature branch — open a separate `chore:` PR.

## Commits

Format: `type(scope): subject` (Conventional Commits-ish). Subject is sentence case, no trailing period, ≤ 70 chars.

Types in active use:
- `feat` — user-visible new behaviour
- `fix` — user-visible bug fix
- `refactor` — internal restructure, no behaviour change
- `chore` — tooling, deps, lint, repo hygiene
- `docs` — documentation only
- `test` — test-only changes

Body is optional but expected for non-trivial changes. Explain **why**, not what — the diff already shows what. If a change has an obvious reason, the body can be one line; if it has a non-obvious reason, take a paragraph and lay it out.

Footer: when this repo's tooling generates a session URL, leave it intact.

Example:

```
refactor(admin-auth): introduce requireAdmin helper, dedupe 9 routes

jscpd flagged a 12-line duplicated block across every admin route.
Extracted into src/lib/admin-auth.ts as requireAdmin({ req, endpoint,
body }, handler). Net: ~70 LOC removed, plus consistency — every
admin endpoint now goes through the same gate, audit row, and
401-on-bad-secret behavior.
```

## Pull requests

- Title: same shape as a commit subject. The PR title becomes the squashed commit on merge.
- Description: what + why, plus a checklist of how the reviewer can validate.
- Link any relevant issue or design doc.
- Keep PRs small. If you find yourself touching > ~500 lines across > 5 files for unrelated reasons, split it.
- Don't merge your own PRs unless told otherwise.

## Code style

### File naming + structure

- Files: kebab-case (`player-row.tsx`, `rate-limit.ts`).
- Component name: PascalCase (`MarketPlayerRow`).
- One default export max per file. Prefer named exports — they refactor better.
- One component per file when the component is non-trivial. Sub-components colocated in the same file are fine if they're tightly coupled and the file stays under ~300 lines.
- Tests next to the code: `foo.spec.ts` next to `foo.ts`. Vitest picks them up automatically.

### File header comments

Every non-trivial file opens with a block comment explaining **what it is** and **why it exists**. This is a hard convention — it's what keeps the codebase searchable. Example:

```ts
// Marketplace browse — player row with mini card + sort/position-
// relevant stat block (per design sketch).
//
// Layout:
//   ┌───────────┐  KOLO MUANI                    $24
//   │ mini card │  France · FWD                1 listed
//   ...
//
// Tap → opens the card detail modal directly.
```

### Inline comments

**Default to writing none.** Only comment when the *why* is non-obvious — a hidden constraint, a workaround for a specific bug, behaviour that would surprise a reader. If a comment just describes what well-named code already says, delete it.

Don't write comments referencing the current task or fix (`// fixes #123`, `// added for the Y flow`) — those belong in the PR description.

### Imports

Order:
1. External (`react`, `next/server`, `framer-motion`, etc.)
2. Internal aliased (`@/components/...`, `@/lib/...`, `@/types`)
3. Relative (`./...`, `../...`)

Within a group, alphabetical. Tooling enforces this loosely; humans should keep it tidy.

### TypeScript

- `"strict": true` is on. No `any` without an `eslint-disable-next-line` comment that explains why (and ideally with a follow-up issue to remove it).
- Prefer `unknown` over `any` at boundaries.
- No `@ts-ignore` — use `@ts-expect-error` with a comment if you must.
- Don't export types unless something outside the file needs them. Internal-only types stay private; this keeps the API surface honest.

### React + state

- Server state lives in **TanStack-style fetches via API routes** consumed inside React components. There is no app-wide React Query yet — components own their fetch + state.
- Client UI state lives in `useAppStore` (Zustand) at `src/lib/store.ts`.
- Route state (sort axis, filters, tabs) lives in URL params. Use the `?sort=...&tab=...` pattern; the marketplace + leaderboard already do this.
- React 19's strict-mode rules apply: no refs in render, no `setState` synchronously inside an effect's body without a guard, no hooks called conditionally. The current codebase has open warnings for some of these — fix them when you touch the surrounding code rather than adding to them.

### Styling

- Tailwind utility classes first, piped through the `cn()` helper at `src/lib/utils.ts`.
- Design tokens via CSS custom properties (`var(--surface-base)`, `var(--rank-elite)`, etc.) defined in `src/app/globals.css`. Both themes (`[data-theme="dark"]` / `[data-theme="light"]`) are first-class — when you add a colour, give it a value for both.
- Hardcoded hex values are allowed only for `--ink`, `--paper`, and `--signal`, which are intentionally fixed across themes (scoreboard chrome surfaces).
- The pitch surfaces use their own theme-aware tokens (`--pitch-stadium`, `--pitch-line`, etc.). Use them; don't hardcode greens.

### Error handling

- Don't catch errors just to re-log them with a different message. Add a `try/catch` at boundaries (route handlers, fetch wrappers); leave the inside business logic to throw.
- Validate at system boundaries (HTTP request bodies, env vars, external API responses). Trust internal code.
- For API routes: return `errorResponse(err, "context")` from `@/lib/api-errors` — it handles status codes and audit-friendly logging.

### Admin endpoints

- Wrap with `requireAdmin({ req, endpoint, body }, async () => {...})` from `@/lib/admin-auth`. This handles secret validation, audit logging, and the 401 response for free.
- Don't duplicate the secret check. If you find yourself doing so, the helper isn't fitting your case — talk to it before working around it.

## Tests

- Run `npm test` before pushing.
- Add a Vitest spec for any new pure function in `lib/` and any non-trivial scorer.
- Skip tests for one-off scripts in `scripts/` and one-off migrations.

## Type-check + lint

- `npx tsc --noEmit` must be clean before pushing. CI will block otherwise.
- `npm run lint` — fix what you can, don't introduce new errors.

Treat the strict-mode lint errors (refs in render, setState in effect, conditional hooks) as actionable bugs — they're catching real React 19 anti-patterns even if the surface "works" today.

## Repo hygiene

- No commented-out code. If you removed something, remove it; git remembers.
- No "TODO" comments without an issue link. Either fix it now, or open an issue and link it.
- No `// removed: X` / `// previously did Y` archaeology comments. The diff and commit history are the archaeology.
- Don't add features for hypothetical future requirements. Three similar lines of code is better than a premature abstraction.
- When you delete a feature, also delete its dead helpers, tests, fixtures, and the `// kept for X" comments around it. Don't leave the carcass.

## When in doubt

Open the file's header comment. Read it. Match its tone, density, and conventions. The codebase has a strong implicit voice; preserving it matters more than your local taste.
