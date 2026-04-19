// Server-side auth verification
// Verifies Privy JWT tokens on API routes
// Prevents unauthorized access — caller must be who they claim to be

import { PrivyClient } from "@privy-io/server-auth"
import { logger } from "./logger"

const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID || ""
const PRIVY_APP_SECRET = process.env.PRIVY_APP_SECRET || ""

let privyClient: PrivyClient | null = null

function getPrivyClient(): PrivyClient | null {
  if (!PRIVY_APP_ID || !PRIVY_APP_SECRET) return null
  if (!privyClient) {
    privyClient = new PrivyClient(PRIVY_APP_ID, PRIVY_APP_SECRET)
  }
  return privyClient
}

export interface AuthResult {
  authenticated: boolean
  privyId: string | null
  error?: string
}

// Verify the Privy auth token from request headers
// Client sends: Authorization: Bearer <privy-token>
export async function verifyAuth(request: Request): Promise<AuthResult> {
  const authHeader = request.headers.get("authorization")

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { authenticated: false, privyId: null, error: "Missing authorization header" }
  }

  const token = authHeader.replace("Bearer ", "")

  const client = getPrivyClient()
  if (!client) {
    // Dev-only fallback. Anything that is NOT "development" (production,
    // preview, test, undefined NODE_ENV, anything else) fails closed — prevents
    // a misconfigured deploy from silently granting authenticated-but-anonymous
    // access.
    if (process.env.NODE_ENV !== "development") {
      logger.error("Privy server auth not configured — rejecting request", { nodeEnv: process.env.NODE_ENV })
      return { authenticated: false, privyId: null, error: "Auth not configured" }
    }
    logger.warn("Privy server auth not configured — dev-mode fallback (no ownership enforcement)")
    return { authenticated: true, privyId: "unverified" }
  }

  try {
    const claims = await client.verifyAuthToken(token)
    return { authenticated: true, privyId: claims.userId }
  } catch (err) {
    return { authenticated: false, privyId: null, error: "Invalid token" }
  }
}

// Rate limiting moved to src/lib/rate-limit.ts (Upstash-backed, sliding window,
// with in-memory fallback when Upstash credentials aren't configured).
