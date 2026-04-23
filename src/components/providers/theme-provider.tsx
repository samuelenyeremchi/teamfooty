"use client"

import { createContext, useContext, useEffect, useState, useCallback, useSyncExternalStore } from "react"

// Three-state theme: "auto" follows prefers-color-scheme, "light" and
// "dark" are explicit overrides. Persisted to localStorage so the user's
// choice survives reloads. Initial resolution happens in app/layout.tsx
// via an inline script (see THEME_BOOT_SCRIPT) to avoid a flash of the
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

// useSyncExternalStore hooks for the OS preference. Lets React subscribe
// directly to the matchMedia event source without a "setState in effect"
// cascade — the React 19 idiomatic pattern for this class of problem.

function subscribePrefersDark(onChange: () => void) {
  if (typeof window === "undefined") return () => {}
  const mq = window.matchMedia("(prefers-color-scheme: dark)")
  mq.addEventListener("change", onChange)
  return () => mq.removeEventListener("change", onChange)
}

function getPrefersDarkSnapshot(): boolean {
  if (typeof window === "undefined") return true
  return window.matchMedia("(prefers-color-scheme: dark)").matches
}

function getPrefersDarkServerSnapshot(): boolean {
  return true // SSR default — boot script re-applies correct value on mount
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Lazy initial — reads localStorage on first render. Safe because
  // ThemeProvider is a client component; the boot script in <head> has
  // already painted data-theme before we ever reach here.
  const [choice, setChoiceState] = useState<ThemeChoice>(() => readStoredChoice())

  // External-store subscription to the OS dark preference. Snapshot
  // re-computes every time the media query flips; React re-renders the
  // provider automatically. No setState-in-effect cascade.
  const prefersDark = useSyncExternalStore(
    subscribePrefersDark,
    getPrefersDarkSnapshot,
    getPrefersDarkServerSnapshot,
  )

  const resolved: ResolvedTheme =
    choice === "light" || choice === "dark" ? choice : prefersDark ? "dark" : "light"

  // Paint the resolved theme onto <html> whenever it changes.
  useEffect(() => {
    if (typeof document === "undefined") return
    document.documentElement.setAttribute("data-theme", resolved)
  }, [resolved])

  const setChoice = useCallback((c: ThemeChoice) => {
    setChoiceState(c)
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
