"use client"

import { Suspense } from "react"
import { Marketplace } from "@/components/marketplace/marketplace"

export default function MarketplacePage() {
  return (
    <Suspense>
      <Marketplace />
    </Suspense>
  )
}
