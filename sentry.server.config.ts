// Sentry server-side configuration (API routes, server components)
// Set SENTRY_DSN (or NEXT_PUBLIC_SENTRY_DSN) in your environment to enable.

import * as Sentry from "@sentry/nextjs"
import { scrubPii } from "@/lib/sentry-scrubber"

const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    tracesSampleRate: 0.1,
    beforeSend: scrubPii,
    beforeBreadcrumb: (breadcrumb) => {
      // Scrub breadcrumbs of anything that looks like PII. Cheap insurance
      // — most breadcrumbs are HTTP calls whose URLs may carry userId query
      // params or emails in request bodies we don't fully control.
      if (breadcrumb.data) {
        for (const k of ["email", "wallet_address", "walletAddress", "privy_id", "privyId", "userId", "user_id"]) {
          if (k in breadcrumb.data) breadcrumb.data[k] = "[REDACTED]"
        }
      }
      return breadcrumb
    },
  })
}
