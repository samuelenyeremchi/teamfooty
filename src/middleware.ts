// Request ID middleware + body-size cap.
//
// Generates a short request correlation ID and attaches it to both the
// upstream request headers (so route handlers can read it) and the
// response headers (so support/observability tools can echo it back).
//
// An incoming `x-request-id` header is preserved — lets upstream
// proxies or clients propagate their own trace IDs.
//
// Also rejects oversized POST/PUT/PATCH bodies before any route handler
// parses them. TeamFooty's actual route bodies top out around ~5KB
// (squad saves, picks); 100KB is a generous ceiling that blocks
// abusive payloads (someone trying to hand a 4MB JSON to a serverless
// function to burn through the function-second budget) without
// touching real traffic.

import { NextRequest, NextResponse } from "next/server"

const MAX_BODY_BYTES = 100 * 1024 // 100 KB

export function middleware(request: NextRequest) {
  const existing = request.headers.get("x-request-id")
  const requestId = existing && existing.length <= 64 ? existing : crypto.randomUUID()

  // Body-size cap — header-only check (no body read). Edge runtime
  // can't safely read + replay the body, so we trust content-length;
  // chunked requests without the header bypass this and are caught
  // by Vercel's platform default (4.5MB) instead.
  const method = request.method
  if (method === "POST" || method === "PUT" || method === "PATCH") {
    const lenHeader = request.headers.get("content-length")
    const len = lenHeader ? Number(lenHeader) : 0
    if (Number.isFinite(len) && len > MAX_BODY_BYTES) {
      return NextResponse.json(
        { error: "Payload too large", code: "PAYLOAD_TOO_LARGE" },
        {
          status: 413,
          headers: { "x-request-id": requestId },
        },
      )
    }
  }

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
