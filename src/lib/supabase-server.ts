// Server-side Supabase client
// Tries service role key first (bypasses RLS), falls back to anon key

import { createClient } from "@supabase/supabase-js"

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || ""
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ""
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""

// Lazy logger import to avoid circular deps at module init time
function getLogger() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("./logger").logger
}

export function getServiceClient() {
  if (!url) {
    getLogger().error("Supabase: NEXT_PUBLIC_SUPABASE_URL not set")
    return null
  }
  if (serviceKey) {
    return createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
  }
  if (anonKey) {
    getLogger().warn("Supabase: Using anon key (no service role key). Some operations may fail due to RLS.")
    return createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
  }
  getLogger().error("Supabase: No keys configured")
  return null
}

export function getAnonClient() {
  if (!url || !anonKey) return null
  return createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
}
