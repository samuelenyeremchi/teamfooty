"use client"

// Per-page header — the v2 "Topbar" pattern. Breadcrumb eyebrow above
// an italic-serif title, optional muted subtitle below, and an actions
// slot on the right. Used on Home / Team / Market / Profile for the
// desktop layout; mobile hides the eyebrow row and collapses padding.

import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

interface PageHeaderProps {
  breadcrumb?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  className?: string
}

export function PageHeader({ breadcrumb, title, subtitle, actions, className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        "flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 px-5 md:px-10 pt-6 md:pt-8 pb-5 border-b border-border-subtle",
        className,
      )}
    >
      <div className="min-w-0">
        {breadcrumb && <div className="eyebrow mb-2">{breadcrumb}</div>}
        <h1 className="serif font-normal leading-none tracking-tight text-text-primary text-3xl md:text-[44px]">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-2.5 text-text-secondary text-sm md:text-[14px] leading-snug">
            {subtitle}
          </p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2.5 flex-shrink-0">{actions}</div>}
    </header>
  )
}
