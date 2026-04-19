"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { onServiceWorkerNavigate } from "@/lib/push-client"

/**
 * Listens for navigate messages from the service worker (fired on
 * notification click when a TeamFooty tab is already open) and routes
 * the user in-app instead of opening a new tab.
 *
 * Mounted once at the (app) layout so it's live on every authenticated
 * page.
 */
export function ServiceWorkerNavigator() {
  const router = useRouter()

  useEffect(() => {
    return onServiceWorkerNavigate((url) => {
      router.push(url)
    })
  }, [router])

  return null
}
