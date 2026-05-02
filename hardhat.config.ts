import type { HardhatUserConfig } from "hardhat/config"

// We only use Hardhat for compilation (.sol → artifacts). The actual deploy
// and post-deploy registration run through viem in scripts/, which is the
// same stack the Next app uses on the server side — so behavior stays
// identical between deploy-time and runtime.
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
      // this repo, so re-verifying on Basescan post-flip is required
      // for already-deployed contracts (Cards, MockUSDC, etc.) if
      // you ever re-deploy them.
      viaIR: true,
    },
  },
  paths: {
    sources: "./contracts",
    artifacts: "./artifacts",
    cache: "./cache",
  },
}

export default config
