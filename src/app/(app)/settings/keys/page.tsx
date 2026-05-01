"use client"

// /settings/keys — wallet address + recovery phrase reveal.
//
// The wallet address is public-info (always visible, copyable). The
// recovery phrase reveal goes through Privy's secure export flow,
// which already handles email/passkey verification, modal lifecycle,
// and timed auto-hide inside its own iframe — the phrase never
// touches our DOM.
//
// FUTURE — once password-based sign-in ships, viewing the recovery
// phrase / private key will additionally require entering the
// account password before Privy's export modal opens. See
// docs/AUTH_PASSWORD.md.

import { useState } from "react"
import Link from "next/link"
import { ChevronLeft, AlertTriangle, Copy, Check } from "lucide-react"
import { usePrivy } from "@privy-io/react-auth"
import { Button } from "@/components/ui/button"
import { ConfirmModal } from "@/components/ui/confirm-modal"
import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { cn } from "@/lib/utils"

export default function KeysPage() {
  const { isAuthenticated, login } = useAuth()
  const { walletAddress } = useAppStore()
  const privy = usePrivy()

  const [copied, setCopied] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  if (!isAuthenticated) {
    return (
      <div className="max-w-md mx-auto p-8 text-center pt-24">
        <p className="text-muted mb-4">Sign in to access account keys.</p>
        <Button onClick={login}>Sign in</Button>
      </div>
    )
  }

  const handleCopy = async () => {
    if (!walletAddress) return
    try {
      await navigator.clipboard.writeText(walletAddress)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard not available (insecure context, perms) — fail silently.
    }
  }

  const handleExport = async () => {
    setConfirmOpen(false)
    setExporting(true)
    setExportError(null)
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const fn = (privy as any).exportWallet
      if (typeof fn === "function") {
        await fn()
      } else {
        setExportError(
          "Export is unavailable in this environment. Sign in via the official TeamFooty domain to export.",
        )
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Export failed")
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-5 md:px-10 py-6 md:py-8">
      <div className="mb-7">
        <Link
          href="/settings"
          className="inline-flex items-center gap-1 mono uppercase text-[10px] tracking-[0.14em] text-muted hover:text-text-primary transition-colors mb-3"
        >
          <ChevronLeft className="w-3.5 h-3.5" strokeWidth={2.4} />
          Settings
        </Link>
        <h1 className="font-display text-3xl text-text-primary tracking-tight">Account keys</h1>
        <p className="text-muted text-sm mt-1.5">
          Wallet address and recovery phrase for your TeamFooty wallet.
        </p>
      </div>

      <section className="mb-7">
        <p className="eyebrow mb-2.5">Wallet address</p>
        <div className="rounded-md border border-border-subtle bg-surface-elevated px-5 py-4 flex items-center justify-between gap-3">
          <p className="mono text-sm text-text-primary break-all min-w-0 flex-1">
            {walletAddress || <span className="text-muted">Wallet not yet generated</span>}
          </p>
          <button
            type="button"
            onClick={handleCopy}
            disabled={!walletAddress}
            className={cn(
              "inline-flex items-center justify-center w-9 h-9 rounded-md border border-border-subtle bg-surface-raised",
              "hover:bg-foreground/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0",
              copied && "text-primary border-primary/40",
            )}
            aria-label="Copy wallet address"
          >
            {copied ? (
              <Check className="w-4 h-4" strokeWidth={2.4} />
            ) : (
              <Copy className="w-4 h-4" strokeWidth={1.75} />
            )}
          </button>
        </div>
      </section>

      <div className="mb-5 rounded-md border border-state-warning/40 bg-state-warning/5 px-5 py-4 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-state-warning shrink-0 mt-0.5" strokeWidth={2} />
        <div>
          <p className="text-text-primary text-sm font-semibold mb-1">
            Your recovery phrase controls all assets in this wallet.
          </p>
          <p className="text-muted text-xs leading-relaxed">
            Anyone with it can move your cards and balance. Never share it.
            Never enter it on a website that asks for it.
          </p>
        </div>
      </div>

      <section>
        <p className="eyebrow mb-2.5">Recovery phrase</p>
        <div className="rounded-md border border-border-subtle bg-surface-elevated px-5 py-4">
          <Button
            onClick={() => setConfirmOpen(true)}
            disabled={exporting}
            variant="outline"
          >
            {exporting ? "Verifying with Privy…" : "Show recovery phrase"}
          </Button>
          {exportError && (
            <p className="text-state-danger text-xs mt-3">{exportError}</p>
          )}
        </div>
      </section>

      {confirmOpen && (
        <ConfirmModal
          title="Confirm export"
          message="Are you on a private device? Your recovery phrase will appear on screen via Privy's secure flow. Anyone watching will see it."
          confirmText="Show phrase"
          cancelText="Cancel"
          variant="danger"
          onConfirm={handleExport}
          onCancel={() => setConfirmOpen(false)}
        />
      )}
    </div>
  )
}
