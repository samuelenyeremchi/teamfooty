import { describe, it, expect } from "vitest"
import { ROBINHOOD_MAINNET, ROBINHOOD_TESTNET } from "./contracts"

// env.ts duplicates the two chain ids as string literals rather than
// importing them, because importing contracts.ts would drag the ABI
// layer into every boot path. That is a reasonable trade, but only
// while the two copies agree — so this asserts they do.
//
// If this fails, env.ts will reject the chain id that contracts.ts
// considers valid, and the app won't boot at all. Loud, but only if
// someone runs the tests, hence the test.

const ENV_SOURCE = new URL("./env.ts", import.meta.url)

describe("env chain ids", () => {
  it("match the real chain definitions", async () => {
    const { readFileSync } = await import("node:fs")
    const src = readFileSync(ENV_SOURCE, "utf8")

    const mainnet = src.match(/ROBINHOOD_MAINNET_ID = "(\d+)"/)?.[1]
    const testnet = src.match(/ROBINHOOD_TESTNET_ID = "(\d+)"/)?.[1]

    expect(mainnet, "ROBINHOOD_MAINNET_ID not found in env.ts").toBeDefined()
    expect(testnet, "ROBINHOOD_TESTNET_ID not found in env.ts").toBeDefined()

    expect(Number(mainnet)).toBe(ROBINHOOD_MAINNET.id)
    expect(Number(testnet)).toBe(ROBINHOOD_TESTNET.id)
  })

  it("is not Base", () => {
    // The old default was 8453. It had no consumers, which is the only
    // reason it never caused an incident.
    expect(ROBINHOOD_MAINNET.id).not.toBe(8453)
    expect(ROBINHOOD_TESTNET.id).not.toBe(84532)
  })
})
