// Client-side Web Push helpers. Register the service worker, request
// permission, subscribe via PushManager, and POST the subscription to
// /api/push/subscribe. Safe to call multiple times — idempotent.

"use client"

function urlBase64ToUint8Array(base64: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4)
  const padded = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/")
  const raw = atob(padded)
  const buffer = new ArrayBuffer(raw.length)
  const view = new Uint8Array(buffer)
  for (let i = 0; i < raw.length; i++) view[i] = raw.charCodeAt(i)
  return buffer
}

export function isPushSupported(): boolean {
  if (typeof window === "undefined") return false
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  )
}

export function currentPermission(): NotificationPermission | "unsupported" {
  if (!isPushSupported()) return "unsupported"
  return Notification.permission
}

// iOS detection. iPadOS 13+ identifies as "MacIntel" with multi-touch,
// so the userAgent + touch combo is the most reliable cross-device check
// without dragging in a UA-parsing dependency.
export function isIOS(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false
  const ua = navigator.userAgent
  if (/iPad|iPhone|iPod/.test(ua)) return true
  return navigator.maxTouchPoints > 1 && /MacIntel/.test(navigator.platform)
}

// True when the page is running as an installed PWA. iOS exposes this
// via the legacy `navigator.standalone`; everywhere else uses the
// standardised display-mode media query.
export function isPwaInstalled(): boolean {
  if (typeof window === "undefined") return false
  if (window.matchMedia?.("(display-mode: standalone)").matches) return true
  const nav = navigator as Navigator & { standalone?: boolean }
  return nav.standalone === true
}

// Web Push on iOS Safari is gated behind "Add to Home Screen" + iOS
// 16.4+. When `isPushSupported()` is false on iOS, the right answer
// isn't to silently hide the UI — it's to surface an "install the
// PWA" prompt so the user knows there's a path to alerts.
export function needsIOSPwaInstall(): boolean {
  return isIOS() && !isPwaInstalled() && !isPushSupported()
}

async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isPushSupported()) return null
  try {
    // Check if already registered — avoids re-registering on every hook render.
    const existing = await navigator.serviceWorker.getRegistration("/sw.js")
    if (existing) return existing
    return await navigator.serviceWorker.register("/sw.js")
  } catch (err) {
    console.warn("SW registration failed", err)
    return null
  }
}

export interface SubscribeResult {
  ok: boolean
  reason?: "unsupported" | "denied" | "vapid-missing" | "sw-failed" | "subscribe-failed" | "api-failed"
}

/**
 * Full subscription flow. Intended to be triggered from a user gesture
 * (button click) — some browsers reject permission requests that aren't.
 *
 * Steps:
 *   1. SW register
 *   2. Permission request (no-op if already granted)
 *   3. PushManager.subscribe
 *   4. POST /api/push/subscribe with userId + subscription
 */
export async function subscribeToPush(
  userId: string,
  authFetch: (url: string, init?: RequestInit) => Promise<Response>,
): Promise<SubscribeResult> {
  if (!isPushSupported()) {
    console.warn("[push] unsupported: no ServiceWorker / PushManager / Notification")
    return { ok: false, reason: "unsupported" }
  }

  const vapidPublic = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  if (!vapidPublic) {
    console.warn("[push] NEXT_PUBLIC_VAPID_PUBLIC_KEY missing in client bundle — confirm env var is set and Vercel has redeployed since")
    return { ok: false, reason: "vapid-missing" }
  }

  const reg = await registerServiceWorker()
  if (!reg) {
    console.warn("[push] service worker registration failed")
    return { ok: false, reason: "sw-failed" }
  }

  if (Notification.permission !== "granted") {
    const result = await Notification.requestPermission()
    if (result !== "granted") {
      console.warn("[push] permission denied", { result })
      return { ok: false, reason: "denied" }
    }
  }

  let subscription: PushSubscription | null
  try {
    subscription = await reg.pushManager.getSubscription()
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublic),
      })
    }
  } catch (err) {
    console.warn("[push] PushManager.subscribe failed", err)
    return { ok: false, reason: "subscribe-failed" }
  }

  const json = subscription.toJSON() as {
    endpoint: string
    keys: { p256dh: string; auth: string }
  }

  try {
    const res = await authFetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, subscription: json }),
    })
    if (!res.ok) {
      const body = await res.text().catch(() => "(no body)")
      console.warn("[push] /api/push/subscribe rejected", { status: res.status, body })
      return { ok: false, reason: "api-failed" }
    }
    return { ok: true }
  } catch (err) {
    console.warn("[push] POST /api/push/subscribe threw", err)
    return { ok: false, reason: "api-failed" }
  }
}

/**
 * Tear down: tell the browser to unsubscribe + tell the server to mark
 * the subscription disabled. Use on "Turn off notifications" in settings.
 */
export async function unsubscribeFromPush(
  authFetch: (url: string, init?: RequestInit) => Promise<Response>,
): Promise<boolean> {
  if (!isPushSupported()) return false
  try {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js")
    if (!reg) return true
    const sub = await reg.pushManager.getSubscription()
    if (!sub) return true
    const endpoint = sub.endpoint
    await sub.unsubscribe()
    await authFetch(`/api/push/subscribe?endpoint=${encodeURIComponent(endpoint)}`, {
      method: "DELETE",
    })
    return true
  } catch (err) {
    console.warn("unsubscribeFromPush failed", err)
    return false
  }
}

// Navigation bridge: the SW postMessages { type: 'navigate', url } on
// notification click if a TeamFooty tab is already open. The client wires
// this to the router so clicks deep-link without opening a new tab.
export function onServiceWorkerNavigate(handler: (url: string) => void): () => void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return () => {}
  }
  const listener = (event: MessageEvent) => {
    const data = event.data
    if (data && data.type === "navigate" && typeof data.url === "string") {
      handler(data.url)
    }
  }
  navigator.serviceWorker.addEventListener("message", listener)
  return () => navigator.serviceWorker.removeEventListener("message", listener)
}
