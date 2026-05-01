"use client"

// /settings/keys — wallet address + recovery phrase reveal.
//
// Per design spec round 2: the wallet address is public-info-tier
// (always visible, copyable). The recovery phrase is critical-tier —
// reveal goes through three friction layers:
//   1. Page-level button: "I understand — start export →"
//   2. ConfirmModal: "Are you on a private device? Anyone watching
//      will see this phrase."
//   3. Privy's exportWallet() modal — does the actual reveal inside
//      a Privy-signed iframe; the phrase never touches our DOM.
//
// The Privy SDK's useExportWallet hook is what triggers the export.
// We wrap the call with friction; Privy does the work + auto-hides.

import { useState } from "react"
import Link from "next/link"
import { ChevronLeft, AlertTriangle, Copy, Check, ExternalLink } from "lucide-react"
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
      // The address is still visible on screen for manual copy.
    }
  }

  const handleExport = async () => {
    setConfirmOpen(false)
    setExporting(true)
    setExportError(null)
    try {
      // Privy's exportWallet opens its own modal/iframe with the
      // recovery phrase. The phrase is rendered in Privy's controlled
      // surface, not ours — auto-hides after a timeout. Privy also
      // requires email/passkey verification before showing it.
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
          Wallet address and recovery for your embedded TeamFooty wallet on Base Sepolia.
        </p>
      </div>

      {/* WALLET ADDRESS — public info, always visible, copyable. */}
      <section className="mb-7">
        <p className="eyebrow mb-2.5">Wallet address</p>
        <div className="rounded-md border border-border-subtle bg-surface-elevated overflow-hidden">
          <div className="px-5 py-4 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="mono text-sm text-text-primary break-all">
                {walletAddress || <span className="text-muted">Wallet not yet generated</span>}
              </p>
              <p className="text-muted text-xs mt-1.5">
                Embedded · Base Sepolia testnet
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              disabled={!walletAddress}
              className={cn(
                "inline-flex items-center gap-1.5 mono uppercase text-[10px] tracking-[0.14em] font-semibold",
                "px-3 py-2 rounded-md border border-border-subtle bg-surface-raised",
                "hover:bg-foreground/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
                copied && "text-primary border-primary/40",
              )}
              aria-label="Copy wallet address"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" strokeWidth={2.4} />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Copy
                </>
              )}
            </button>
          </div>
          {walletAddress && (
            <div className="border-t border-border-subtle px-5 py-3">
              <a
                href={`https://sepolia.basescan.org/address/${walletAddress}`}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1.5 text-primary text-xs hover:text-brand-emphasis transition-colors"
              >
                View on BaseScan
                <ExternalLink className="w-3 h-3" strokeWidth={1.75} />
              </a>
            </div>
          )}
        </div>
      </section>

      {/* WARNING band */}
      <div className="mb-5 rounded-md border border-state-warning/40 bg-state-warning/5 px-5 py-4 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-state-warning shrink-0 mt-0.5" strokeWidth={2} />
        <div>
          <p className="text-text-primary text-sm font-semibold mb-1">
            Your recovery phrase controls all assets in this wallet.
          </p>
          <p className="text-muted text-xs leading-relaxed">
            Anyone with it can move your cards and balance. Never share it.
            Never enter it on a website that asks for it. TeamFooty support
            will never ask for your recovery phrase.
          </p>
        </div>
      </div>

      {/* RECOVERY PHRASE — friction wrapper around Privy export. */}
      <section>
        <p className="eyebrow mb-2.5">Recovery phrase</p>
        <div className="rounded-md border border-border-subtle bg-surface-elevated px-5 py-4">
          <p className="text-text-primary text-sm mb-1.5">
            Export your 12-word recovery phrase
          </p>
          <p className="text-muted text-xs mb-4 leading-relaxed">
            The phrase is shown via Privy&apos;s secure verification flow — it
            never touches the TeamFooty UI. You&apos;ll need to confirm via
            email or passkey first.
          </p>
          <Button
            onClick={() => setConfirmOpen(true)}
            disabled={exporting}
            variant="outline"
          >
            {exporting ? "Verifying with Privy…" : "I understand — start export"}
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
