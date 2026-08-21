"use client"

// Quick Actions — the right-rail card with 4 stable jumps into the
// app's primary surfaces. The "Tune starting XI" action takes a
// `startersAssigned` count from the parent to surface vacancy ("3
// slots vacant") versus locked state.
//
// All other rows are static — same destination + label every render.

import Link from "next/link"
import { Users as UsersIcon, Store, Package, ChevronRight } from "lucide-react"

export function QuickActions({ startersAssigned }: { startersAssigned: number }) {
  const vacant = 8 - startersAssigned
  return (
    <section className="tf-card p-5">
      <h3 className="font-display text-[22px] mb-3.5">Quick actions</h3>
      <div className="flex flex-col gap-1.5">
        <QuickAction
          href="/team"
          icon={<UsersIcon className="w-4 h-4" />}
          label="Tune starting XI"
          sub={vacant <= 0 ? "Squad locked" : `${vacant} slot${vacant === 1 ? "" : "s"} vacant`}
        />
        <QuickAction
          href="/marketplace"
          icon={<Store className="w-4 h-4" />}
          label="Browse market"
          sub="Find undervalued picks"
        />
        {/* Forge is out of launch scope and cannot settle on-chain yet
            (see FORGE_ENABLED in src/lib/burn.ts), so it doesn't get a
            shortcut on the dashboard. */}
        <QuickAction
          href="/team"
          icon={<UsersIcon className="w-4 h-4" />}
          label="Set your lineup"
          sub="Before the gameweek locks"
        />
        {/* The barter shortcut is gone with the barter tab (migration
            079): swaps moved cards between wallets with nothing on-chain
            to settle them. It comes back when a two-way swap does. */}
        <QuickAction
          href="/shop"
          icon={<Package className="w-4 h-4" />}
          label="Buy a pack"
          sub="Starter, UCL, Thursday drops"
        />
      </div>
    </section>
  )
}

function QuickAction({ href, icon, label, sub }: { href: string; icon: React.ReactNode; label: string; sub: string }) {
  return (
    <Link
      href={href}
      className="hover-lift flex items-center gap-3 p-2.5 rounded-md border border-transparent"
    >
      <div className="w-8 h-8 rounded-sm bg-surface-elevated border border-border-subtle flex items-center justify-center text-text-secondary">
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[14px] font-medium text-text-primary truncate">{label}</div>
        <div className="text-[11px] text-muted truncate">{sub}</div>
      </div>
      <ChevronRight className="w-3.5 h-3.5 text-muted flex-shrink-0" />
    </Link>
  )
}
