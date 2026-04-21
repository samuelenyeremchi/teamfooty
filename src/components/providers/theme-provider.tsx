"use client"

import { createContext, useContext, useEffect, useState, useCallback } from "react"

// Three-state theme: "auto" follows prefers-color-scheme, "light" and
// "dark" are explicit overrides. Persisted to localStorage so the user's
// choice survives reloads. Initial resolution happens in app/layout.tsx
// via an inline script (see ThemeBootScript) to avoid a flash of the
// wrong theme on first paint.

export type ThemeChoice = "auto" | "light" | "dark"
export type ResolvedTheme = "light" | "dark"

const STORAGE_KEY = "teamfooty.theme"

interface ThemeContextValue {
  /** What the user picked ("auto" | "light" | "dark"). */
  choice: ThemeChoice
  /** What's actually applied right now ("light" | "dark"). */
  resolved: ResolvedTheme
  setChoice: (c: ThemeChoice) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

function resolveChoice(choice: ThemeChoice): ResolvedTheme {
  if (choice === "light" || choice === "dark") return choice
  if (typeof window === "undefined") return "dark"
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

function readStoredChoice(): ThemeChoice {
  if (typeof window === "undefined") return "auto"
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (v === "light" || v === "dark" || v === "auto") return v
  } catch {
    // localStorage can throw in private mode — treat as "auto".
  }
  return "auto"
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [choice, setChoiceState] = useState<ThemeChoice>("auto")
  const [resolved, setResolved] = useState<ResolvedTheme>("dark")

  // Hydrate from localStorage after mount. The boot script has already
  // applied the correct data-theme; this just syncs React state to match.
  useEffect(() => {
    const stored = readStoredChoice()
    setChoiceState(stored)
    setResolved(resolveChoice(stored))
  }, [])

  // Follow the OS when set to "auto". Re-resolve whenever the media query
  // flips (user changes their system theme while the app is open).
  useEffect(() => {
    if (choice !== "auto") return
    if (typeof window === "undefined") return
    const mq = window.matchMedia("(prefers-color-scheme: dark)")
    const onChange = () => setResolved(mq.matches ? "dark" : "light")
    mq.addEventListener("change", onChange)
    return () => mq.removeEventListener("change", onChange)
  }, [choice])

  // Whenever the resolved theme changes, paint it onto the document.
  useEffect(() => {
    if (typeof document === "undefined") return
    document.documentElement.setAttribute("data-theme", resolved)
  }, [resolved])

  const setChoice = useCallback((c: ThemeChoice) => {
    setChoiceState(c)
    setResolved(resolveChoice(c))
    try {
      localStorage.setItem(STORAGE_KEY, c)
    } catch {
      // Best-effort persist — same silent-fail as the read path.
    }
  }, [])

  return (
    <ThemeContext.Provider value={{ choice, resolved, setChoice }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>")
  return ctx
}

// Inline boot script — rendered in the <head> before any React hydration,
// so the correct theme is painted on first frame and there's no light→
// dark flash (or vice-versa). Keep this tiny; inline scripts run every
// page load.
export const THEME_BOOT_SCRIPT = `
(function() {
  try {
    var stored = localStorage.getItem('${STORAGE_KEY}');
    var choice = (stored === 'light' || stored === 'dark' || stored === 'auto') ? stored : 'auto';
    var resolved = choice === 'auto'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : choice;
    document.documentElement.setAttribute('data-theme', resolved);
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
})();
`
