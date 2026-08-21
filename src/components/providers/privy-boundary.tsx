"use client"

// A boundary around the Privy provider.
//
// `PrivyProvider` throws on an app id it doesn't accept.
// `isPrivyConfigured()` catches the two shapes that go wrong most
// often — an empty value and a hand-written placeholder — but it is a
// shape test and cannot tell a real id from a well-formed fake. A
// rotated id, a staging id pasted into production, a typo that stays
// alphanumeric: all pass the shape test.
//
// Without a boundary, that unwraps as a white screen on every page in
// the app, including the ones that never call an auth hook. With one,
// the app renders unwrapped and auth reports itself unavailable, which
// is what a bad credential should look like.
//
// ── What this does NOT fix ──
//
// It does not rescue `next build`. `/how-to-play` and `/_not-found`
// are prerendered and mount the provider from the root layout, and
// Privy's throw happens outside the render path during prerender —
// past where a boundary can see it — so a wrong id still fails the
// build on two marketing pages that don't use sign-in. That is
// survivable: a bad credential is caught on the first deploy either
// way, and failing the build is a louder way to catch it than a
// silently broken login. Worth knowing when reading the error, which
// names the Privy provider and not the environment variable.
//
// A class component because that is still the only way to catch a
// render error in React.

import { Component, type ReactNode } from "react"

interface Props {
  children: ReactNode
  /** Rendered instead when the provider fails to initialize. */
  fallback: ReactNode
}

export class PrivyBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    // Deliberately console rather than the app logger: this runs in
    // the browser and during prerender, and the logger is not
    // guaranteed to be initialized in either.
    console.error(
      "[auth] Privy failed to initialize — continuing without it. Check NEXT_PUBLIC_PRIVY_APP_ID.",
      error,
    )
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
