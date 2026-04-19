// Sentry edge runtime configuration (middleware)
import * as Sentry from "@sentry/nextjs"
import { scrubPii } from "@/lib/sentry-scrubber"

const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    tracesSampleRate: 0.1,
    beforeSend: scrubPii,
  })
}
