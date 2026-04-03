// Environment variable access with fallbacks for development
// In dev mode, missing env vars won't crash — they'll use demo mode

export const env = {
  privy: {
    appId: process.env.NEXT_PUBLIC_PRIVY_APP_ID || "",
  },
  supabase: {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL || "",
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
  },
  chain: {
    id: parseInt(process.env.NEXT_PUBLIC_CHAIN_ID || "8453"),
    rpcUrl: process.env.NEXT_PUBLIC_BASE_RPC_URL || "https://mainnet.base.org",
  },
} as const

export function isSupabaseConfigured(): boolean {
  return (
    env.supabase.url !== "" &&
    !env.supabase.url.includes("placeholder") &&
    env.supabase.anonKey !== "" &&
    !env.supabase.anonKey.includes("placeholder")
  )
}

export function isPrivyConfigured(): boolean {
  return (
    env.privy.appId !== "" &&
    !env.privy.appId.includes("placeholder")
  )
}
