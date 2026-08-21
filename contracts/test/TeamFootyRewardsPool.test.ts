// TeamFootyRewardsPool — the contract that pays users.
//
// Every marketplace trade routes 5% here, and this is the only path by
// which any of that money reaches a player. Nothing else in the system
// can pay out, so a bug here is either "users never get paid" or "the
// pool can be drained" — there is no mild failure mode.
//
// What the suite establishes, in order:
//
//   1. A settlement allocates exactly the snapshot and no more. The
//      shares are basis points of `balanceOf(this)` at call time, so
//      integer division leaves dust; the dust must stay in the
//      contract, never be double-counted, and never exceed the
//      allocation guard.
//   2. Cumulative leaves diff correctly. A user who claimed under an
//      old root and claims again under an amended one must receive the
//      difference — not the full new amount, and not nothing.
//   3. A proof for one comp cannot be replayed against another, and a
//      proof for one user cannot be redirected to another. `claim` is
//      permissionless in the caller, which is the whole auto-drop UX;
//      that only holds if the leaf binds the recipient.
//   4. Both timelocks are real. Sweep at 89 days must fail and at 90
//      must pass; rescue likewise at 30. A timelock that can be
//      shortened is a timelock that isn't there.
//   5. Ownership can never be renounced. Settle, amend, sweep and
//      rescue all gate on the owner, so an orphaned contract is a
//      permanently frozen pool.

import { expect } from "chai"
import hre from "hardhat"
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers"
import { getAddress, keccak256, toHex, parseUnits, zeroAddress } from "viem"
import { merkleRoot, merkleProof, type Leaf } from "./merkle.ts"

const USDG = (n: string) => parseUnits(n, 6)

const CYCLE = keccak256(toHex("gw-2627-01"))
const COMP_PEPS = keccak256(toHex("peps"))
const COMP_CARLOS = keccak256(toHex("carlos"))

const DAY = 24 * 60 * 60
const SWEEP_DELAY = 90 * DAY
const RESCUE_DELAY = 30 * DAY

const ZERO_ROOT = "0x" + "0".repeat(64) as `0x${string}`

async function deployFixture() {
  const [owner, alice, bob, carol, platform, stranger] = await hre.viem.getWalletClients()
  const pub = await hre.viem.getPublicClient()

  const usdg = await hre.viem.deployContract("MockERC20", ["USDG", "USDG", 6])
  const pool = await hre.viem.deployContract("TeamFootyRewardsPool", [
    usdg.address,
    owner.account.address,
  ])

  /** Fund the pool the way the marketplace does: a raw transfer, no
   *  entry point, no callback. */
  async function fund(amount: bigint) {
    await usdg.write.mint([pool.address, amount])
  }

  return { owner, alice, bob, carol, platform, stranger, pub, usdg, pool, fund }
}

/** Builds a tree and returns root + a proof-getter keyed by index. */
function tree(leaves: Leaf[]) {
  return {
    root: merkleRoot(leaves),
    proof: (i: number) => merkleProof(leaves, i),
  }
}

describe("TeamFootyRewardsPool", () => {
  describe("settlement", () => {
    it("splits the snapshot by basis points and leaves the dust behind", async () => {
      const { pool, usdg, platform } = await loadFixture(deployFixture)
      // 1,000,000.000001 USDG — a trailing unit that no bps split
      // divides evenly, so every share truncates.
      await usdg.write.mint([pool.address, USDG("1000000") + 1n])

      await pool.write.settleCycle([
        CYCLE,
        [COMP_PEPS, COMP_CARLOS],
        [6000n, 3000n],
        [ZERO_ROOT, ZERO_ROOT],
        1000n,
        platform.account.address,
      ])

      const peps = await pool.read.compAlloc([CYCLE, COMP_PEPS])
      const carlos = await pool.read.compAlloc([CYCLE, COMP_CARLOS])
      const platformBal = await usdg.read.balanceOf([platform.account.address])

      const snapshot = USDG("1000000") + 1n
      expect(peps[0]).to.equal((snapshot * 6000n) / 10000n)
      expect(carlos[0]).to.equal((snapshot * 3000n) / 10000n)
      expect(platformBal).to.equal((snapshot * 1000n) / 10000n)

      // Only the platform slice actually leaves at settle time — the
      // comps' allocations stay in the pool as claimable escrow.
      const held = await pool.read.balance()
      expect(held).to.equal(snapshot - platformBal)

      // What no comp and no wallet was given is the truncation dust.
      // It stays in the contract, unallocated, and rolls into the next
      // cycle's snapshot rather than being stranded or double-paid.
      const dust = snapshot - peps[0] - carlos[0] - platformBal
      expect(dust).to.equal(1n)
      expect(held - peps[0] - carlos[0]).to.equal(dust)
    })

    it("refuses a split that does not sum to 100%", async () => {
      const { pool, platform, fund } = await loadFixture(deployFixture)
      await fund(USDG("1000"))

      await expect(
        pool.write.settleCycle([
          CYCLE, [COMP_PEPS], [5000n], [ZERO_ROOT], 4000n, platform.account.address,
        ]),
      ).to.be.rejectedWith("Shares must sum to 10_000")

      await expect(
        pool.write.settleCycle([
          CYCLE, [COMP_PEPS], [7000n], [ZERO_ROOT], 4000n, platform.account.address,
        ]),
      ).to.be.rejectedWith("Shares must sum to 10_000")
    })

    it("refuses mismatched array lengths", async () => {
      const { pool, platform, fund } = await loadFixture(deployFixture)
      await fund(USDG("1000"))

      await expect(
        pool.write.settleCycle([
          CYCLE, [COMP_PEPS, COMP_CARLOS], [10000n], [ZERO_ROOT, ZERO_ROOT], 0n, platform.account.address,
        ]),
      ).to.be.rejectedWith("sharesBps length mismatch")

      await expect(
        pool.write.settleCycle([
          CYCLE, [COMP_PEPS, COMP_CARLOS], [5000n, 5000n], [ZERO_ROOT], 0n, platform.account.address,
        ]),
      ).to.be.rejectedWith("roots length mismatch")
    })

    it("refuses an empty comp list and an oversized one", async () => {
      const { pool, platform, fund } = await loadFixture(deployFixture)
      await fund(USDG("1000"))

      await expect(
        pool.write.settleCycle([CYCLE, [], [], [], 10000n, platform.account.address]),
      ).to.be.rejectedWith("No comps supplied")

      // 65 comps — one past the loop bound that keeps settle under the
      // block gas limit.
      const many = Array.from({ length: 65 }, (_, i) => keccak256(toHex(`comp-${i}`)))
      await expect(
        pool.write.settleCycle([
          CYCLE, many, many.map(() => 0n), many.map(() => ZERO_ROOT), 10000n, platform.account.address,
        ]),
      ).to.be.rejectedWith("Too many comps")
    })

    it("refuses to settle an empty pool", async () => {
      const { pool, platform } = await loadFixture(deployFixture)
      await expect(
        pool.write.settleCycle([
          CYCLE, [COMP_PEPS], [10000n], [ZERO_ROOT], 0n, platform.account.address,
        ]),
      ).to.be.rejectedWith("Nothing to settle")
    })

    it("refuses to settle the same comp twice in a cycle", async () => {
      const { pool, platform, fund } = await loadFixture(deployFixture)
      await fund(USDG("1000"))
      await pool.write.settleCycle([
        CYCLE, [COMP_PEPS], [10000n], [ZERO_ROOT], 0n, platform.account.address,
      ])
      await fund(USDG("1000"))
      await expect(
        pool.write.settleCycle([
          CYCLE, [COMP_PEPS], [10000n], [ZERO_ROOT], 0n, platform.account.address,
        ]),
      ).to.be.rejectedWith("Comp already settled")
    })

    it("settles the same comp id under a different cycle", async () => {
      // Comp ids are stable across gameweeks — the cycle is what makes
      // a settlement unique. If the guard keyed on compId alone, the
      // second gameweek could never pay out.
      const { pool, platform, fund } = await loadFixture(deployFixture)
      await fund(USDG("1000"))
      await pool.write.settleCycle([
        CYCLE, [COMP_PEPS], [10000n], [ZERO_ROOT], 0n, platform.account.address,
      ])

      const cycle2 = keccak256(toHex("gw-2627-02"))
      await fund(USDG("500"))
      await pool.write.settleCycle([
        cycle2, [COMP_PEPS], [10000n], [ZERO_ROOT], 0n, platform.account.address,
      ])

      const second = await pool.read.compAlloc([cycle2, COMP_PEPS])
      // The snapshot is the whole balance, so cycle two allocates what
      // cycle one left behind plus the new deposit.
      expect(second[0]).to.equal(USDG("1500"))
    })

    it("allows a zero platform wallet only when its share is zero", async () => {
      const { pool, fund } = await loadFixture(deployFixture)
      await fund(USDG("1000"))
      await expect(
        pool.write.settleCycle([
          CYCLE, [COMP_PEPS], [9000n], [ZERO_ROOT], 1000n, zeroAddress,
        ]),
      ).to.be.rejectedWith("platformWallet required")

      await pool.write.settleCycle([
        CYCLE, [COMP_PEPS], [10000n], [ZERO_ROOT], 0n, zeroAddress,
      ])
      const alloc = await pool.read.compAlloc([CYCLE, COMP_PEPS])
      expect(alloc[0]).to.equal(USDG("1000"))
    })

    it("is owner-only", async () => {
      const { pool, platform, stranger, fund } = await loadFixture(deployFixture)
      await fund(USDG("1000"))
      await expect(
        pool.write.settleCycle(
          [CYCLE, [COMP_PEPS], [10000n], [ZERO_ROOT], 0n, platform.account.address],
          { account: stranger.account },
        ),
      ).to.be.rejected
    })
  })

  describe("claiming", () => {
    async function settledFixture() {
      const base = await loadFixture(deployFixture)
      const { pool, alice, bob, carol, platform, fund } = base
      await fund(USDG("1000"))

      const leaves: Leaf[] = [
        { claimant: getAddress(alice.account.address), cumulative: USDG("500") },
        { claimant: getAddress(bob.account.address), cumulative: USDG("300") },
        { claimant: getAddress(carol.account.address), cumulative: USDG("200") },
      ]
      const t = tree(leaves)
      await pool.write.settleCycle([
        CYCLE, [COMP_PEPS], [10000n], [t.root], 0n, platform.account.address,
      ])
      return { ...base, leaves, t }
    }

    it("pays the entitled address, whoever submits the proof", async () => {
      // The auto-drop worker calls this on the user's behalf. If the
      // tokens followed msg.sender the worker would be paying itself.
      const { pool, usdg, alice, stranger, t } = await settledFixture()
      await pool.write.claim(
        [alice.account.address, CYCLE, COMP_PEPS, USDG("500"), t.proof(0)],
        { account: stranger.account },
      )
      expect(await usdg.read.balanceOf([alice.account.address])).to.equal(USDG("500"))
      expect(await usdg.read.balanceOf([stranger.account.address])).to.equal(0n)
    })

    it("refuses to pay twice for the same cumulative", async () => {
      const { pool, alice, t } = await settledFixture()
      await pool.write.claim([alice.account.address, CYCLE, COMP_PEPS, USDG("500"), t.proof(0)])
      await expect(
        pool.write.claim([alice.account.address, CYCLE, COMP_PEPS, USDG("500"), t.proof(0)]),
      ).to.be.rejectedWith("Nothing new to claim")
    })

    it("pays only the difference after an amended root", async () => {
      // This is the whole point of cumulative leaves: a scoring fix
      // republishes everyone's lifetime total, and a user who already
      // withdrew must get the delta rather than the total again.
      const { pool, usdg, alice, bob, carol } = await settledFixture()
      const first = tree([
        { claimant: getAddress(alice.account.address), cumulative: USDG("500") },
        { claimant: getAddress(bob.account.address), cumulative: USDG("300") },
        { claimant: getAddress(carol.account.address), cumulative: USDG("200") },
      ])
      await pool.write.claim([alice.account.address, CYCLE, COMP_PEPS, USDG("500"), first.proof(0)])

      const amended = tree([
        { claimant: getAddress(alice.account.address), cumulative: USDG("650") },
        { claimant: getAddress(bob.account.address), cumulative: USDG("250") },
        { claimant: getAddress(carol.account.address), cumulative: USDG("100") },
      ])
      await pool.write.amendRoot([CYCLE, COMP_PEPS, amended.root])

      await pool.write.claim([alice.account.address, CYCLE, COMP_PEPS, USDG("650"), amended.proof(0)])
      expect(await usdg.read.balanceOf([alice.account.address])).to.equal(USDG("650"))

      const alloc = await pool.read.compAlloc([CYCLE, COMP_PEPS])
      expect(alloc[2]).to.equal(USDG("650")) // paidOut, not 1150
    })

    it("refuses a downward amendment for money already taken", async () => {
      // A user whose corrected total is below what they already
      // withdrew cannot be clawed back — the contract must reject the
      // claim rather than underflow or pay a negative.
      const { pool, alice, bob, carol } = await settledFixture()
      const first = tree([
        { claimant: getAddress(alice.account.address), cumulative: USDG("500") },
        { claimant: getAddress(bob.account.address), cumulative: USDG("300") },
        { claimant: getAddress(carol.account.address), cumulative: USDG("200") },
      ])
      await pool.write.claim([alice.account.address, CYCLE, COMP_PEPS, USDG("500"), first.proof(0)])

      const amended = tree([
        { claimant: getAddress(alice.account.address), cumulative: USDG("100") },
        { claimant: getAddress(bob.account.address), cumulative: USDG("300") },
        { claimant: getAddress(carol.account.address), cumulative: USDG("200") },
      ])
      await pool.write.amendRoot([CYCLE, COMP_PEPS, amended.root])
      await expect(
        pool.write.claim([alice.account.address, CYCLE, COMP_PEPS, USDG("100"), amended.proof(0)]),
      ).to.be.rejectedWith("Nothing new to claim")
    })

    it("rejects a proof replayed against another comp", async () => {
      const { pool, alice, platform, t, fund } = await settledFixture()
      await fund(USDG("1000"))
      await pool.write.settleCycle([
        CYCLE, [COMP_CARLOS], [10000n], [keccak256(toHex("some-other-root"))], 0n, platform.account.address,
      ])
      await expect(
        pool.write.claim([alice.account.address, CYCLE, COMP_CARLOS, USDG("500"), t.proof(0)]),
      ).to.be.rejectedWith("Invalid proof")
    })

    it("rejects a proof redirected to another address", async () => {
      const { pool, stranger, t } = await settledFixture()
      await expect(
        pool.write.claim([stranger.account.address, CYCLE, COMP_PEPS, USDG("500"), t.proof(0)]),
      ).to.be.rejectedWith("Invalid proof")
    })

    it("rejects an inflated amount with a valid proof shape", async () => {
      const { pool, alice, t } = await settledFixture()
      await expect(
        pool.write.claim([alice.account.address, CYCLE, COMP_PEPS, USDG("900"), t.proof(0)]),
      ).to.be.rejectedWith("Invalid proof")
    })

    it("rejects a claim against an unsettled comp", async () => {
      const { pool, alice, t } = await settledFixture()
      await expect(
        pool.write.claim([alice.account.address, CYCLE, COMP_CARLOS, USDG("500"), t.proof(0)]),
      ).to.be.rejectedWith("Not settled")
    })

    it("rejects a zero claimant and a zero amount", async () => {
      const { pool, alice, t } = await settledFixture()
      await expect(
        pool.write.claim([zeroAddress, CYCLE, COMP_PEPS, USDG("500"), t.proof(0)]),
      ).to.be.rejectedWith("Zero claimant")
      await expect(
        pool.write.claim([alice.account.address, CYCLE, COMP_PEPS, 0n, t.proof(0)]),
      ).to.be.rejectedWith("Cumulative must be positive")
    })

    it("rejects a claim against a root that was never published", async () => {
      const { pool, alice, platform, t, fund } = await settledFixture()
      await fund(USDG("1000"))
      const cycle2 = keccak256(toHex("gw-unrooted"))
      await pool.write.settleCycle([
        cycle2, [COMP_PEPS], [10000n], [ZERO_ROOT], 0n, platform.account.address,
      ])
      await expect(
        pool.write.claim([alice.account.address, cycle2, COMP_PEPS, USDG("500"), t.proof(0)]),
      ).to.be.rejectedWith("Root unset")
    })

    it("cannot pay out more than the comp was allocated", async () => {
      // A buggy off-chain tree that over-entitles everyone must hit the
      // allocation ceiling rather than eating another comp's money.
      const { pool, usdg, alice, bob, platform, fund } = await loadFixture(deployFixture)
      await fund(USDG("1000"))
      const leaves: Leaf[] = [
        { claimant: getAddress(alice.account.address), cumulative: USDG("400") },
        { claimant: getAddress(bob.account.address), cumulative: USDG("400") },
      ]
      const t = tree(leaves)
      // Peps gets half the pool but the tree entitles the full amount.
      await pool.write.settleCycle([
        CYCLE, [COMP_PEPS, COMP_CARLOS], [5000n, 5000n], [t.root, ZERO_ROOT], 0n, platform.account.address,
      ])

      await pool.write.claim([alice.account.address, CYCLE, COMP_PEPS, USDG("400"), t.proof(0)])
      await expect(
        pool.write.claim([bob.account.address, CYCLE, COMP_PEPS, USDG("400"), t.proof(1)]),
      ).to.be.rejectedWith("Exceeds allocation")

      // Carlo's money is untouched.
      const carlos = await pool.read.compAlloc([CYCLE, COMP_CARLOS])
      expect(carlos[2]).to.equal(0n)
      expect(await usdg.read.balanceOf([pool.address])).to.equal(USDG("600"))
    })

    it("keeps two comps' claims independent in the same cycle", async () => {
      const { pool, usdg, alice, platform, fund } = await loadFixture(deployFixture)
      await fund(USDG("1000"))
      const a = tree([{ claimant: getAddress(alice.account.address), cumulative: USDG("500") }])
      const b = tree([{ claimant: getAddress(alice.account.address), cumulative: USDG("500") }])
      await pool.write.settleCycle([
        CYCLE, [COMP_PEPS, COMP_CARLOS], [5000n, 5000n], [a.root, b.root], 0n, platform.account.address,
      ])

      await pool.write.claim([alice.account.address, CYCLE, COMP_PEPS, USDG("500"), a.proof(0)])
      await pool.write.claim([alice.account.address, CYCLE, COMP_CARLOS, USDG("500"), b.proof(0)])
      expect(await usdg.read.balanceOf([alice.account.address])).to.equal(USDG("1000"))
    })

    it("amendRoot is owner-only and refuses an unsettled comp", async () => {
      const { pool, stranger } = await settledFixture()
      await expect(
        pool.write.amendRoot([CYCLE, COMP_PEPS, ZERO_ROOT], { account: stranger.account }),
      ).to.be.rejected
      await expect(
        pool.write.amendRoot([CYCLE, COMP_CARLOS, ZERO_ROOT]),
      ).to.be.rejectedWith("Not settled")
    })
  })

  describe("the sweep timelock", () => {
    async function sweepFixture() {
      const base = await loadFixture(deployFixture)
      const { pool, alice, platform, fund } = base
      await fund(USDG("1000"))
      const t = tree([{ claimant: getAddress(alice.account.address), cumulative: USDG("400") }])
      await pool.write.settleCycle([
        CYCLE, [COMP_PEPS], [10000n], [t.root], 0n, platform.account.address,
      ])
      return { ...base, t }
    }

    it("holds at 89 days and releases at 90", async () => {
      const { pool, usdg, platform } = await sweepFixture()
      await time.increase(SWEEP_DELAY - DAY)
      await expect(
        pool.write.sweepUnclaimed([CYCLE, COMP_PEPS, platform.account.address]),
      ).to.be.rejectedWith("Sweep delay not elapsed")

      await time.increase(DAY)
      await pool.write.sweepUnclaimed([CYCLE, COMP_PEPS, platform.account.address])
      expect(await usdg.read.balanceOf([platform.account.address])).to.equal(USDG("1000"))
    })

    it("sweeps only what was left unclaimed", async () => {
      const { pool, usdg, alice, platform, t } = await sweepFixture()
      await pool.write.claim([alice.account.address, CYCLE, COMP_PEPS, USDG("400"), t.proof(0)])
      await time.increase(SWEEP_DELAY)
      await pool.write.sweepUnclaimed([CYCLE, COMP_PEPS, platform.account.address])
      expect(await usdg.read.balanceOf([platform.account.address])).to.equal(USDG("600"))
    })

    it("seals the alloc — a late claim is refused, not left to revert on transfer", async () => {
      const { pool, alice, platform, t } = await sweepFixture()
      await time.increase(SWEEP_DELAY)
      await pool.write.sweepUnclaimed([CYCLE, COMP_PEPS, platform.account.address])
      await expect(
        pool.write.claim([alice.account.address, CYCLE, COMP_PEPS, USDG("400"), t.proof(0)]),
      ).to.be.rejectedWith("Alloc swept")
    })

    it("cannot be swept twice, nor amended after", async () => {
      const { pool, platform } = await sweepFixture()
      await time.increase(SWEEP_DELAY)
      await pool.write.sweepUnclaimed([CYCLE, COMP_PEPS, platform.account.address])
      await expect(
        pool.write.sweepUnclaimed([CYCLE, COMP_PEPS, platform.account.address]),
      ).to.be.rejectedWith("Already swept")
      await expect(
        pool.write.amendRoot([CYCLE, COMP_PEPS, ZERO_ROOT]),
      ).to.be.rejectedWith("Already swept")
    })

    it("is owner-only and refuses a zero recipient", async () => {
      const { pool, platform, stranger } = await sweepFixture()
      await time.increase(SWEEP_DELAY)
      await expect(
        pool.write.sweepUnclaimed([CYCLE, COMP_PEPS, platform.account.address], {
          account: stranger.account,
        }),
      ).to.be.rejected
      await expect(
        pool.write.sweepUnclaimed([CYCLE, COMP_PEPS, zeroAddress]),
      ).to.be.rejectedWith("Recipient cannot be zero")
    })
  })

  describe("the rescue timelock", () => {
    it("cannot execute without a proposal", async () => {
      const { pool, platform } = await loadFixture(deployFixture)
      await expect(
        pool.write.executeRescue([platform.account.address]),
      ).to.be.rejectedWith("Not proposed")
    })

    it("holds for 30 days, then drains everything", async () => {
      const { pool, usdg, platform, fund } = await loadFixture(deployFixture)
      await fund(USDG("5000"))
      await pool.write.proposeRescue()

      await time.increase(RESCUE_DELAY - DAY)
      await expect(
        pool.write.executeRescue([platform.account.address]),
      ).to.be.rejectedWith("Timelock not elapsed")

      await time.increase(DAY)
      await pool.write.executeRescue([platform.account.address])
      expect(await usdg.read.balanceOf([platform.account.address])).to.equal(USDG("5000"))
      expect(await pool.read.balance()).to.equal(0n)
    })

    it("restarts the clock after a cancel", async () => {
      // Cancelling must not leave a matured proposal lying around that
      // a later propose could inherit.
      const { pool, platform, fund } = await loadFixture(deployFixture)
      await fund(USDG("5000"))
      await pool.write.proposeRescue()
      await time.increase(RESCUE_DELAY)
      await pool.write.cancelRescue()

      await expect(
        pool.write.executeRescue([platform.account.address]),
      ).to.be.rejectedWith("Not proposed")

      await pool.write.proposeRescue()
      await expect(
        pool.write.executeRescue([platform.account.address]),
      ).to.be.rejectedWith("Timelock not elapsed")
    })

    it("consumes the proposal, so a second drain needs a fresh 30 days", async () => {
      const { pool, platform, fund } = await loadFixture(deployFixture)
      await fund(USDG("5000"))
      await pool.write.proposeRescue()
      await time.increase(RESCUE_DELAY)
      await pool.write.executeRescue([platform.account.address])

      await fund(USDG("100"))
      await expect(
        pool.write.executeRescue([platform.account.address]),
      ).to.be.rejectedWith("Not proposed")
    })

    it("is owner-only at every step", async () => {
      const { pool, platform, stranger } = await loadFixture(deployFixture)
      await expect(pool.write.proposeRescue({ account: stranger.account })).to.be.rejected
      await pool.write.proposeRescue()
      await expect(pool.write.cancelRescue({ account: stranger.account })).to.be.rejected
      await time.increase(RESCUE_DELAY)
      await expect(
        pool.write.executeRescue([platform.account.address], { account: stranger.account }),
      ).to.be.rejected
    })

    it("refuses a zero recipient", async () => {
      const { pool, fund } = await loadFixture(deployFixture)
      await fund(USDG("100"))
      await pool.write.proposeRescue()
      await time.increase(RESCUE_DELAY)
      await expect(pool.write.executeRescue([zeroAddress])).to.be.rejectedWith("Recipient cannot be zero")
    })
  })

  describe("stray assets", () => {
    it("accepts native ETH instead of reverting the sale that sent it", async () => {
      // A royalty denominated in ETH must not be able to revert. If it
      // can, we break someone else's trade to protect our own
      // bookkeeping preference.
      const { pool, owner } = await loadFixture(deployFixture)
      await owner.sendTransaction({ to: pool.address, value: 10n ** 18n })
      const pub = await hre.viem.getPublicClient()
      expect(await pub.getBalance({ address: pool.address })).to.equal(10n ** 18n)
    })

    it("lets the owner sweep native ETH out", async () => {
      const { pool, owner, platform } = await loadFixture(deployFixture)
      const pub = await hre.viem.getPublicClient()
      const before = await pub.getBalance({ address: platform.account.address })

      await owner.sendTransaction({ to: pool.address, value: 10n ** 18n })
      await pool.write.sweepNative([platform.account.address])

      expect(await pub.getBalance({ address: pool.address })).to.equal(0n)
      expect(await pub.getBalance({ address: platform.account.address })).to.equal(
        before + 10n ** 18n,
      )
    })

    it("sweeps a foreign ERC-20", async () => {
      const { pool, platform } = await loadFixture(deployFixture)
      const weth = await hre.viem.deployContract("MockERC20", ["Wrapped Ether", "WETH", 18])
      await weth.write.mint([pool.address, 5n * 10n ** 18n])

      await pool.write.sweepForeignToken([weth.address, platform.account.address])
      expect(await weth.read.balanceOf([platform.account.address])).to.equal(5n * 10n ** 18n)
      expect(await weth.read.balanceOf([pool.address])).to.equal(0n)
    })

    // The one that matters. sweepForeignToken is the only function on
    // this contract that moves an arbitrary ERC-20, so if it accepted
    // USDG it would be a single call that drains money users hold
    // merkle claims on — past SWEEP_DELAY, past RESCUE_DELAY, past
    // every timelock the contract has.
    it("refuses to touch the settlement token", async () => {
      const { pool, usdg, alice, platform, fund } = await loadFixture(deployFixture)
      await fund(USDG("1000"))
      const t = tree([{ claimant: getAddress(alice.account.address), cumulative: USDG("400") }])
      await pool.write.settleCycle([
        CYCLE, [COMP_PEPS], [10000n], [t.root], 0n, platform.account.address,
      ])

      await expect(
        pool.write.sweepForeignToken([usdg.address, platform.account.address]),
      ).to.be.rejectedWith("Cannot sweep the settlement token")

      // And the claim still pays, because nothing moved.
      await pool.write.claim([alice.account.address, CYCLE, COMP_PEPS, USDG("400"), t.proof(0)])
      expect(await usdg.read.balanceOf([alice.account.address])).to.equal(USDG("400"))
    })

    it("leaves USDG accounting untouched when a foreign asset passes through", async () => {
      // Sweeping WETH must not perturb the pool's view of its own
      // settlement balance — settleCycle snapshots token.balanceOf, so
      // a leak here would misallocate a whole cycle.
      const { pool, usdg, platform, fund } = await loadFixture(deployFixture)
      await fund(USDG("1000"))
      const weth = await hre.viem.deployContract("MockERC20", ["Wrapped Ether", "WETH", 18])
      await weth.write.mint([pool.address, 5n * 10n ** 18n])
      await pool.write.sweepForeignToken([weth.address, platform.account.address])

      expect(await pool.read.balance()).to.equal(USDG("1000"))
      await pool.write.settleCycle([
        CYCLE, [COMP_PEPS], [10000n], [ZERO_ROOT], 0n, platform.account.address,
      ])
      const alloc = await pool.read.compAlloc([CYCLE, COMP_PEPS])
      expect(alloc[0]).to.equal(USDG("1000"))
    })

    it("is owner-only, and rejects zero addresses and empty balances", async () => {
      const { pool, owner, platform, stranger } = await loadFixture(deployFixture)
      const weth = await hre.viem.deployContract("MockERC20", ["Wrapped Ether", "WETH", 18])

      await expect(
        pool.write.sweepNative([platform.account.address], { account: stranger.account }),
      ).to.be.rejected
      await expect(
        pool.write.sweepForeignToken([weth.address, platform.account.address], {
          account: stranger.account,
        }),
      ).to.be.rejected

      await expect(pool.write.sweepNative([zeroAddress])).to.be.rejectedWith(
        "Recipient cannot be zero",
      )
      await expect(pool.write.sweepNative([platform.account.address])).to.be.rejectedWith(
        "No native balance",
      )

      await owner.sendTransaction({ to: pool.address, value: 1n })
      await expect(
        pool.write.sweepForeignToken([weth.address, platform.account.address]),
      ).to.be.rejectedWith("No balance of that asset")
      await expect(
        pool.write.sweepForeignToken([zeroAddress, platform.account.address]),
      ).to.be.rejectedWith("Zero asset")
    })
  })

  describe("ownership", () => {
    it("cannot be renounced", async () => {
      const { pool } = await loadFixture(deployFixture)
      // `pure` in the ABI, so viem files it under `read` — the call
      // still reverts, which is the point. An owner-less pool can
      // never settle, amend, sweep or rescue again.
      await expect(pool.read.renounceOwnership()).to.be.rejectedWith("renounce disabled")
    })

    it("hands over in two steps", async () => {
      const { pool, owner, stranger } = await loadFixture(deployFixture)
      await pool.write.transferOwnership([stranger.account.address])
      // Still the old owner until the new one accepts — a typo'd
      // address cannot orphan the pool.
      expect(await pool.read.owner()).to.equal(getAddress(owner.account.address))
      await pool.write.acceptOwnership({ account: stranger.account })
      expect(await pool.read.owner()).to.equal(getAddress(stranger.account.address))
    })

    it("refuses a zero token or owner at construction", async () => {
      const { owner, usdg } = await loadFixture(deployFixture)
      await expect(
        hre.viem.deployContract("TeamFootyRewardsPool", [zeroAddress, owner.account.address]),
      ).to.be.rejected
      await expect(
        hre.viem.deployContract("TeamFootyRewardsPool", [usdg.address, zeroAddress]),
      ).to.be.rejected
    })
  })
})
