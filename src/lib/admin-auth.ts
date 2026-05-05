// Admin endpoint authorization + audit log.
// Accepts ADMIN_API_SECRET (preferred) or CRON_SECRET (legacy).
// Never accept any prefix of ADMIN_PRIVATE_KEY — the private key must
// only ever be used to sign transactions, not as an HTTP secret.

import { NextResponse } from "next/server"
import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"

export function isAdminSecretValid(secret: unknown): boolean {
  if (typeof secret !== "string" || secret.length === 0) return false
  const adminApi = process.env.ADMIN_API_SECRET
  const cron = process.env.CRON_SECRET
  if (adminApi && secret === adminApi) return true
  if (cron && secret === cron) return true
  return false
}

function classifySecret(secret: unknown): "admin_api" | "cron" | "unknown" {
  if (typeof secret !== "string" || secret.length === 0) return "unknown"
  if (process.env.ADMIN_API_SECRET && secret === process.env.ADMIN_API_SECRET) return "admin_api"
  if (process.env.CRON_SECRET && secret === process.env.CRON_SECRET) return "cron"
  return "unknown"
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

interface LogAdminActionOpts {
  req: Request
  endpoint: string
  payload: unknown
  secret: unknown
  status: number
  error?: string
}

/**
 * Write one row to `admin_audit_log`. Callers should `await` this before
 * returning the HTTP response — in serverless (Vercel) the function instance
 * can be torn down as soon as the response is sent, cancelling any DB write
 * still in flight. Don't fire-and-forget.
 *
 * The function itself swallows errors (audit failures shouldn't break ops);
 * the await just ensures the write completes before serverless teardown.
 */
export async function logAdminAction(opts: LogAdminActionOpts): Promise<void> {
  try {
    const db = getServiceClient()
    if (!db) return

    const ip = opts.req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
               opts.req.headers.get("x-real-ip") ||
               null
    const userAgent = opts.req.headers.get("user-agent") || null
    const requestId = opts.req.headers.get("x-request-id") || null

    let payloadHash: string | null = null
    try {
      const serialized = JSON.stringify(opts.payload ?? null)
      payloadHash = await sha256Hex(serialized)
    } catch {
      payloadHash = null
    }

    await db.from("admin_audit_log").insert({
      endpoint: opts.endpoint,
      secret_type: classifySecret(opts.secret),
      ip,
      user_agent: userAgent,
      payload_hash: payloadHash,
      result_status: opts.status,
      error: opts.error ?? null,
      request_id: requestId,
    })
  } catch (err) {
    logger.warn("admin audit log insert failed", {
      error: err instanceof Error ? err.message : String(err),
      endpoint: opts.endpoint,
    })
  }
}

/**
 * Wrap an authenticated admin handler so the audit row records the ACTUAL
 * final HTTP status and any error message. Uses try/finally so every return
 * path (including early returns and thrown errors) is accounted for.
 *
 * Usage:
 *   return auditAdminCall({ req, endpoint, body, secret }, async () => {
 *     // handler body — returns NextResponse
 *   })
 */
/**
 * Single entry point for admin endpoints — gates on the admin secret,
 * writes a 401 audit row + Unauthorized response on bad secret,
 * otherwise wraps the handler in `auditAdminCall` so the audit log
 * captures the final status. Replaces the ~12-line auth + audit block
 * that every admin route was duplicating.
 *
 * Usage:
 *   return requireAdmin({ req, endpoint, body }, async () => {
 *     // handler — returns NextResponse
 *   })
 */
export async function requireAdmin(
  meta: { req: Request; endpoint: string; body: { secret?: unknown } & Record<string, unknown> },
  handler: () => Promise<NextResponse>,
): Promise<NextResponse> {
  const secret = meta.body.secret
  if (!isAdminSecretValid(secret)) {
    await logAdminAction({
      req: meta.req, endpoint: meta.endpoint, payload: null, secret, status: 401, error: "Unauthorized",
    })
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  return auditAdminCall({ req: meta.req, endpoint: meta.endpoint, body: meta.body, secret }, handler)
}

export async function auditAdminCall<T extends NextResponse>(
  meta: { req: Request; endpoint: string; body: unknown; secret: unknown },
  handler: () => Promise<T>,
): Promise<T> {
  let status = 500
  let errorMsg: string | undefined
  try {
    const response = await handler()
    status = response.status
    return response
  } catch (err) {
    errorMsg = err instanceof Error ? err.message : String(err)
    throw err
  } finally {
    await logAdminAction({
      req: meta.req,
      endpoint: meta.endpoint,
      payload: meta.body,
      secret: meta.secret,
      status,
      error: errorMsg,
    })
  }
}
