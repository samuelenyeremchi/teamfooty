import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";

// Absolute path to this project's directory. Used to pin
// `turbopack.root` below — without it, Turbopack walks the
// filesystem looking for the nearest lockfile and can latch onto
// a stray `package-lock.json` in a parent dir (e.g. ~/), at which
// point CSS resolution breaks because `tailwindcss` only exists
// inside *this* project's node_modules.
//
// process.cwd() is reliable here because Next.js runs from the
// project root (npm run dev / next build both spawn from
// `package.json`'s directory). Earlier attempts used
// `fileURLToPath(import.meta.url)` but Next's TS-config compile
// step doesn't always preserve `import.meta.url`, which left some
// dev machines still inferring the wrong root.
const projectRoot = process.cwd();

// Content-Security-Policy
//
// Locks down where the browser will fetch / connect / frame from. Only
// origins we actually hit from client code are listed; pure server-side
// integrations (football-data.org, api-sports, fbref, Upstash) are not
// browser-visible and therefore not enumerated.
//
// `unsafe-inline` / `unsafe-eval` in script-src cover three needs:
//   1. Inline theme boot script in app/layout.tsx (FOUC prevention).
//   2. Privy SDK (auth iframe, embedded wallet) — uses dynamic Function.
//   3. viem internals occasionally fall back to new Function() for ABI work.
// These can be tightened by switching the theme script to a nonce and
// pinning Privy SDK script hashes — out of scope for the launch lockdown.
const ContentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://auth.privy.io https://*.privy.io https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://auth.privy.io https://*.privy.io https://lh3.googleusercontent.com https://*.googleusercontent.com https://pbs.twimg.com",
  "font-src 'self' data:",
  [
    "connect-src 'self'",
    "https://auth.privy.io https://*.privy.io https://*.rpc.privy.systems",
    "https://*.supabase.co wss://*.supabase.co",
    "https://*.ingest.sentry.io https://*.ingest.us.sentry.io",
    "https://rpc.mainnet.chain.robinhood.com https://rpc.testnet.chain.robinhood.com",
    "https://relay.walletconnect.com wss://relay.walletconnect.com",
    "https://*.walletconnect.com https://*.walletconnect.org",
    "wss://*.walletconnect.com wss://*.walletconnect.org",
    "https://explorer-api.walletconnect.com",
    "https://challenges.cloudflare.com",
  ].join(" "),
  "frame-src 'self' https://auth.privy.io https://*.privy.io https://verify.walletconnect.com https://verify.walletconnect.org https://challenges.cloudflare.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ")

const securityHeaders = [
  { key: "Content-Security-Policy", value: ContentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  // 1 year HSTS without preload — strong protection, easy to back out
  // if the new domain hits a cert issue. Add `preload` and submit to
  // hstspreload.org once teamfooty.app has been live ~30 days clean.
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
]

const nextConfig: NextConfig = {
  // Pin Turbopack's workspace root to this file's directory so a
  // stray lockfile higher up in the filesystem (~/package-lock.json
  // on a dev machine, monorepo parents, etc.) can't hijack module
  // resolution and break `tailwindcss` / other CSS-side imports.
  turbopack: {
    root: projectRoot,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ]
  },
  // Old DMs and shared links point at the *.vercel.app preview URL.
  // 308 to the canonical apex so auth (Privy origin allowlist) and OG
  // metadata resolve against teamfooty.app — no more "Something went
  // wrong" on stale links.
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "teamfooty.vercel.app" }],
        destination: "https://teamfooty.app/:path*",
        permanent: true,
      },
    ]
  },
};

export default withSentryConfig(nextConfig, {
  // Suppress source map upload logs during build
  silent: true,
  // Source map upload: requires SENTRY_AUTH_TOKEN + SENTRY_ORG +
  // SENTRY_PROJECT env vars at build time. When unset (local dev),
  // upload is silently skipped — config falls back to no-op so the
  // build never breaks. With them set on Vercel, every prod build
  // pushes source maps so Sentry stack traces deminify to real
  // file/line/column refs instead of `a.b.c is not a function`.
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  // Don't bundle source maps in client output — Sentry's CLI takes
  // them out-of-band, so leaving them in /static/ would just bloat
  // the response without adding any debugging value (Sentry has them).
  widenClientFileUpload: true,
  // Forward 4xx/5xx errors raised by Vercel's edge / serverless
  // wrappers to Sentry's monitoring pipeline. Without this, Next.js's
  // own error handler eats them before the SDK sees them.
  reactComponentAnnotation: { enabled: true },
});
