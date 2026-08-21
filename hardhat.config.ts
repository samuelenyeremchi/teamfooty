import type { HardhatUserConfig } from "hardhat/config"
import "@nomicfoundation/hardhat-viem"
import "@nomicfoundation/hardhat-network-helpers"

// Hardhat compiles the contracts and runs their tests. Deploys go
// through viem in scripts/, the same stack the Next app uses
// server-side, so behaviour is identical at deploy time and runtime —
// and the tests use viem too, for the same reason.
const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      // viaIR is required by TeamFootyRewardsPool.settleCycle — the
      // function has more locals than the 16-slot legacy stack can
      // handle, and the Yul IR pipeline doesn't hit that ceiling.
      // Slightly slower compile, identical runtime semantics. Note:
      // toggling this changes bytecode output for ALL contracts in
      // this repo, so re-verifying on the explorer post-flip is
      // required for already-deployed contracts if you ever
      // re-deploy them.
      viaIR: true,
    },
  },
  paths: {
    sources: "./contracts",
    artifacts: "./artifacts",
    cache: "./cache",
    tests: "./contracts/test",
  },
}

export default config
