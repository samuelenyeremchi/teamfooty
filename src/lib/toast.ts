"use client"

// Central toast queue. Replaces the scattered setStatus(...) patterns
// across pack-opening, marketplace, profile, team-page save flows.
// Components import { toast } and call toast.success(...) /
// toast.error(...) — a single <ToastContainer/> at app layout
// renders the queue in the bottom-right (desktop) / bottom-center
// (mobile) per design spec round 7.

import { create } from "zustand"

export type ToastTone = "success" | "info" | "warning" | "error" | "action"

export interface ToastEntry {
  id: string
  tone: ToastTone
  message: string
  // Optional CTA — renders alongside the close button. Tap dismisses
  // the toast + invokes onClick.
  action?: {
    label: string
    onClick: () => void
  }
  // Auto-dismiss after this many ms. Override per-tone defaults.
  durationMs?: number
}

interface ToastState {
  entries: ToastEntry[]
  push: (entry: Omit<ToastEntry, "id">) => string
  dismiss: (id: string) => void
}

const TONE_DURATION: Record<ToastTone, number | null> = {
  success: 3000,
  info: 4000,
  warning: 5000,
  error: null,    // manual dismiss only
  action: 5000,
}

const MAX_VISIBLE = 3

export const useToastStore = create<ToastState>((set, get) => ({
  entries: [],
  push: (entry) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const next: ToastEntry = { id, ...entry }
    set((s) => {
      const trimmed = s.entries.length >= MAX_VISIBLE ? s.entries.slice(1) : s.entries
      return { entries: [...trimmed, next] }
    })
    const duration = entry.durationMs ?? TONE_DURATION[entry.tone]
    if (duration !== null) {
      setTimeout(() => get().dismiss(id), duration)
    }
    return id
  },
  dismiss: (id) => {
    set((s) => ({ entries: s.entries.filter((e) => e.id !== id) }))
  },
}))

// Sugar exports — call without importing the store. Stable references
// for use in dependency arrays.

function pushTone(tone: ToastTone) {
  return (message: string, opts: { action?: ToastEntry["action"]; durationMs?: number } = {}) => {
    return useToastStore.getState().push({ tone, message, ...opts })
  }
}

export const toast = {
  success: pushTone("success"),
  info: pushTone("info"),
  warning: pushTone("warning"),
  error: pushTone("error"),
  action: pushTone("action"),
  dismiss: (id: string) => useToastStore.getState().dismiss(id),
}
