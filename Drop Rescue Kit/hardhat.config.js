require("dotenv").config();
require("@nomicfoundation/hardhat-ethers");

const sepolia = process.env.SEPOLIA_RPC_URL || "";
const mainnet = process.env.MAINNET_RPC_URL || "";
const privateKey = process.env.DEPLOYER_PRIVATE_KEY || "";
const accounts = privateKey ? [privateKey] : [];

module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 }
    }
  },
  networks: {
    sepolia: { url: sepolia, accounts },
    mainnet: { url: mainnet, accounts }
  }
};
