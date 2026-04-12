// Sentry server-side configuration (API routes, server components)
// Set SENTRY_DSN (or NEXT_PUBLIC_SENTRY_DSN) in your environment to enable.

import * as Sentry from "@sentry/nextjs"

const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    tracesSampleRate: 0.1,
  })
}
