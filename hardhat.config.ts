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
    },
  },
  paths: {
    sources: "./contracts",
    artifacts: "./artifacts",
    cache: "./cache",
  },
}

export default config
