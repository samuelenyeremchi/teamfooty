// TeamFootyRoyaltySplitter — the contract that makes venue irrelevant.
//
// Its whole job is that a card trading on OpenSea funds the rewards
// pool exactly as much as one trading in-app. That reduces to three
// claims worth testing:
//
//   1. The split matches TeamFootyMarket's, to the unit, at awkward
//      amounts. USDG has six decimals; a rounding error here is a real
//      fraction of a cent that either the pool or the treasury is
//      quietly handed.
//   2. It cannot strand value. ETH must not revert the sale that sent
//      it, and every asset that can arrive must have a way out.
//   3. Permissionless does not mean redirectable. `release` is open to
//      anyone, so the test that matters is that a hostile caller still
//      cannot move a single unit anywhere except the two immutable
//      recipients.

import { expect } from "chai"
import hre from "hardhat"
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers"
import { getAddress, parseUnits, zeroAddress } from "viem"

const USDG = (n: string) => parseUnits(n, 6)

/** 90% to the pool, 10% to the treasury — the same split
 *  TeamFootyMarket applies to its 10% fee. */
const POOL_SHARE_BPS = 9000

async function deployFixture() {
  const [owner, pool, treasury, stranger] = await hre.viem.getWalletClients()
  const pub = await hre.viem.getPublicClient()

  const usdg = await hre.viem.deployContract("MockERC20", ["USDG", "USDG", 6])
  const splitter = await hre.viem.deployContract("TeamFootyRoyaltySplitter", [
    usdg.address,
    pool.account.address,
    treasury.account.address,
    POOL_SHARE_BPS,
  ])

  return { owner, pool, treasury, stranger, pub, usdg, splitter }
}

describe("TeamFootyRoyaltySplitter", () => {
  describe("the split", () => {
    it("mirrors the in-app fee split exactly", async () => {
      const { splitter, usdg, pool, treasury } = await loadFixture(deployFixture)
      await usdg.write.mint([splitter.address, USDG("100")])

      await splitter.write.release()

      expect(await usdg.read.balanceOf([pool.account.address])).to.equal(USDG("90"))
      expect(await usdg.read.balanceOf([treasury.account.address])).to.equal(USDG("10"))
      expect(await splitter.read.pending()).to.equal(0n)
    })

    it("loses nothing at awkward amounts", async () => {
      // A 10% royalty on a real listing price rarely divides evenly at
      // six decimals. Whatever truncation happens, pool + treasury must
      // still equal the whole balance — no unit invented, none lost.
      for (const amount of ["0.01", "0.07", "1.11", "33.33", "99.99", "7.77", "0.000001"]) {
        const { splitter, usdg, pool, treasury } = await loadFixture(deployFixture)
        const royalty = USDG(amount)
        await usdg.write.mint([splitter.address, royalty])

        await splitter.write.release()

        const toPool = await usdg.read.balanceOf([pool.account.address])
        const toTreasury = await usdg.read.balanceOf([treasury.account.address])
        expect(toPool + toTreasury, `total for ${amount}`).to.equal(royalty)
        expect(await usdg.read.balanceOf([splitter.address]), `dust for ${amount}`).to.equal(0n)
      }
    })

    it("refuses an empty release rather than emitting a no-op", async () => {
      const { splitter } = await loadFixture(deployFixture)
      await expect(splitter.write.release()).to.be.rejectedWith("Nothing to release")
    })

    it("splits repeatedly as royalties trickle in", async () => {
      const { splitter, usdg, pool, treasury } = await loadFixture(deployFixture)
      for (const amount of ["10", "25", "0.5"]) {
        await usdg.write.mint([splitter.address, USDG(amount)])
        await splitter.write.release()
      }
      const toPool = await usdg.read.balanceOf([pool.account.address])
      const toTreasury = await usdg.read.balanceOf([treasury.account.address])
      expect(toPool + toTreasury).to.equal(USDG("35.5"))
      expect(toPool).to.equal(USDG("31.95"))
    })
  })

  describe("permissionless, but not redirectable", () => {
    it("lets a stranger trigger the split, and pays them nothing", async () => {
      // Open to anyone on purpose — a keeper, a cron, a user. The
      // safety is that recipients are immutable, so the worst a caller
      // can do is spend gas moving our money to our own addresses.
      const { splitter, usdg, pool, treasury, stranger } = await loadFixture(deployFixture)
      await usdg.write.mint([splitter.address, USDG("100")])

      await splitter.write.release({ account: stranger.account })

      expect(await usdg.read.balanceOf([stranger.account.address])).to.equal(0n)
      expect(await usdg.read.balanceOf([pool.account.address])).to.equal(USDG("90"))
      expect(await usdg.read.balanceOf([treasury.account.address])).to.equal(USDG("10"))
    })

    it("has no setter for either recipient or the split", async () => {
      // Immutable by construction. If any of these ever appear, the
      // trust argument in the contract header stops being true.
      const { splitter } = await loadFixture(deployFixture)
      const names = (splitter.abi as readonly { type: string; name?: string }[])
        .filter((e) => e.type === "function")
        .map((e) => e.name)
      for (const forbidden of [
        "setTreasury", "setRewardsPool", "setPoolShare", "transferOwnership", "owner",
      ]) {
        expect(names, `${forbidden} must not exist`).to.not.include(forbidden)
      }
    })
  })

  describe("assets that are not USDG", () => {
    it("accepts native ETH instead of reverting the sale", async () => {
      const { splitter, owner, pub } = await loadFixture(deployFixture)
      await owner.sendTransaction({ to: splitter.address, value: 10n ** 18n })
      expect(await pub.getBalance({ address: splitter.address })).to.equal(10n ** 18n)
    })

    it("forwards ETH whole to the treasury and records what the pool is owed", async () => {
      const { splitter, owner, treasury, pub } = await loadFixture(deployFixture)
      const before = await pub.getBalance({ address: treasury.account.address })
      await owner.sendTransaction({ to: splitter.address, value: 10n ** 18n })

      await splitter.write.releaseNative()

      expect(await pub.getBalance({ address: splitter.address })).to.equal(0n)
      expect(await pub.getBalance({ address: treasury.account.address })).to.equal(
        before + 10n ** 18n,
      )
      const logs = await pub.getContractEvents({
        address: splitter.address,
        abi: splitter.abi,
        eventName: "NativeForwarded",
      })
      expect(logs).to.have.length(1)
      // 90% of 1 ETH — the obligation, not a transfer.
      expect(logs[0].args.poolOwed).to.equal(9n * 10n ** 17n)
    })

    it("forwards WETH whole to the treasury with the same receipt", async () => {
      const { splitter, treasury, pub } = await loadFixture(deployFixture)
      const weth = await hre.viem.deployContract("MockERC20", ["Wrapped Ether", "WETH", 18])
      await weth.write.mint([splitter.address, 4n * 10n ** 18n])

      await splitter.write.releaseForeignToken([weth.address])

      expect(await weth.read.balanceOf([treasury.account.address])).to.equal(4n * 10n ** 18n)
      const logs = await pub.getContractEvents({
        address: splitter.address,
        abi: splitter.abi,
        eventName: "ForeignAssetForwarded",
      })
      expect(logs[0].args.poolOwed).to.equal(36n * 10n ** 17n)
    })

    // Without this guard, anyone could route USDG through the foreign
    // path and hand the treasury the pool's 90%.
    it("refuses to send the settlement token down the foreign path", async () => {
      const { splitter, usdg, pool, treasury } = await loadFixture(deployFixture)
      await usdg.write.mint([splitter.address, USDG("100")])

      await expect(
        splitter.write.releaseForeignToken([usdg.address]),
      ).to.be.rejectedWith("Use release() for the settlement token")

      // Still splittable the right way.
      await splitter.write.release()
      expect(await usdg.read.balanceOf([pool.account.address])).to.equal(USDG("90"))
      expect(await usdg.read.balanceOf([treasury.account.address])).to.equal(USDG("10"))
    })

    it("rejects empty balances and the zero asset", async () => {
      const { splitter } = await loadFixture(deployFixture)
      const weth = await hre.viem.deployContract("MockERC20", ["Wrapped Ether", "WETH", 18])
      await expect(splitter.write.releaseNative()).to.be.rejectedWith("No native balance")
      await expect(
        splitter.write.releaseForeignToken([weth.address]),
      ).to.be.rejectedWith("No balance of that asset")
      await expect(
        splitter.write.releaseForeignToken([zeroAddress]),
      ).to.be.rejectedWith("Zero asset")
    })
  })

  describe("deployment guards", () => {
    it("refuses zero addresses and a share above 100%", async () => {
      const { usdg, pool, treasury } = await loadFixture(deployFixture)
      const token = usdg.address
      const poolAddr = pool.account.address
      const treasuryAddr = treasury.account.address

      await expect(hre.viem.deployContract("TeamFootyRoyaltySplitter",
        [zeroAddress, poolAddr, treasuryAddr, POOL_SHARE_BPS])).to.be.rejected
      await expect(hre.viem.deployContract("TeamFootyRoyaltySplitter",
        [token, zeroAddress, treasuryAddr, POOL_SHARE_BPS])).to.be.rejected
      await expect(hre.viem.deployContract("TeamFootyRoyaltySplitter",
        [token, poolAddr, zeroAddress, POOL_SHARE_BPS])).to.be.rejected
      await expect(hre.viem.deployContract("TeamFootyRoyaltySplitter",
        [token, poolAddr, treasuryAddr, 10001])).to.be.rejected
    })

    it("records what it was given", async () => {
      const { splitter, usdg, pool, treasury } = await loadFixture(deployFixture)
      expect(await splitter.read.settlementToken()).to.equal(getAddress(usdg.address))
      expect(await splitter.read.rewardsPool()).to.equal(getAddress(pool.account.address))
      expect(await splitter.read.treasury()).to.equal(getAddress(treasury.account.address))
      expect(await splitter.read.poolShareBps()).to.equal(POOL_SHARE_BPS)
    })
  })
})
