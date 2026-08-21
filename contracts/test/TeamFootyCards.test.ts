// TeamFootyCards — the contract that holds the supply promise.
//
// The whole card economy rests on one claim: there will only ever be
// 20 of a World Class player, 80 Elite, 250 First Team, 650 Squad. If
// that can be broken — by a second registration, by minting past the
// cap, by a burn freeing a slot — the scarcity people are paying for
// isn't real, and no amount of application code can put it back.
//
// So the suite is mostly about supply, and about the two powers the
// contract deliberately does not have.
//
//   1. A cap is set once and is permanent. Re-registration is refused,
//      which is what makes "20 of these exist" a statement rather than
//      a current setting.
//   2. Minting stops at the cap, in every path.
//   3. Burning destroys supply rather than freeing it. `totalMinted`
//      never decreases, so a burned card is gone and the slot does not
//      come back for someone else.
//   4. Nobody — including the owner — can move a holder's card.
//      `adminTransfer` was removed for exactly this reason and the
//      tests assert its absence.

import { expect } from "chai"
import hre from "hardhat"
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers"
import { getAddress } from "viem"

const WORLD_CLASS_CAP = 20n
const TOKEN_A = 1n
const TOKEN_B = 2n

async function deployFixture() {
  const [owner, minter, holder, other] = await hre.viem.getWalletClients()
  const cards = await hre.viem.deployContract("TeamFootyCards", [
    "https://example.test/{id}.json",
    owner.account.address,
  ])
  await cards.write.setMinter([minter.account.address, true])
  await cards.write.registerPlayer([TOKEN_A, WORLD_CLASS_CAP])
  return { owner, minter, holder, other, cards }
}

describe("TeamFootyCards", () => {
  describe("supply is permanent", () => {
    it("refuses to register the same player twice", async () => {
      // This is what makes a cap a promise. If it could be re-set, "20
      // of these exist" would only ever mean "20 today".
      const { cards } = await loadFixture(deployFixture)
      await expect(cards.write.registerPlayer([TOKEN_A, 999n])).to.be.rejectedWith(
        "Player already registered",
      )
      expect(await cards.read.maxSupply([TOKEN_A])).to.equal(WORLD_CLASS_CAP)
    })

    it("refuses a zero cap", async () => {
      const { cards } = await loadFixture(deployFixture)
      await expect(cards.write.registerPlayer([TOKEN_B, 0n])).to.be.rejectedWith(
        "Supply must be > 0",
      )
    })

    it("registers a batch, and rejects mismatched lengths", async () => {
      const { cards } = await loadFixture(deployFixture)
      await cards.write.registerPlayers([[TOKEN_B, 3n], [80n, 250n]])
      expect(await cards.read.maxSupply([TOKEN_B])).to.equal(80n)
      expect(await cards.read.maxSupply([3n])).to.equal(250n)

      await expect(
        cards.write.registerPlayers([[4n, 5n], [10n]]),
      ).to.be.rejectedWith("Length mismatch")
    })

    it("only the owner can register", async () => {
      const { cards, minter } = await loadFixture(deployFixture)
      await expect(
        cards.write.registerPlayer([TOKEN_B, 10n], { account: minter.account }),
      ).to.be.rejected
    })
  })

  describe("minting stops at the cap", () => {
    it("refuses a single mint that would exceed it", async () => {
      const { cards, minter, holder } = await loadFixture(deployFixture)
      await expect(
        cards.write.mint([holder.account.address, TOKEN_A, WORLD_CLASS_CAP + 1n], {
          account: minter.account,
        }),
      ).to.be.rejectedWith("Would exceed supply")
    })

    it("refuses the mint that would tip it over, after partial mints", async () => {
      const { cards, minter, holder } = await loadFixture(deployFixture)
      await cards.write.mint([holder.account.address, TOKEN_A, 19n], { account: minter.account })
      await cards.write.mint([holder.account.address, TOKEN_A, 1n], { account: minter.account })
      expect(await cards.read.totalMinted([TOKEN_A])).to.equal(WORLD_CLASS_CAP)

      await expect(
        cards.write.mint([holder.account.address, TOKEN_A, 1n], { account: minter.account }),
      ).to.be.rejectedWith("Would exceed supply")
    })

    it("refuses a pack containing an exhausted player", async () => {
      // The pack path counts separately from `mint`, so it needs its
      // own proof — a cap enforced in one path and not the other is
      // not enforced.
      const { cards, minter, holder } = await loadFixture(deployFixture)
      await cards.write.registerPlayer([TOKEN_B, 1n])
      await cards.write.mint([holder.account.address, TOKEN_B, 1n], { account: minter.account })

      await expect(
        cards.write.mintPack([holder.account.address, [TOKEN_A, TOKEN_B]], {
          account: minter.account,
        }),
      ).to.be.rejectedWith("Player supply exhausted")
    })

    it("refuses a pack with an unregistered player", async () => {
      const { cards, minter, holder } = await loadFixture(deployFixture)
      await expect(
        cards.write.mintPack([holder.account.address, [TOKEN_A, 9999n]], {
          account: minter.account,
        }),
      ).to.be.rejectedWith("Player not registered")
    })

    it("refuses an empty pack", async () => {
      const { cards, minter, holder } = await loadFixture(deployFixture)
      await expect(
        cards.write.mintPack([holder.account.address, []], { account: minter.account }),
      ).to.be.rejectedWith("Empty pack")
    })

    it("counts a whole pack against supply, not just the first card", async () => {
      const { cards, minter, holder } = await loadFixture(deployFixture)
      await cards.write.registerPlayer([TOKEN_B, 5n])
      await cards.write.mintPack([holder.account.address, [TOKEN_A, TOKEN_B]], {
        account: minter.account,
      })
      expect(await cards.read.totalMinted([TOKEN_A])).to.equal(1n)
      expect(await cards.read.totalMinted([TOKEN_B])).to.equal(1n)
      expect(await cards.read.balanceOf([holder.account.address, TOKEN_B])).to.equal(1n)
    })

    it("reports remaining supply and sold-out honestly", async () => {
      const { cards, minter, holder } = await loadFixture(deployFixture)
      expect(await cards.read.remainingSupply([TOKEN_A])).to.equal(WORLD_CLASS_CAP)
      expect(await cards.read.isSoldOut([TOKEN_A])).to.equal(false)

      await cards.write.mint([holder.account.address, TOKEN_A, WORLD_CLASS_CAP], {
        account: minter.account,
      })
      expect(await cards.read.remainingSupply([TOKEN_A])).to.equal(0n)
      expect(await cards.read.isSoldOut([TOKEN_A])).to.equal(true)
    })

    it("refuses minting to the zero address", async () => {
      const { cards, minter } = await loadFixture(deployFixture)
      await expect(
        cards.write.mint([
          "0x0000000000000000000000000000000000000000",
          TOKEN_A,
          1n,
        ], { account: minter.account }),
      ).to.be.rejectedWith("Zero address");
    })
  })

  describe("who can mint", () => {
    it("is minters and the owner, and nobody else", async () => {
      // Minting is separated from ownership so the hot wallet that
      // deals packs isn't the wallet that can change the fee or the
      // caps. Losing one shouldn't mean losing both.
      const { cards, minter, holder, other } = await loadFixture(deployFixture)
      await cards.write.mint([holder.account.address, TOKEN_A, 1n], { account: minter.account })
      await cards.write.mint([holder.account.address, TOKEN_A, 1n])

      await expect(
        cards.write.mint([holder.account.address, TOKEN_A, 1n], { account: other.account }),
      ).to.be.rejectedWith("Not a minter")
    })

    it("can have a minter revoked", async () => {
      const { cards, minter, holder } = await loadFixture(deployFixture)
      await cards.write.setMinter([minter.account.address, false])
      await expect(
        cards.write.mint([holder.account.address, TOKEN_A, 1n], { account: minter.account }),
      ).to.be.rejectedWith("Not a minter")
    })

    it("only the owner can grant minting", async () => {
      const { cards, other } = await loadFixture(deployFixture)
      await expect(
        cards.write.setMinter([other.account.address, true], { account: other.account }),
      ).to.be.rejected
    })
  })

  describe("burning destroys supply", () => {
    it("does not free the slot for someone else", async () => {
      // The most easily-got-wrong invariant here. If burning
      // decremented `totalMinted`, a Forge combine would quietly
      // re-open a World Class slot and the cap would be a revolving
      // door rather than a ceiling.
      const { cards, minter, holder } = await loadFixture(deployFixture)
      await cards.write.mint([holder.account.address, TOKEN_A, WORLD_CLASS_CAP], {
        account: minter.account,
      })
      await cards.write.burn([TOKEN_A, 5n], { account: holder.account })

      expect(await cards.read.balanceOf([holder.account.address, TOKEN_A])).to.equal(15n)
      expect(await cards.read.totalMinted([TOKEN_A])).to.equal(WORLD_CLASS_CAP)
      expect(await cards.read.isSoldOut([TOKEN_A])).to.equal(true)

      await expect(
        cards.write.mint([holder.account.address, TOKEN_A, 1n], { account: minter.account }),
      ).to.be.rejectedWith("Would exceed supply")
    })

    it("burns a batch", async () => {
      const { cards, minter, holder } = await loadFixture(deployFixture)
      await cards.write.registerPlayer([TOKEN_B, 10n])
      await cards.write.mint([holder.account.address, TOKEN_A, 3n], { account: minter.account })
      await cards.write.mint([holder.account.address, TOKEN_B, 3n], { account: minter.account })

      await cards.write.burnBatch([[TOKEN_A, TOKEN_B], [1n, 2n]], { account: holder.account })
      expect(await cards.read.balanceOf([holder.account.address, TOKEN_A])).to.equal(2n)
      expect(await cards.read.balanceOf([holder.account.address, TOKEN_B])).to.equal(1n)
    })

    it("cannot burn someone else's card", async () => {
      const { cards, minter, holder, other } = await loadFixture(deployFixture)
      await cards.write.mint([holder.account.address, TOKEN_A, 1n], { account: minter.account })
      await expect(cards.write.burn([TOKEN_A, 1n], { account: other.account })).to.be.rejected
    })
  })

  describe("custody", () => {
    it("gives the owner no way to move a holder's card", async () => {
      // `adminTransfer` and `adminBatchTransfer` were removed from this
      // contract. They moved tokens out of any address without
      // approval — a seizure function, and not something you can offer
      // people who bring their own wallet.
      //
      // Asserted on the ABI rather than by attempting a call, because
      // the point is that the function does not exist.
      const { cards } = await loadFixture(deployFixture)
      const names = Object.keys(cards.write)
      expect(names).to.not.include("adminTransfer")
      expect(names).to.not.include("adminBatchTransfer")
    })

    it("moves a card only with the holder's signature or approval", async () => {
      const { cards, minter, holder, other, owner } = await loadFixture(deployFixture)
      await cards.write.mint([holder.account.address, TOKEN_A, 1n], { account: minter.account })

      // The owner cannot take it.
      await expect(
        cards.write.safeTransferFrom(
          [holder.account.address, owner.account.address, TOKEN_A, 1n, "0x"],
          { account: owner.account },
        ),
      ).to.be.rejected

      // The holder can send it.
      await cards.write.safeTransferFrom(
        [holder.account.address, other.account.address, TOKEN_A, 1n, "0x"],
        { account: holder.account },
      )
      expect(await cards.read.balanceOf([other.account.address, TOKEN_A])).to.equal(1n)
    })

    it("honours an operator approval, and its revocation", async () => {
      const { cards, minter, holder, other } = await loadFixture(deployFixture)
      await cards.write.mint([holder.account.address, TOKEN_A, 2n], { account: minter.account })
      await cards.write.setApprovalForAll([other.account.address, true], {
        account: holder.account,
      })

      await cards.write.safeTransferFrom(
        [holder.account.address, other.account.address, TOKEN_A, 1n, "0x"],
        { account: other.account },
      )

      await cards.write.setApprovalForAll([other.account.address, false], {
        account: holder.account,
      })
      await expect(
        cards.write.safeTransferFrom(
          [holder.account.address, other.account.address, TOKEN_A, 1n, "0x"],
          { account: other.account },
        ),
      ).to.be.rejected
    })
  })

  describe("pausing", () => {
    it("freezes every supply movement, and unpause restores them", async () => {
      // The pause is a whole-contract freeze, not a transfer-only one:
      // `_update` carries `whenNotPaused`, so mints, transfers AND
      // burns all stop. That is the right shape for an emergency brake
      // — during an incident you do not want supply changing in either
      // direction, and burning is destruction rather than an exit, so
      // blocking it traps nobody's value.
      const { cards, minter, holder, other } = await loadFixture(deployFixture)
      await cards.write.mint([holder.account.address, TOKEN_A, 2n], { account: minter.account })
      await cards.write.pause()

      await expect(
        cards.write.mint([holder.account.address, TOKEN_A, 1n], { account: minter.account }),
      ).to.be.rejected
      await expect(
        cards.write.safeTransferFrom(
          [holder.account.address, other.account.address, TOKEN_A, 1n, "0x"],
          { account: holder.account },
        ),
      ).to.be.rejected
      await expect(
        cards.write.burn([TOKEN_A, 1n], { account: holder.account }),
      ).to.be.rejected

      await cards.write.unpause()
      await cards.write.mint([holder.account.address, TOKEN_A, 1n], { account: minter.account })
      await cards.write.burn([TOKEN_A, 1n], { account: holder.account })
      await cards.write.safeTransferFrom(
        [holder.account.address, other.account.address, TOKEN_A, 1n, "0x"],
        { account: holder.account },
      )
      expect(await cards.read.balanceOf([other.account.address, TOKEN_A])).to.equal(1n)
    })

    it("only the owner can pause", async () => {
      const { cards, other } = await loadFixture(deployFixture)
      await expect(cards.write.pause({ account: other.account })).to.be.rejected
    })
  })

  describe("metadata and royalty", () => {
    it("serves a per-token uri off the base", async () => {
      const { cards } = await loadFixture(deployFixture)
      expect(await cards.read.uri([TOKEN_A])).to.be.a("string").and.not.equal("")
    })

    it("lets the owner move the base uri", async () => {
      const { cards } = await loadFixture(deployFixture)
      await cards.write.setBaseURI(["https://cdn.example.test/{id}.json"])
      expect(await cards.read.uri([TOKEN_A])).to.contain("cdn.example.test")
    })

    it("defaults to the 10% ceiling", async () => {
      // Royalties are honored voluntarily, so asking for less than the
      // ceiling forfeits revenue without buying goodwill from any
      // marketplace that was going to ignore it anyway.
      const { cards } = await loadFixture(deployFixture)
      const [, amount] = await cards.read.royaltyInfo([TOKEN_A, 10_000n])
      expect(amount).to.equal(1000n)
    })

    it("caps royalty at 10% and refuses a zero receiver", async () => {
      const { cards, other } = await loadFixture(deployFixture)
      await expect(cards.write.setRoyalty([other.account.address, 1001n])).to.be.rejectedWith(
        "Max 10%",
      )
      await expect(
        cards.write.setRoyalty(["0x0000000000000000000000000000000000000000", 500n]),
      ).to.be.rejectedWith("Receiver cannot be zero address")

      await cards.write.setRoyalty([other.account.address, 500n])
      const [receiver, amount] = await cards.read.royaltyInfo([TOKEN_A, 10_000n])
      expect(getAddress(receiver)).to.equal(getAddress(other.account.address))
      expect(amount).to.equal(500n)
    })

    it("refuses a zero royalty receiver at construction", async () => {
      await expect(
        hre.viem.deployContract("TeamFootyCards", [
          "https://example.test/{id}.json",
          "0x0000000000000000000000000000000000000000",
        ]),
      ).to.be.rejected
    })
  })

  describe("ownership handover", () => {
    it("cannot be renounced", async () => {
      // Pause + renounce, in either order, freezes every card ever
      // minted in its holder's wallet permanently — `unpause` is
      // owner-only and there would be no owner. Ownable2Step doesn't
      // cover this: it guards transfers because the recipient must
      // accept, and renouncing has no recipient.
      const { cards } = await loadFixture(deployFixture)
      await expect(cards.read.renounceOwnership()).to.be.rejectedWith("renounce disabled")
    })

    it("still registers players after a handover", async () => {
      // The reason renouncing matters: registration is how players
      // enter circulation all season, and it is owner-only.
      const { cards, other } = await loadFixture(deployFixture)
      await cards.write.transferOwnership([other.account.address])
      await cards.write.acceptOwnership({ account: other.account })
      await cards.write.registerPlayer([999n, 5n], { account: other.account })
      expect(await cards.read.maxSupply([999n])).to.equal(5n)
    })

    it("is two-step — a mistyped address cannot orphan the contract", async () => {
      const { cards, owner, other } = await loadFixture(deployFixture)
      await cards.write.transferOwnership([other.account.address])

      // Still the old owner until the new one accepts.
      expect(getAddress(await cards.read.owner())).to.equal(getAddress(owner.account.address))
      await cards.write.acceptOwnership({ account: other.account })
      expect(getAddress(await cards.read.owner())).to.equal(getAddress(other.account.address))
    })
  })
})
