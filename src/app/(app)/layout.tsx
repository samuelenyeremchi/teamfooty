"use client"

import { Navbar } from "@/components/ui/navbar"
import { useAuthSync } from "@/lib/auth-sync"

export default function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Syncs Privy auth → Zustand store → Supabase
  useAuthSync()

  return (
    <div className="min-h-screen">
      <Navbar />
      <main className="pt-16 pb-20 md:pb-8">
        {children}
      </main>
    </div>
  )
}
