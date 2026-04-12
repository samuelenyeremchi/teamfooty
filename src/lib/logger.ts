// Structured logger for server-side API routes
// Outputs JSON in production (for log aggregators), human-readable in dev.
// Error-level logs are forwarded to Sentry when SENTRY_DSN is configured.
//
// Usage: logger.info("Pack claimed", { userId, cardCount: 11 })
//        logger.error("Mint failed", { userId, error: err.message })

type LogLevel = "debug" | "info" | "warn" | "error"

interface LogContext {
  [key: string]: unknown
}

const isDev = process.env.NODE_ENV !== "production"

function log(level: LogLevel, message: string, context?: LogContext) {
  const ts = new Date().toISOString()

  if (isDev) {
    const prefix = level === "error" ? "ERROR" : level === "warn" ? "WARN " : level === "debug" ? "DEBUG" : "INFO "
    const contextStr = context ? " " + JSON.stringify(context) : ""
    const logFn = level === "error" ? console.error : level === "warn" ? console.warn : console.log
    logFn(`[${ts}] ${prefix} ${message}${contextStr}`)
  } else {
    // Structured JSON for production log aggregation (Vercel, Datadog, etc.)
    const logFn = level === "error" ? console.error : level === "warn" ? console.warn : console.log
    logFn(JSON.stringify({ ts, level, message, ...context }))
  }

  // Forward errors to Sentry (server-side only, no-op if DSN not set)
  if (level === "error" && typeof window === "undefined") {
    try {
      // Dynamic require to avoid bundling Sentry on the client
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Sentry = require("@sentry/nextjs")
      Sentry.captureMessage(message, {
        level: "error",
        extra: context,
      })
    } catch {
      // Sentry not available — silently ignore
    }
  }
}

export const logger = {
  debug: (msg: string, ctx?: LogContext) => log("debug", msg, ctx),
  info:  (msg: string, ctx?: LogContext) => log("info",  msg, ctx),
  warn:  (msg: string, ctx?: LogContext) => log("warn",  msg, ctx),
  error: (msg: string, ctx?: LogContext) => log("error", msg, ctx),
}
