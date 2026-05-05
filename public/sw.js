// TeamFooty service worker.
// Handles Web Push events — displays notifications and routes clicks to
// the deep-link encoded in the payload.

self.addEventListener("install", (_event) => {
  // Activate the new SW immediately on first install — no need to wait
  // for all tabs to close.
  self.skipWaiting()
})

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener("push", (event) => {
  if (!event.data) return
  let payload
  try {
    payload = event.data.json()
  } catch (_err) {
    payload = { title: "TeamFooty", body: event.data.text() }
  }

  const title = payload.title || "TeamFooty"
  const options = {
    body: payload.body || "",
    icon: payload.icon || "/icon.svg",
    badge: payload.badge || "/icon.svg",
    tag: payload.tag || "teamfooty",  // coalesces multi-pushes same tag
    data: { url: payload.url || "/", ...(payload.data || {}) },
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const targetUrl = (event.notification.data && event.notification.data.url) || "/"

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      // If there's already a TeamFooty window open, focus it + navigate.
      for (const client of clientList) {
        const url = new URL(client.url)
        if (url.origin === self.location.origin) {
          if ("focus" in client) {
            client.focus()
            // Post a message the client can listen for to navigate in-app.
            if (client.postMessage) {
              client.postMessage({ type: "navigate", url: targetUrl })
            }
            return
          }
        }
      }
      // Otherwise open a new tab.
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl)
      }
    }),
  )
})
