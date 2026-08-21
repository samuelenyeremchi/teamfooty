// TeamFootyMarket — the contract that moves real money.
//
// These are the first tests these contracts have ever had. They were
// written, reviewed and reasoned about, and never executed against an
// EVM. The market is where that mattered most: it holds the fee
// arithmetic, and it is the only path by which a card and a payment
// change hands.
//
// What the suite is actually trying to establish, in order:
//
//   1. The split is exact. Seller + pool + treasury must equal the
//      price, at every price, with no dust left anywhere. USDG has six
//      decimals, so a rounding error is a real fraction of a cent that
//      someone either loses or is handed for free.
//   2. A listing whose backing disappeared cannot fill. The seller
//      keeps the card while it's listed, so they can sell it elsewhere
//      or revoke the approval — and `buy` has to notice.
//   3. The fee ceiling is real. MAX_FEE_BPS is the one number a user is
//      asked to trust; if the owner can route around it, the promise
//      is worthless.
//   4. A card sent to the contract by mistake bounces rather than being
//      trapped. The contract deliberately implements no ERC1155Receiver.

import { expect } from "chai"
import hre from "hardhat"
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers"
import { getAddress, parseUnits } from "viem"

const USDG = (n: string) => parseUnits(n, 6)

/** 10% fee, 90/10 to pool/treasury — the live configuration. */
const FEE_BPS = 1000
const POOL_SHARE_BPS = 9000
/** The permanent ceiling. 15%, deliberately above the live 10% so the
 *  rate has room to move without a redeploy. */
const MAX_FEE_BPS = 1500

const TOKEN_ID = 42n

async function deployFixture() {
  const [owner, seller, buyer, pool, treasury, stranger] = await hre.viem.getWalletClients()
  const pub = await hre.viem.getPublicClient()

  const usdg = await hre.viem.deployContract("MockERC20", ["USDG", "USDG", 6])
  const cards = await hre.viem.deployContract("TeamFootyCards", [
    "https://example.test/{id}.json",
    owner.account.address,
  ])
  const market = await hre.viem.deployContract("TeamFootyMarket", [
    usdg.address,
    cards.address,
    pool.account.address,
    treasury.account.address,
    MAX_FEE_BPS,
    FEE_BPS,
    POOL_SHARE_BPS,
    owner.account.address,
  ])

  // A registered player with a small cap, and one copy in the seller's
  // hands. Supply caps are permanent on this contract, so the number
  // here is arbitrary but must be > 0.
  await cards.write.registerPlayer([TOKEN_ID, 20n])
  await cards.write.setMinter([owner.account.address, true])
  await cards.write.mint([seller.account.address, TOKEN_ID, 1n])

  await usdg.write.mint([buyer.account.address, USDG("1000")])

  return { owner, seller, buyer, pool, treasury, stranger, pub, usdg, cards, market }
}

/** Seller approves the market and lists at `price`. Returns the id. */
async function listCard(
  f: Awaited<ReturnType<typeof deployFixture>>,
  price: bigint,
): Promise<bigint> {
  const { cards, market, seller } = f
  await cards.write.setApprovalForAll([market.address, true], { account: seller.account })
  const before = await market.read.nextListingId()
  await market.write.list([TOKEN_ID, 1n, price], { account: seller.account })
  return before
}

describe("TeamFootyMarket", () => {
  describe("the fee split", () => {
    it("pays seller + pool + treasury exactly the price", async () => {
      const f = await loadFixture(deployFixture)
      const { usdg, market, buyer, seller, pool, treasury } = f
      const price = USDG("100")

      const id = await listCard(f, price)
      await usdg.write.approve([market.address, price], { account: buyer.account })
      await market.write.buy([id, price], { account: buyer.account })

      const sellerGot = await usdg.read.balanceOf([seller.account.address])
      const poolGot = await usdg.read.balanceOf([pool.account.address])
      const treasuryGot = await usdg.read.balanceOf([treasury.account.address])

      // 10% fee on 100 = 10; 90% of that to the pool = 9, remainder 1.
      expect(sellerGot).to.equal(USDG("90"))
      expect(poolGot).to.equal(USDG("9"))
      expect(treasuryGot).to.equal(USDG("1"))
      expect(sellerGot + poolGot + treasuryGot).to.equal(price)
    })

    it("leaves no dust at prices that don't divide cleanly", async () => {
      // The reason `treasuryFee` is computed as `fee - poolFee` rather
      // than its own percentage: two independent roundings can leave a
      // unit stranded in the contract, and the contract holds no
      // balance, so a stranded unit is a failed transfer.
      const awkward = ["0.01", "0.07", "1.11", "33.33", "99.99", "0.03", "7.77"]
      for (const p of awkward) {
        const f = await loadFixture(deployFixture)
        const { usdg, market, buyer, seller, pool, treasury } = f
        const price = USDG(p)

        const id = await listCard(f, price)
        await usdg.write.approve([market.address, price], { account: buyer.account })
        await market.write.buy([id, price], { account: buyer.account })

        const total =
          (await usdg.read.balanceOf([seller.account.address])) +
          (await usdg.read.balanceOf([pool.account.address])) +
          (await usdg.read.balanceOf([treasury.account.address]))

        expect(total, `price ${p}`).to.equal(price)
        expect(await usdg.read.balanceOf([market.address]), `market holds dust at ${p}`).to.equal(0n)
      }
    })

    it("agrees with quote(), which is what the UI shows", async () => {
      const f = await loadFixture(deployFixture)
      const { usdg, market, buyer, seller, pool, treasury } = f
      const price = USDG("33.33")

      const [quotedSeller, quotedPool, quotedTreasury] = await market.read.quote([price])

      const id = await listCard(f, price)
      await usdg.write.approve([market.address, price], { account: buyer.account })
      await market.write.buy([id, price], { account: buyer.account })

      expect(await usdg.read.balanceOf([seller.account.address])).to.equal(quotedSeller)
      expect(await usdg.read.balanceOf([pool.account.address])).to.equal(quotedPool)
      expect(await usdg.read.balanceOf([treasury.account.address])).to.equal(quotedTreasury)
    })

    it("charges the buyer exactly the price and no more", async () => {
      const f = await loadFixture(deployFixture)
      const { usdg, market, buyer } = f
      const price = USDG("100")
      const before = await usdg.read.balanceOf([buyer.account.address])

      const id = await listCard(f, price)
      await usdg.write.approve([market.address, price], { account: buyer.account })
      await market.write.buy([id, price], { account: buyer.account })

      expect(before - (await usdg.read.balanceOf([buyer.account.address]))).to.equal(price)
    })

    it("moves the card in the same transaction", async () => {
      const f = await loadFixture(deployFixture)
      const { usdg, cards, market, buyer, seller } = f
      const price = USDG("50")

      const id = await listCard(f, price)
      await usdg.write.approve([market.address, price], { account: buyer.account })
      await market.write.buy([id, price], { account: buyer.account })

      expect(await cards.read.balanceOf([buyer.account.address, TOKEN_ID])).to.equal(1n)
      expect(await cards.read.balanceOf([seller.account.address, TOKEN_ID])).to.equal(0n)
    })
  })

  describe("a listing whose backing disappeared", () => {
    it("cannot fill after the seller transfers the card away", async () => {
      const f = await loadFixture(deployFixture)
      const { usdg, cards, market, buyer, seller, stranger } = f
      const price = USDG("50")
      const id = await listCard(f, price)

      // The card never left the seller's wallet, so they can still
      // send it anywhere. This is the cost of escrow-free listing and
      // the reason `buy` re-checks.
      await cards.write.safeTransferFrom(
        [seller.account.address, stranger.account.address, TOKEN_ID, 1n, "0x"],
        { account: seller.account },
      )

      await usdg.write.approve([market.address, price], { account: buyer.account })
      await expect(
        market.write.buy([id, price], { account: buyer.account }),
      ).to.be.rejectedWith("Seller no longer holds card")
    })

    it("cannot fill after the seller revokes approval", async () => {
      const f = await loadFixture(deployFixture)
      const { usdg, cards, market, buyer, seller } = f
      const price = USDG("50")
      const id = await listCard(f, price)

      await cards.write.setApprovalForAll([market.address, false], { account: seller.account })

      await usdg.write.approve([market.address, price], { account: buyer.account })
      await expect(
        market.write.buy([id, price], { account: buyer.account }),
      ).to.be.rejectedWith("Seller approval revoked")
    })

    it("takes no payment when the card leg cannot happen", async () => {
      const f = await loadFixture(deployFixture)
      const { usdg, cards, market, buyer, seller } = f
      const price = USDG("50")
      const id = await listCard(f, price)
      const before = await usdg.read.balanceOf([buyer.account.address])

      await cards.write.setApprovalForAll([market.address, false], { account: seller.account })
      await usdg.write.approve([market.address, price], { account: buyer.account })
      await market.write.buy([id, price], { account: buyer.account }).catch(() => {})

      // The whole point of one transaction: a failed card leg cannot
      // leave the buyer debited.
      expect(await usdg.read.balanceOf([buyer.account.address])).to.equal(before)
    })

    it("refuses a listing that was never approved", async () => {
      const f = await loadFixture(deployFixture)
      const { market, seller } = f
      await expect(
        market.write.list([TOKEN_ID, 1n, USDG("10")], { account: seller.account }),
      ).to.be.rejectedWith("Market not approved")
    })

    it("refuses to list a card the seller doesn't hold", async () => {
      const f = await loadFixture(deployFixture)
      const { cards, market, stranger } = f
      await cards.write.setApprovalForAll([market.address, true], { account: stranger.account })
      await expect(
        market.write.list([TOKEN_ID, 1n, USDG("10")], { account: stranger.account }),
      ).to.be.rejectedWith("Insufficient balance")
    })

    it("reports fillability without anyone having to try", async () => {
      const f = await loadFixture(deployFixture)
      const { cards, market, seller } = f
      const id = await listCard(f, USDG("10"))

      expect(await market.read.isFillable([id])).to.equal(true)
      await cards.write.setApprovalForAll([market.address, false], { account: seller.account })
      expect(await market.read.isFillable([id])).to.equal(false)
    })
  })

  describe("price protection", () => {
    it("refuses a fill above the buyer's maximum", async () => {
      // Guards the window between a client reading a listing and the
      // transaction landing.
      const f = await loadFixture(deployFixture)
      const { usdg, market, buyer } = f
      const id = await listCard(f, USDG("100"))

      await usdg.write.approve([market.address, USDG("100")], { account: buyer.account })
      await expect(
        market.write.buy([id, USDG("99")], { account: buyer.account }),
      ).to.be.rejectedWith("Price exceeds max")
    })

    it("fills when the maximum is generous", async () => {
      const f = await loadFixture(deployFixture)
      const { usdg, market, buyer, seller } = f
      const id = await listCard(f, USDG("100"))

      await usdg.write.approve([market.address, USDG("100")], { account: buyer.account })
      await market.write.buy([id, USDG("150")], { account: buyer.account })
      expect(await usdg.read.balanceOf([seller.account.address])).to.equal(USDG("90"))
    })
  })

  describe("listing lifecycle", () => {
    it("cannot be filled twice", async () => {
      const f = await loadFixture(deployFixture)
      const { usdg, cards, market, buyer, seller } = f
      const price = USDG("10")
      const id = await listCard(f, price)

      await usdg.write.approve([market.address, price * 2n], { account: buyer.account })
      await market.write.buy([id, price], { account: buyer.account })

      // Put a second copy in the seller's hands so the failure is the
      // closed listing rather than a missing card.
      await cards.write.mint([seller.account.address, TOKEN_ID, 1n])
      await expect(
        market.write.buy([id, price], { account: buyer.account }),
      ).to.be.rejectedWith("Not active")
    })

    it("never reuses a listing id", async () => {
      // A cancelled or filled id must not be resurrectable against a
      // stale client holding the old number.
      const f = await loadFixture(deployFixture)
      const { market, seller } = f
      const first = await listCard(f, USDG("10"))
      await market.write.cancel([first], { account: seller.account })
      const second = await listCard(f, USDG("10"))
      expect(second).to.equal(first + 1n)
    })

    it("lets the seller cancel, and nobody else", async () => {
      const f = await loadFixture(deployFixture)
      const { market, seller, stranger } = f
      const id = await listCard(f, USDG("10"))

      await expect(
        market.write.cancel([id], { account: stranger.account }),
      ).to.be.rejectedWith("Not seller")
      await market.write.cancel([id], { account: seller.account })
      expect(await market.read.isFillable([id])).to.equal(false)
    })

    it("lets the owner pull a listing during an incident", async () => {
      const f = await loadFixture(deployFixture)
      const { market, owner } = f
      const id = await listCard(f, USDG("10"))
      await market.write.cancel([id], { account: owner.account })
      expect(await market.read.isFillable([id])).to.equal(false)
    })

    it("refuses a seller buying their own listing", async () => {
      const f = await loadFixture(deployFixture)
      const { usdg, market, seller } = f
      const price = USDG("10")
      const id = await listCard(f, price)

      await usdg.write.mint([seller.account.address, price])
      await usdg.write.approve([market.address, price], { account: seller.account })
      await expect(
        market.write.buy([id, price], { account: seller.account }),
      ).to.be.rejectedWith("Cannot buy own listing")
    })

    it("rejects a zero price and a zero amount", async () => {
      const f = await loadFixture(deployFixture)
      const { cards, market, seller } = f
      await cards.write.setApprovalForAll([market.address, true], { account: seller.account })
      await expect(
        market.write.list([TOKEN_ID, 1n, 0n], { account: seller.account }),
      ).to.be.rejectedWith("Price must be > 0")
      await expect(
        market.write.list([TOKEN_ID, 0n, USDG("1")], { account: seller.account }),
      ).to.be.rejectedWith("Amount must be > 0")
    })
  })

  describe("the fee ceiling", () => {
    it("cannot be exceeded by the owner", async () => {
      // MAX_FEE_BPS is the one number a user is asked to trust. If the
      // owner can route around it the promise is worthless.
      const f = await loadFixture(deployFixture)
      const { market, owner } = f
      await expect(
        market.write.setFee([MAX_FEE_BPS + 1, POOL_SHARE_BPS], { account: owner.account }),
      ).to.be.rejectedWith("Fee above ceiling")
    })

    it("allows a change up to the ceiling, and applies it", async () => {
      const f = await loadFixture(deployFixture)
      const { usdg, market, owner, buyer, seller } = f
      await market.write.setFee([MAX_FEE_BPS, POOL_SHARE_BPS], { account: owner.account })

      const price = USDG("100")
      const id = await listCard(f, price)
      await usdg.write.approve([market.address, price], { account: buyer.account })
      await market.write.buy([id, price], { account: buyer.account })

      // 15% fee → seller keeps 85.
      expect(await usdg.read.balanceOf([seller.account.address])).to.equal(USDG("85"))
    })

    it("cannot be changed by anyone but the owner", async () => {
      const f = await loadFixture(deployFixture)
      const { market, stranger } = f
      await expect(market.write.setFee([500, 5000], { account: stranger.account })).to.be.rejected
    })

    it("is immutable — no setter exists", async () => {
      const f = await loadFixture(deployFixture)
      expect(await f.market.read.MAX_FEE_BPS()).to.equal(MAX_FEE_BPS)
      expect(Object.keys(f.market.write)).to.not.include("setMaxFeeBps")
    })

    it("supports a zero fee", async () => {
      const f = await loadFixture(deployFixture)
      const { usdg, market, owner, buyer, seller } = f
      await market.write.setFee([0, 0], { account: owner.account })

      const price = USDG("100")
      const id = await listCard(f, price)
      await usdg.write.approve([market.address, price], { account: buyer.account })
      await market.write.buy([id, price], { account: buyer.account })

      expect(await usdg.read.balanceOf([seller.account.address])).to.equal(price)
    })
  })

  describe("pausing", () => {
    it("stops listing and buying, and cancelling still works", async () => {
      // Cancel must survive a pause: freezing the market shouldn't trap
      // a seller's card behind a standing approval they want to exit.
      const f = await loadFixture(deployFixture)
      const { cards, market, owner, seller } = f
      const id = await listCard(f, USDG("10"))

      await market.write.pause({ account: owner.account })
      await expect(
        market.write.list([TOKEN_ID, 1n, USDG("5")], { account: seller.account }),
      ).to.be.rejected
      await market.write.cancel([id], { account: seller.account })

      await market.write.unpause({ account: owner.account })
      await cards.write.setApprovalForAll([market.address, true], { account: seller.account })
      await market.write.list([TOKEN_ID, 1n, USDG("5")], { account: seller.account })
    })
  })

  describe("custody", () => {
    it("bounces a card sent to it by mistake", async () => {
      // The contract implements no ERC1155Receiver, deliberately. It
      // never needs to hold a card, and accepting one would mean a
      // mis-sent card is trapped forever.
      const f = await loadFixture(deployFixture)
      const { cards, market, seller } = f
      await expect(
        cards.write.safeTransferFrom(
          [seller.account.address, market.address, TOKEN_ID, 1n, "0x"],
          { account: seller.account },
        ),
      ).to.be.rejected
    })

    it("holds no balance of anything after a sale", async () => {
      const f = await loadFixture(deployFixture)
      const { usdg, cards, market, buyer } = f
      const price = USDG("77.77")
      const id = await listCard(f, price)
      await usdg.write.approve([market.address, price], { account: buyer.account })
      await market.write.buy([id, price], { account: buyer.account })

      expect(await usdg.read.balanceOf([market.address])).to.equal(0n)
      expect(await cards.read.balanceOf([market.address, TOKEN_ID])).to.equal(0n)
    })
  })

  describe("ownership", () => {
    it("cannot be renounced", async () => {
      // An owner-less market can never be unpaused, so pausing for an
      // incident and then losing the owner strands every open listing.
      const { market } = await loadFixture(deployFixture)
      await expect(market.read.renounceOwnership()).to.be.rejectedWith("renounce disabled")
    })

    it("hands over in two steps", async () => {
      const { market, owner, stranger } = await loadFixture(deployFixture)
      await market.write.transferOwnership([stranger.account.address])
      expect(await market.read.owner()).to.equal(getAddress(owner.account.address))
      await market.write.acceptOwnership({ account: stranger.account })
      expect(await market.read.owner()).to.equal(getAddress(stranger.account.address))
    })
  })

  describe("deployment guards", () => {
    it("refuses a fee above the ceiling at construction", async () => {
      const [owner, , , pool, treasury] = await hre.viem.getWalletClients()
      const usdg = await hre.viem.deployContract("MockERC20", ["USDG", "USDG", 6])
      const cards = await hre.viem.deployContract("TeamFootyCards", [
        "https://example.test/{id}.json",
        owner.account.address,
      ])
      await expect(
        hre.viem.deployContract("TeamFootyMarket", [
          usdg.address,
          cards.address,
          pool.account.address,
          treasury.account.address,
          1000,
          1500, // above the ceiling
          POOL_SHARE_BPS,
          owner.account.address,
        ]),
      ).to.be.rejected
    })

    it("records the recipients it was given", async () => {
      const f = await loadFixture(deployFixture)
      expect(getAddress(await f.market.read.rewardsPool())).to.equal(
        getAddress(f.pool.account.address),
      )
      expect(getAddress(await f.market.read.treasury())).to.equal(
        getAddress(f.treasury.account.address),
      )
    })
  })
})
