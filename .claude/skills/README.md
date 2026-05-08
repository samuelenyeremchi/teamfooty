# Project skills

Security-hardening skills for Claude Code, vendored from
[`suhailkakar/the-skills`](https://github.com/suhailkakar/the-skills) (MIT,
upstream LICENSE preserved as `UPSTREAM_LICENSE`).

Each skill is a `SKILL.md` with a symptom-based trigger in YAML frontmatter.
Claude Code auto-loads these when working in this repo and dispatches the
relevant one when its trigger matches the task at hand — e.g. opening a new
`route.ts` fires `api-route-hardening`, editing `.env` fires `secrets-and-env`.

## Installed (18)

| Skill | Trigger surface in this repo |
|---|---|
| `api-route-hardening` | every `src/app/api/**/route.ts` mutation |
| `auth-and-sessions` | Privy session wiring, cookie / JWT decisions |
| `authorization` | user-owned cards, lineups, marketplace listings (IDOR risk) |
| `caching-and-invalidation` | Upstash Redis usage |
| `data-privacy` | email + wallet PII, account export/delete |
| `database-query-safety` | Supabase queries (Postgres + RPC) |
| `error-handling` | every try/catch + API error response |
| `input-validation` | zod-validated bodies, query params, form data |
| `jobs-and-queues` | `src/app/api/cron/**` routes |
| `migrations-and-schema` | Supabase migrations |
| `observability` | Sentry instrumentation |
| `production-readiness` | pre-launch hardening for the May 2026 cutover |
| `reliability-patterns` | football-data.org integration, retry / circuit-break |
| `rsc-boundaries` | Next.js 16 App Router server / client splits |
| `secrets-and-env` | every API key, every `NEXT_PUBLIC_` decision |
| `testing-strategy` | vitest test surfaces |
| `transactions-and-consistency` | pack opening, marketplace fees, balance writes |
| `webhooks` | push subscribe, Privy callbacks |

## Skipped (2)

| Skill | Why skipped |
|---|---|
| `llm-endpoint-safety` | No LLM endpoints in the app |
| `file-uploads` | No user uploads (avatars come from Privy) |

Re-add either by copying the folder from upstream if those features land later.

## How they're picked up

Claude Code loads project-local skills from `.claude/skills/<name>/SKILL.md`.
No build step, no runtime dependency — these are pure guidance documents that
shape Claude's recommendations in this repo and don't run any code themselves.

## Updating

To pull a fresh copy from upstream:

```bash
cd /tmp && git clone --depth 1 https://github.com/suhailkakar/the-skills.git
# review the diff, then copy the relevant skill dir into .claude/skills/
```
