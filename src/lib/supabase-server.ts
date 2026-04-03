// Server-side Supabase client with service role key
// This bypasses RLS — only use from API routes, never from client

import { createClient } from "@supabase/supabase-js"

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || ""
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ""
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""

// Service role client for API routes (bypasses RLS)
export function getServiceClient() {
  if (!url || !serviceKey) return null
  return createClient(url, serviceKey)
}

// Anon client for server-side reads (respects RLS)
export function getAnonClient() {
  if (!url || !anonKey) return null
  return createClient(url, anonKey)
}
