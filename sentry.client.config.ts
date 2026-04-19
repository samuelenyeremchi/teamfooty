// Sentry client-side configuration
// Set NEXT_PUBLIC_SENTRY_DSN in your environment to enable.
// Without DSN, Sentry is a no-op — safe to deploy without it.

import * as Sentry from "@sentry/nextjs"
import { scrubPii } from "@/lib/sentry-scrubber"

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,

    // Capture 10% of sessions as replays (for session replay feature)
    replaysSessionSampleRate: 0.1,
    // Always capture replays for sessions that include an error
    replaysOnErrorSampleRate: 1.0,

    // Trace 10% of requests for performance monitoring
    tracesSampleRate: 0.1,

    integrations: [
      Sentry.replayIntegration({
        // Replay captures DOM. Mask all text by default so collected replays
        // don't inadvertently surface emails / wallet addresses shown on-screen.
        maskAllText: true,
        blockAllMedia: true,
      }),
    ],

    beforeSend: scrubPii,
  })
}
