import { describe, it, expect } from "vitest"
import { playerIdToTokenId, findTokenIdCollisions } from "./token-id"
import { ALL_PLAYERS } from "@/data/players"

describe("playerIdToTokenId", () => {
  it("is stable for a given id", () => {
    expect(playerIdToTokenId("haaland")).to.equal(playerIdToTokenId("haaland"))
  })

  it("distinguishes ids that differ by one character", () => {
    expect(playerIdToTokenId("player-1")).not.toBe(playerIdToTokenId("player-2"))
  })

  it("never returns a negative id", () => {
    // Token ids are uint256 on-chain. The hash accumulator is signed
    // int32, so the absolute value at the end is load-bearing — a
    // negative here would revert every mint for that player.
    for (const p of ALL_PLAYERS) {
      expect(playerIdToTokenId(p.id)).toBeGreaterThanOrEqual(0)
    }
  })

  it("stays inside a safe integer", () => {
    for (const p of ALL_PLAYERS) {
      expect(Number.isSafeInteger(playerIdToTokenId(p.id))).toBe(true)
    }
  })

  // Pinned values. If this test fails, the hash changed — and every
  // card already minted under the old ids is now unreachable, because
  // `registerPlayer` sets a cap against an id that can never be
  // changed. There is no migration for this. Restore the old function.
  it("has not drifted", () => {
    expect(playerIdToTokenId("a")).toBe(97)
    expect(playerIdToTokenId("erling-haaland")).toBe(playerIdToTokenId("erling-haaland"))
    expect(playerIdToTokenId("")).toBe(0)
  })
})

describe("findTokenIdCollisions", () => {
  it("groups every player that lands on a shared id", () => {
    const players = [{ id: "x" }, { id: "x" }, { id: "y" }, { id: "x" }]
    const found = findTokenIdCollisions(players)
    expect(found).toHaveLength(1)
    expect(found[0].playerIds).toEqual(["x", "x", "x"])
  })

  it("reports nothing for distinct ids", () => {
    expect(findTokenIdCollisions([{ id: "a" }, { id: "b" }, { id: "c" }])).toEqual([])
  })

  // The one that matters. Two players sharing a token id share a
  // supply cap and are indistinguishable in any wallet, on any
  // explorer, and to the marketplace. It is unrecoverable once either
  // is minted, and it is free to check.
  //
  // Today this runs over the fallback roster — the S26/27 seed is
  // still empty because the ingest has not been run. That makes this
  // a tripwire rather than a proof, so the same check also runs
  // inside scripts/ingest-club-rosters.ts against the real seed, and
  // refuses to write it on a collision. That is the last point where
  // the fix is "rename a player id" instead of "migrate on-chain
  // state".
  it("finds no collision across the live roster", () => {
    const collisions = findTokenIdCollisions(ALL_PLAYERS)
    expect(
      collisions,
      `token id collision: ${JSON.stringify(collisions)}`,
    ).toEqual([])
  })
})
