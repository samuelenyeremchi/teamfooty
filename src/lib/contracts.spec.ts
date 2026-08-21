import { describe, it, expect } from "vitest"
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { CONTRACTS } from "./contracts"

// The app's ABIs are hand-written.
//
// `src/lib/contracts.ts` carries a trimmed ABI per contract rather than
// importing the compiled artifact, which is a reasonable call — the
// full artifact is large, most of it is unused on the client, and
// shipping it would bloat every bundle that touches a contract.
//
// The cost is that the two can drift, and drift here is silent. viem
// encodes a call from whatever the ABI says; if the app's copy names a
// function the contract doesn't have, or gets an argument type wrong,
// the failure surfaces as a revert with no decoded reason at the point
// where a user is trying to spend money.
//
// This is the check that makes the trade safe: every function, event
// and error the app declares must exist on the compiled contract with
// an identical signature.

type AbiEntry = {
  type?: string
  name?: string
  inputs?: { type?: string }[]
}

/** `transfer(address,uint256)` — the form viem hashes into a selector. */
function signature(e: AbiEntry): string {
  const args = (e.inputs ?? []).map((i) => i.type ?? "?").join(",")
  return `${e.name}(${args})`
}

function loadArtifact(name: string): AbiEntry[] | null {
  const path = resolve(process.cwd(), `artifacts/contracts/${name}.sol/${name}.json`)
  if (!existsSync(path)) return null
  return JSON.parse(readFileSync(path, "utf8")).abi as AbiEntry[]
}

const PAIRS = [
  ["playerCards", "TeamFootyCards"],
  ["market", "TeamFootyMarket"],
  ["rewardsPool", "TeamFootyRewardsPool"],
] as const

describe("app ABIs match the compiled contracts", () => {
  for (const [key, contractName] of PAIRS) {
    it(`${key} declares nothing ${contractName} doesn't have`, () => {
      const real = loadArtifact(contractName)
      if (!real) {
        // Artifacts are gitignored build output. Skipping is correct —
        // failing here would mean `npm test` breaks on a clean clone,
        // which trains people to ignore it.
        console.warn(`[abi] no artifact for ${contractName}; run \`npm run compile\``)
        return
      }

      const onChain = new Set(
        real
          .filter((e) => ["function", "event", "error"].includes(e.type ?? ""))
          .map(signature),
      )

      const declared = (CONTRACTS[key].abi as unknown as AbiEntry[]).filter((e) =>
        ["function", "event", "error"].includes(e.type ?? ""),
      )
      expect(declared.length, `${key} has no ABI entries`).toBeGreaterThan(0)

      const missing = declared.map(signature).filter((sig) => !onChain.has(sig))
      expect(
        missing,
        `${key} declares ${missing.length} entr${missing.length === 1 ? "y" : "ies"} ` +
        `that ${contractName} does not have:\n  ${missing.join("\n  ")}`,
      ).toEqual([])
    })
  }
})
