// Server-side Supabase client
// Tries service role key first (bypasses RLS), falls back to anon key

import { createClient } from "@supabase/supabase-js"

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || ""
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ""
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""

export function getServiceClient() {
  if (!url) {
    console.error("Supabase: NEXT_PUBLIC_SUPABASE_URL not set")
    return null
  }
  // Try service role key first
  if (serviceKey) {
    return createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
  }
  // Fall back to anon key (won't bypass RLS but at least connects)
  if (anonKey) {
    console.warn("Supabase: Using anon key (no service role key). Some operations may fail due to RLS.")
    return createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
  }
  console.error("Supabase: No keys configured")
  return null
}

export function getAnonClient() {
  if (!url || !anonKey) return null
  return createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
}
