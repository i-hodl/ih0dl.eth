require("dotenv").config();
const hre = require("hardhat");

const DEFAULT_SELECTORS = {
  FOUNDATION_COUNT_TO: "mintCountTo(uint16,address)",
  ADDRESS_ONLY: "mintTo(address)",
  ADDRESS_QUANTITY: "mintTo(address,uint256)",
  QUANTITY_ADDRESS: "mintTo(uint256,address)"
};

const MINT_STYLE_INDEX = {
  FOUNDATION_COUNT_TO: 0,
  ADDRESS_ONLY: 1,
  ADDRESS_QUANTITY: 2,
  QUANTITY_ADDRESS: 3
};

function requiredEnv(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value.trim();
}

function parseUintEnv(name, fallback = "0") {
  const raw = (process.env[name] || fallback).trim();
  if (!/^\d+$/.test(raw)) {
    throw new Error(`Env var ${name} must be an unsigned integer string`);
  }
  return BigInt(raw);
}

async function main() {
  const [deployer] = await hre.ethers.getSigners();

  const ownerAddress = requiredEnv("OWNER_ADDRESS");
  const collectionAddress = requiredEnv("COLLECTION_ADDRESS");
  const payoutAddress = requiredEnv("PAYOUT_ADDRESS");
  const mintPriceWei = parseUintEnv("MINT_PRICE_WEI");
  const maxMintableThroughRouter = parseUintEnv("MAX_MINTABLE_THROUGH_ROUTER", "0");
  const maxPerMint = parseUintEnv("MAX_PER_MINT", "0");

  const styleName = (process.env.MINT_STYLE || "FOUNDATION_COUNT_TO").trim().toUpperCase();
  if (!(styleName in MINT_STYLE_INDEX)) {
    throw new Error(`Invalid MINT_STYLE. Received: ${styleName}`);
  }

  const styleIndex = MINT_STYLE_INDEX[styleName];
  const selectorOverride = (process.env.MINT_SELECTOR || "").trim();
  const selector = selectorOverride || hre.ethers.id(DEFAULT_SELECTORS[styleName]).slice(0, 10);

  console.log("Drop Rescue Router deployment");
  console.log("Deployer:", deployer.address);
  console.log("Owner:", ownerAddress);
  console.log("Collection:", collectionAddress);
  console.log("Payout:", payoutAddress);
  console.log("Mint price (wei):", mintPriceWei.toString());
  console.log("Max router mintable:", maxMintableThroughRouter.toString());
  console.log("Max per mint:", maxPerMint.toString());
  console.log("Mint style:", styleName, `(${styleIndex})`);
  console.log("Mint selector:", selector);

  const Factory = await hre.ethers.getContractFactory("DropRescueMintRouter");
  const contract = await Factory.deploy(
    ownerAddress,
    collectionAddress,
    payoutAddress,
    mintPriceWei,
    maxMintableThroughRouter,
    maxPerMint,
    styleIndex,
    selector
  );

  await contract.waitForDeployment();
  const deployedAddress = await contract.getAddress();

  console.log("Router deployed at:", deployedAddress);

  const tx = contract.deploymentTransaction();
  if (tx) {
    console.log("Deployment tx hash:", tx.hash);
  }

  console.log("\nNext:");
  console.log("1) Verify source on Etherscan");
  console.log("2) Grant minter permission to this router on the collection contract");
  console.log("3) Add router + proof links to frontend/src/collections.json");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
