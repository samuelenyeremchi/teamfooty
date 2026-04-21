"use client"

import { Button } from "./button"

interface ConfirmModalProps {
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  variant?: "danger" | "primary"
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmModal({ title, message, confirmText = "Confirm", cancelText = "Cancel", variant = "danger", onConfirm, onCancel }: ConfirmModalProps) {
  return (
    <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4" onClick={onCancel}>
      <div role="dialog" aria-modal="true" aria-label={title} className="bg-card border border-card-border rounded-2xl max-w-sm w-full p-6" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-bold text-foreground mb-2">{title}</h3>
        <p className="text-muted text-sm mb-6">{message}</p>
        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={onCancel}>{cancelText}</Button>
          <Button
            className={variant === "danger" ? "flex-1 bg-red-600 hover:bg-red-700" : "flex-1"}
            onClick={onConfirm}
          >
            {confirmText}
          </Button>
        </div>
      </div>
    </div>
  )
}
