import { NextResponse } from "next/server"
import { logger } from "./logger"

// Shared structured-error helpers. Extracted from /api/user/route.ts after
// the migration-030 mystery, where `String(err)` flattened a Supabase error
// object into "[object Object]" and hid the 42703 schema-drift code for hours.
//
// Rule: never stringify unknown errors. Always surface message + code + details
// + hint so schema drift, FK violations, and RLS denials are visible in the
// network tab and Sentry.
//
// Production guard: response bodies NEVER include stack traces or raw
// Supabase internals — those go to the logger only. Dev builds surface
// everything so debugging stays tight.

const IS_DEV = process.env.NODE_ENV !== "production"

type SupabaseLikeError = {
  message?: string
  code?: string
  details?: string | null
  hint?: string | null
}

export function serializeError(err: unknown): { message: string; payload: Record<string, unknown> } {
  if (err instanceof Error) {
    return { message: err.message, payload: { stack: err.stack } }
  }
  if (typeof err === "object" && err !== null) {
    const e = err as Record<string, unknown>
    const message = typeof e.message === "string" ? e.message : JSON.stringify(err)
    return { message, payload: e }
  }
  return { message: String(err), payload: {} }
}

// 500 response for an unknown caught error. Mirrors the /api/user fallback.
// In production we return `{ error }` only — the payload (which can include
// stack traces, SQL fragments, file paths) stays in the logger.
export function errorResponse(err: unknown, context: string, extra: Record<string, unknown> = {}): NextResponse {
  const { message, payload } = serializeError(err)
  logger.error(context, { error: message, ...extra, ...payload })
  const body: { error: string; payload?: Record<string, unknown> } = { error: message }
  if (IS_DEV) body.payload = payload
  return NextResponse.json(body, { status: 500 })
}

// 500 response for a Supabase query error. code/details/hint are safe to
// surface (they're the signal we want for schema drift debugging); we
// still gate details/hint in prod since they can echo SQL fragments.
export function supabaseErrorResponse(
  err: SupabaseLikeError,
  context: string,
  extra: Record<string, unknown> = {},
): NextResponse {
  logger.error(context, {
    code: err.code,
    message: err.message,
    details: err.details,
    hint: err.hint,
    ...extra,
  })
  const body: { error: string; code?: string; details?: string | null; hint?: string | null } = {
    error: err.message ?? "Database error",
    code: err.code,
  }
  if (IS_DEV) {
    body.details = err.details
    body.hint = err.hint
  }
  return NextResponse.json(body, { status: 500 })
}

