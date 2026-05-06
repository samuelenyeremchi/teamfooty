"use client"

import { PrivyProvider as Privy } from "@privy-io/react-auth"
import { env, isPrivyConfigured } from "@/lib/env"

export function PrivyProvider({ children }: { children: React.ReactNode }) {
  // In demo mode (no Privy key), render children without auth wrapper
  if (!isPrivyConfigured()) {
    return <>{children}</>
  }

  return (
    <Privy
      appId={env.privy.appId}
      config={{
        appearance: {
          theme: "dark",
          accentColor: "#22c55e",
        },
        loginMethods: ["email", "google", "twitter", "apple"],
        embeddedWallets: {
          ethereum: {
            createOnLogin: "users-without-wallets",
          },
          showWalletUIs: false,
        },
      }}
    >
      {children}
    </Privy>
  )
}
