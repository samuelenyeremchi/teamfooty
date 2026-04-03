import { createClient } from "@supabase/supabase-js"
import { env, isSupabaseConfigured } from "./env"
import type { Database } from "@/types/database"

// Create Supabase client — returns null if not configured (demo mode)
export const supabase = isSupabaseConfigured()
  ? createClient<Database>(env.supabase.url, env.supabase.anonKey)
  : null

// Helper to check if we're in demo mode (no Supabase)
export function isDemoMode(): boolean {
  return supabase === null
}
