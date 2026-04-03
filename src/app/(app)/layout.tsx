"use client"

import { Navbar } from "@/components/ui/navbar"
import { ErrorBoundary } from "@/components/ui/error-boundary"
import { useAuthSync } from "@/lib/auth-sync"

export default function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  useAuthSync()

  return (
    <div className="min-h-screen">
      <Navbar />
      <main className="pt-16 pb-20 md:pb-8">
        <ErrorBoundary>
          {children}
        </ErrorBoundary>
      </main>
    </div>
  )
}
