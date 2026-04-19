// Request ID middleware.
//
// Generates a short request correlation ID and attaches it to both the
// upstream request headers (so route handlers can read it) and the
// response headers (so support/observability tools can echo it back).
//
// An incoming `x-request-id` header is preserved — lets upstream
// proxies or clients propagate their own trace IDs.

import { NextRequest, NextResponse } from "next/server"

export function middleware(request: NextRequest) {
  const existing = request.headers.get("x-request-id")
  const requestId = existing && existing.length <= 64 ? existing : crypto.randomUUID()

  // Forward the id to the route handler by cloning headers and re-emitting.
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set("x-request-id", requestId)

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  response.headers.set("x-request-id", requestId)
  return response
}

// Run on every route except Next internals and static assets. The
// extension-based tail-match keeps middleware off every image, font, and
// stylesheet — middleware's job is request-id for pages + API, not assets.
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|avif|css|js|map|woff|woff2|ttf|eot|otf|txt|xml|json)$).*)",
  ],
}
