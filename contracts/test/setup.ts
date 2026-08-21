// Chai plugins for the contract suite.
//
// `expect(...).to.be.rejectedWith("...")` is how a revert is asserted
// here, and it needs chai-as-promised registered before any test file
// evaluates. Mocha loads this first via the `require` entry in
// .mocharc.json.
//
// Asserting on the revert STRING rather than just "it reverted" is
// deliberate. Every guard in TeamFootyMarket has its own message, and a
// test that only checks a call failed would pass if the transaction
// reverted for a completely different reason — an unfunded account, a
// missing approval, a typo'd listing id. The message is the difference
// between testing the guard and testing that something went wrong.

import chai from "chai"
import chaiAsPromised from "chai-as-promised"

chai.use(chaiAsPromised)
