import { Navbar } from "@/components/ui/navbar"

export default function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen">
      <Navbar />
      <main className="pt-16 pb-20 md:pb-8">
        {children}
      </main>
    </div>
  )
}
