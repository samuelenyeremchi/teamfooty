// Public environment variables — Zod-validated at module load.
//
// Behaviour:
//   Production: required vars (Privy + Supabase) MUST be set. If any
//     are missing, the module throws on import — surfacing the gap at
//     boot rather than letting the app drift into demo mode and 401
//     every authenticated request.
//   Development: missing vars are tolerated and logged so localhost
//     without a complete .env still boots in demo mode (the legacy
//     behaviour). The same isPrivyConfigured() helper drives the demo
//     branches in providers/auth.
//
// Server-only secrets (SUPABASE_SERVICE_ROLE_KEY, PRIVY_APP_SECRET,
// CRON_SECRET, etc.) are intentionally NOT in this module — they're
// read directly by the server modules that need them so they never
// ship to the client. The audit gap was specifically the silent
// demo-mode fallback on the public set.

import { z } from "zod"

const isProduction = process.env.NODE_ENV === "production"

// Duplicated from contracts.ts rather than imported. contracts.ts
// pulls in ABIs and viem chain objects, and this module is evaluated
// at the top of every server and client entry point — importing it
// here would drag the whole contract layer into the boot path. Two
// string literals are the cheaper coupling. `env.spec.ts` asserts
// they still match the real chain definitions.
const ROBINHOOD_MAINNET_ID = "4663"
const ROBINHOOD_TESTNET_ID = "46630"

// All values default to empty string so dev environments without a
// full .env still pass schema validation. The required-in-prod check
// below enforces presence when it actually matters.
const publicSchema = z.object({
  NEXT_PUBLIC_PRIVY_APP_ID: z.string().default(""),
  NEXT_PUBLIC_SUPABASE_URL: z.string().default(""),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().default(""),
  // The only two chains this app has ever been able to talk to.
  //
  // This used to be `regex(/^\d+$/).default("8453")` — any number
  // passed, and the default was BASE MAINNET, left over from the
  // pre-Robinhood build. Nothing read it (`env.chain` had zero
  // consumers), but it sat there as a landmine: the next person to
  // reach for a chain id would have got Base.
  //
  // An enum instead of a number, because "is it numeric" was never
  // the question. A typo'd chain id silently resolves to testnet in
  // ACTIVE_CHAIN, which in production means every transaction goes to
  // a network where the contracts do not exist — failures that look
  // like bugs rather than like a config error. Catch it at boot.
  NEXT_PUBLIC_CHAIN_ID: z
    .enum([ROBINHOOD_MAINNET_ID, ROBINHOOD_TESTNET_ID], {
      message: `must be ${ROBINHOOD_MAINNET_ID} (Robinhood mainnet) or ${ROBINHOOD_TESTNET_ID} (Robinhood testnet)`,
    })
    .default(ROBINHOOD_TESTNET_ID),

  NEXT_PUBLIC_CARDS_CONTRACT: z.string().default(""),
  NEXT_PUBLIC_USDG_CONTRACT: z.string().default(""),
  NEXT_PUBLIC_REWARDS_POOL_CONTRACT: z.string().default(""),
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: z.string().default(""),
})

const parsed = publicSchema.safeParse({
  NEXT_PUBLIC_PRIVY_APP_ID: process.env.NEXT_PUBLIC_PRIVY_APP_ID,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_CHAIN_ID: process.env.NEXT_PUBLIC_CHAIN_ID,
  NEXT_PUBLIC_CARDS_CONTRACT: process.env.NEXT_PUBLIC_CARDS_CONTRACT,
  NEXT_PUBLIC_USDG_CONTRACT: process.env.NEXT_PUBLIC_USDG_CONTRACT,
  NEXT_PUBLIC_REWARDS_POOL_CONTRACT: process.env.NEXT_PUBLIC_REWARDS_POOL_CONTRACT,
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
})

if (!parsed.success) {
  // Schema-level failure means a value didn't even pass type coercion
  // (e.g. CHAIN_ID set to "abc"). Always loud — this is a real bug.
  const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n")
  throw new Error(`Invalid public environment variables:\n${issues}`)
}

// Required-in-production check. Empty strings are tolerated in dev so
// localhost can still boot in demo mode without a full .env, but in
// production they're a fatal misconfiguration — Privy auth and
// Supabase queries can't possibly work.
if (isProduction) {
  const REQUIRED_IN_PROD = [
    "NEXT_PUBLIC_PRIVY_APP_ID",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  ] as const
  const missing = REQUIRED_IN_PROD.filter((k) => parsed.data[k] === "")
  if (missing.length > 0) {
    throw new Error(
      `Missing required production environment variables: ${missing.join(", ")}.\n` +
      `Set these in Vercel → Settings → Environment Variables → Production.`,
    )
  }
}

// Stable export shape — kept identical to the previous env.ts so
// callers (privy-provider, auth, auth-fetch, layouts) don't change.
export const env = {
  privy: {
    appId: parsed.data.NEXT_PUBLIC_PRIVY_APP_ID,
  },
  supabase: {
    url: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: parsed.data.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  },
} as const

/**
 * Privy app-id shape.
 *
 * Privy issues a 24-25 character lowercase alphanumeric id. The check
 * is a shape test, not a validity test — it cannot tell a real id from
 * a well-formed fake — but it catches the two ways this goes wrong in
 * practice: an empty value, and a hand-written placeholder.
 *
 * Why it matters more than it looks: `/how-to-play` is a static page
 * that mounts the provider at build time, and Privy throws
 * synchronously on a malformed id. Without this guard a wrong
 * environment variable doesn't degrade auth — it fails the entire
 * production build, on a marketing page that doesn't use auth at all.
 *
 * Failing shape means the app renders unwrapped and says auth is
 * unavailable, which is what a bad credential should look like.
 */
const PRIVY_APP_ID_SHAPE = /^[a-z0-9]{20,32}$/

export function isPrivyConfigured(): boolean {
  const id = env.privy.appId
  if (!id || id.includes("placeholder")) return false
  return PRIVY_APP_ID_SHAPE.test(id)
}
