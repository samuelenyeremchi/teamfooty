// Web Push dispatcher.
//
// Called from notifyUser() — fans out a notification to every active
// push subscription for the target user. Uses the free web-push package;
// no external service. Failures are logged but never propagated — push
// is best-effort, the canonical notification row is still written.
//
// VAPID keys are shared with the browser (public) and the server (private).
// Generate once locally with:
//   npx web-push generate-vapid-keys
// Then store:
//   NEXT_PUBLIC_VAPID_PUBLIC_KEY=<public>
//   VAPID_PRIVATE_KEY=<private>
//   VAPID_CONTACT=mailto:you@example.com
// in Vercel env. The public key is safe to expose to the client.

import "server-only"

import webpush from "web-push"
import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"

let vapidConfigured = false

function configureVapid(): boolean {
  if (vapidConfigured) return true
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  const contact = process.env.VAPID_CONTACT || "mailto:admin@teamfooty.app"
  if (!publicKey || !privateKey) {
    return false
  }
  try {
    webpush.setVapidDetails(contact, publicKey, privateKey)
    vapidConfigured = true
    return true
  } catch (err) {
    logger.error("Failed to configure VAPID", { error: err instanceof Error ? err.message : String(err) })
    return false
  }
}

export function isPushConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY,
  )
}

export interface PushPayload {
  title: string
  body: string
  tag?: string                       // coalesces multiple pushes with same tag
  url?: string                       // deep-link target on click
  icon?: string
  badge?: string
  data?: Record<string, unknown>
}

/**
 * Send a push to every active subscription for a user. Returns the number
 * of endpoints that accepted the payload. Stale subscriptions (410 Gone
 * or 404) are disabled in-place. All other errors are logged + swallowed.
 */
export async function dispatchPushToUser(
  userId: string,
  payload: PushPayload,
): Promise<{ sent: number; disabled: number }> {
  if (!configureVapid()) {
    // No VAPID config — push is opt-in infrastructure, not a hard requirement.
    return { sent: 0, disabled: 0 }
  }

  const db = getServiceClient()
  if (!db) return { sent: 0, disabled: 0 }

  const { data: subs, error } = await db
    .from("user_push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", userId)
    .is("disabled_at", null)

  if (error) {
    logger.warn("push: failed to load subscriptions", { userId, error: error.message })
    return { sent: 0, disabled: 0 }
  }
  if (!subs || subs.length === 0) return { sent: 0, disabled: 0 }

  const body = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag,
    url: payload.url || "/",
    icon: payload.icon || "/icon.svg",
    badge: payload.badge || "/icon.svg",
    data: payload.data || {},
  })

  let sent = 0
  let disabled = 0

  await Promise.all(subs.map(async (sub) => {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint as string,
          keys: { p256dh: sub.p256dh as string, auth: sub.auth as string },
        },
        body,
        { TTL: 60 * 60 * 12 },  // 12h — if device is offline longer, drop it
      )
      sent++
      // Best-effort "last used" update. Not transactional.
      void db
        .from("user_push_subscriptions")
        .update({ last_used_at: new Date().toISOString() })
        .eq("id", sub.id as string)
    } catch (err) {
      const statusCode = (err as { statusCode?: number } | null)?.statusCode
      if (statusCode === 404 || statusCode === 410) {
        // Endpoint is gone (uninstalled, permission revoked). Disable so we
        // stop trying on every future dispatch.
        await db
          .from("user_push_subscriptions")
          .update({ disabled_at: new Date().toISOString() })
          .eq("id", sub.id as string)
        disabled++
      } else {
        logger.warn("push: send failed", {
          userId,
          subscriptionId: sub.id,
          statusCode,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }
  }))

  return { sent, disabled }
}
