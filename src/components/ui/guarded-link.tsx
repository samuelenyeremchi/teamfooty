"use client"

// Next.js <Link> wrapper that intercepts navigation when the app is in
// a "dirty" state (currently: the team builder has unsaved changes).
// Instead of navigating, it stashes the destination href in the store
// so the dirty surface can show a confirm modal before the user leaves.
//
// Drop-in replacement for `next/link` — supports the same props.

import Link, { type LinkProps } from "next/link"
import { usePathname } from "next/navigation"
import { forwardRef, type ReactNode, type MouseEvent } from "react"
import { useAppStore } from "@/lib/store"

interface GuardedLinkProps extends LinkProps {
  children: ReactNode
  className?: string
  "aria-label"?: string
}

export const GuardedLink = forwardRef<HTMLAnchorElement, GuardedLinkProps>(
  function GuardedLink({ onClick, href, ...rest }, ref) {
    const pathname = usePathname()
    const squadDirty = useAppStore((s) => s.squadDirty)
    const setPending = useAppStore((s) => s.setPendingNavigationHref)

    const handle = (e: MouseEvent<HTMLAnchorElement>) => {
      // Resolve the string form of href for path comparison + stash.
      const target = typeof href === "string" ? href : href.pathname ?? ""
      if (squadDirty && target && target !== pathname) {
        e.preventDefault()
        setPending(target)
        return
      }
      onClick?.(e)
    }

    return <Link ref={ref} href={href} onClick={handle} {...rest} />
  },
)
