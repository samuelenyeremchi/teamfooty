// Edge proxy: geofence + request-ID + body-size cap.
//
// File is named `proxy.ts` per the Next 16 file-convention rename
// (`middleware.ts` was deprecated in 16.x). Export name + signature
// unchanged. The edge runtime invokes this on every request matched
// by the `config.matcher` regex below.
//
// Three responsibilities, executed in order:
//
//   1. Geofence — reject requests from jurisdictions where active
//      enforcement makes operating risky (UK GC, French ANJ,
//      German GlüNeuRStV, Dutch KSA), US states with DFS bans, and
//      UN/EU/US/UK sanctions regions. Policy lives in
//      lib/geo-block.ts so the ToS list and the runtime check
//      can't drift. Blocked requests get redirected to /restricted
//      with a small disclosure page.
//
//   2. Request correlation ID — generated (or preserved from
//      x-request-id) and forwarded to route handlers + response
//      headers for support/observability.
//
//   3. Body-size cap — header-only check on POST/PUT/PATCH. Real
//      payloads top out around 5KB; 100KB blocks abuse without
//      touching real traffic.

import { NextRequest, NextResponse } from "next/server"
import { geoPolicy, isExemptPath } from "@/lib/geo-block"

const MAX_BODY_BYTES = 100 * 1024 // 100 KB

export function proxy(request: NextRequest) {
  const existing = request.headers.get("x-request-id")
  const requestId = existing && existing.length <= 64 ? existing : crypto.randomUUID()

  // --- Geofence -------------------------------------------------
  // Vercel sets x-vercel-ip-country and x-vercel-ip-country-region
  // on every request. We trust those at the edge — spoofing them
  // requires controlling our infrastructure. Local dev doesn't
  // populate these, so the check is a no-op locally.
  const country = request.headers.get("x-vercel-ip-country")
  const region = request.headers.get("x-vercel-ip-country-region")
  const pathname = request.nextUrl.pathname

  if (!isExemptPath(pathname)) {
    const policy = geoPolicy(country, region)
    if (policy.blocked) {
      // Browser navigations → redirect to /restricted page (so the
      // user sees a disclosure, not a JSON blob). API calls get a
      // JSON 451 so client code can show its own surface.
      const isApi = pathname.startsWith("/api/")
      if (isApi) {
        return NextResponse.json(
          {
            error: "Service unavailable in your region",
            code: "GEO_BLOCKED",
            reason: policy.reason,
          },
          {
            status: 451,
            headers: { "x-request-id": requestId },
          },
        )
      }
      const restrictedUrl = new URL("/restricted", request.url)
      if (policy.reason) restrictedUrl.searchParams.set("r", policy.reason)
      return NextResponse.redirect(restrictedUrl, { status: 307 })
    }
  }

  // --- Body-size cap -------------------------------------------
  // Header-only check (no body read). Edge runtime can't safely
  // read + replay the body, so we trust content-length; chunked
  // requests without the header bypass this and are caught by
  // Vercel's platform default (4.5MB) instead.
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

  // --- Request ID ----------------------------------------------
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
