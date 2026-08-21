"use client"

// Privy auth + wallet provider.
//
// Two things this configures beyond login methods:
//
//   1. The chain. Robinhood Chain is not in viem/chains, so the chain
//      object is defined in lib/contracts.ts and passed explicitly.
//      `defaultChain` and `supportedChains` both point at the single
//      active chain — there is no multi-chain story here, and listing
//      only one means a connected external wallet gets prompted to
//      switch rather than silently transacting on whatever network it
//      happened to be on.
//
//   2. Gas sponsoring. Users hold USDG and nothing else; ETH for gas
//      is sponsored through an ERC-4337 paymaster. Robinhood Chain has
//      first-class 4337 support (Alchemy, with ZeroDev as an
//      alternative) and Privy applies a dashboard-registered paymaster
//      automatically, so there is no paymaster wiring in this file —
//      only the smart-wallet opt-in that makes sponsorship possible.
//
//      The chain also supports EIP-7702, which lets an existing EOA
//      delegate to contract code instead of migrating to a fresh smart
//      account address. That matters here because cards are held per
//      address: a user connecting an external wallet keeps the address
//      their cards live at. Prefer 7702 delegation over a separate
//      smart-account address when configuring the dashboard.
//
// In demo mode (no Privy app id) we render children unwrapped so the
// UI is browsable without credentials.

import { PrivyProvider as Privy } from "@privy-io/react-auth"
import { env, isPrivyConfigured } from "@/lib/env"
import { ACTIVE_CHAIN } from "@/lib/contracts"
import { PrivyBoundary } from "./privy-boundary"

export function PrivyProvider({ children }: { children: React.ReactNode }) {
  if (!isPrivyConfigured()) {
    return <>{children}</>
  }

  return (
    <PrivyBoundary fallback={<>{children}</>}>
      <Privy
        appId={env.privy.appId}
        config={{
          appearance: {
            theme: "dark",
            accentColor: "#22c55e",
          },
          loginMethods: ["email", "google", "twitter", "apple", "wallet"],
          defaultChain: ACTIVE_CHAIN,
          supportedChains: [ACTIVE_CHAIN],
          embeddedWallets: {
            ethereum: {
              createOnLogin: "users-without-wallets",
            },
            // Wallet UIs stay hidden: the product surface is the game,
            // and signing prompts for sponsored transactions would
            // undercut the point of sponsoring them.
            showWalletUIs: false,
          },
        }}
      >
        {children}
      </Privy>
    </PrivyBoundary>
  )
}
