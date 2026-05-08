// fetch with timeout — wraps the global fetch with an AbortController so
// a hung upstream (football-data, api-sports, fbref) can't pin a Vercel
// function for the full 60s execution budget. Honours a caller-supplied
// signal too, so we compose cleanly with route-level cancellation.
//
// On timeout we throw an Error whose message includes the elapsed
// budget and the URL — easier to spot in logs than the bare AbortError.

import { logger } from "./logger"

interface FetchWithTimeoutInit extends RequestInit {
  /** Per-call timeout in milliseconds. Defaults to 15s. */
  timeoutMs?: number
}

export async function fetchWithTimeout(
  url: string | URL,
  init: FetchWithTimeoutInit = {},
): Promise<Response> {
  const { timeoutMs = 15_000, signal: callerSignal, ...rest } = init

  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort(new Error(`fetch timeout after ${timeoutMs}ms: ${String(url)}`))
  }, timeoutMs)

  if (callerSignal) {
    if (callerSignal.aborted) controller.abort(callerSignal.reason)
    else callerSignal.addEventListener("abort", () => controller.abort(callerSignal.reason))
  }

  try {
    return await fetch(url, { ...rest, signal: controller.signal })
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      logger.warn("fetchWithTimeout aborted", { url: String(url), timeoutMs })
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}
