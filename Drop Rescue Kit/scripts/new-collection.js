#!/usr/bin/env node
const fs = require("fs");
const path = require("path");

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      args[key] = "true";
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

function slugify(value) {
  const id = String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return id || "new-collection";
}

function isEvmAddress(value) {
  return /^0x[a-fA-F0-9]{40}$/.test(String(value || "").trim());
}

function parseIntOr(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed < 0) fail(`Invalid integer: ${value}`);
  return parsed;
}

function parseEthToWeiString(raw) {
  const value = String(raw || "").trim();
  if (!/^\d+(?:\.\d+)?$/.test(value)) fail(`Invalid ETH value: ${raw}`);
  const [wholePart, fractionPart = ""] = value.split(".");
  const padded = `${fractionPart}000000000000000000`.slice(0, 18);
  return (BigInt(wholePart) * 10n ** 18n + BigInt(padded || "0")).toString();
}

function toIpfsGatewayUrl(uri) {
  const value = String(uri || "").trim();
  if (!value) return "";
  return value.replace(/^ipfs:\/\//, "https://ipfs.io/ipfs/");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, payload) {
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

function upsertCollection(configPath, collection) {
  const payload = readJson(configPath);
  if (!Array.isArray(payload.collections)) payload.collections = [];
  const idx = payload.collections.findIndex((item) => String(item?.id || "").toLowerCase() === collection.id);

  if (idx === -1) {
    payload.collections.push(collection);
  } else {
    payload.collections[idx] = { ...payload.collections[idx], ...collection };
  }

  payload.updatedAt = new Date().toISOString();
  writeJson(configPath, payload);
  return idx === -1 ? "added" : "updated";
}

function main() {
  const args = parseArgs(process.argv);

  const name = String(args.name || "").trim();
  if (!name) fail("Missing --name");

  const contractAddress = String(args.contract || "").trim();
  if (!isEvmAddress(contractAddress)) fail("Missing or invalid --contract");

  const id = slugify(args.id || name);
  const chainId = parseIntOr(args["chain-id"], 1);
  const maxSupply = parseIntOr(args["max-supply"], 0);
  const routerSupplyCap = parseIntOr(args["router-cap"], maxSupply);
  const priceEth = String(args["price-eth"] || "0.05").trim();
  const mintPriceWei = parseEthToWeiString(priceEth);

  const artistWallet = String(args["artist-wallet"] || "REPLACE_WITH_ARTIST_WALLET").trim();
  if (artistWallet !== "REPLACE_WITH_ARTIST_WALLET" && !isEvmAddress(artistWallet)) {
    fail("Invalid --artist-wallet address");
  }

  const routerAddress = String(args.router || "REPLACE_WITH_ROUTER_ADDRESS").trim();
  if (routerAddress !== "REPLACE_WITH_ROUTER_ADDRESS" && !isEvmAddress(routerAddress)) {
    fail("Invalid --router address");
  }

  const metadataBase = String(args["metadata-base"] || "").trim();
  const tokenUriPattern = String(args["token-uri-pattern"] || (metadataBase ? `${metadataBase.replace(/\/?$/, "/")}<TOKEN_ID>.json` : "")).trim();
  const description = String(args.description || `Public rescue route for the original ${name} collection.`).trim();
  const statement = String(args.statement || `This rescue route points to the original ${name} collection contract.`).trim();

  const repoRoot = path.resolve(__dirname, "..");
  const configPath = path.join(repoRoot, "frontend", "src", "collections.json");
  const examplesDir = path.join(repoRoot, "examples");
  const exampleCollectionPath = path.join(examplesDir, `${id}.collection.json`);
  const exampleEnvPath = path.join(examplesDir, `${id}.env.example`);

  const collection = {
    id,
    name,
    chainId,
    description,
    officialRescueStatement: statement,
    collectionContractAddress: contractAddress,
    routerContractAddress: routerAddress,
    artistWallet,
    mintPriceWei,
    maxSupply,
    routerSupplyCap,
    metadataBaseUri: metadataBase,
    tokenUriPattern,
    externalLinks: [
      {
        label: "Collection Etherscan",
        url: `https://etherscan.io/address/${contractAddress}`
      },
      ...(metadataBase
        ? [
            {
              label: "Metadata Root",
              url: toIpfsGatewayUrl(metadataBase)
            }
          ]
        : [])
    ],
    receipt: {
      originalCollectionContract: contractAddress,
      rescueRouterContract: routerAddress,
      grantMinterTx: "REPLACE_WITH_TX_HASH",
      routerDeploymentTx: "REPLACE_WITH_TX_HASH",
      metadataLocation: metadataBase || "REPLACE_WITH_METADATA_LOCATION",
      notes: "Replace router, tx hashes, and artist wallet after deployment and grant."
    }
  };

  const result = upsertCollection(configPath, collection);
  writeJson(exampleCollectionPath, collection);

  const envText = [
    "# Copy this into .env and fill missing values",
    "DEPLOYER_PRIVATE_KEY=REPLACE_WITH_PRIVATE_KEY",
    "",
    "SEPOLIA_RPC_URL=REPLACE_WITH_SEPOLIA_RPC",
    "MAINNET_RPC_URL=REPLACE_WITH_MAINNET_RPC",
    "",
    `OWNER_ADDRESS=${artistWallet}`,
    `COLLECTION_ADDRESS=${contractAddress}`,
    `PAYOUT_ADDRESS=${artistWallet}`,
    `MINT_PRICE_WEI=${mintPriceWei}`,
    `MAX_MINTABLE_THROUGH_ROUTER=${routerSupplyCap}`,
    "MAX_PER_MINT=0",
    "MINT_STYLE=FOUNDATION_COUNT_TO",
    "MINT_SELECTOR=",
    ""
  ].join("\n");
  fs.writeFileSync(exampleEnvPath, envText, "utf8");

  console.log(`Collection ${result}: ${id}`);
  console.log("Updated: frontend/src/collections.json");
  console.log(`Wrote: examples/${id}.collection.json`);
  console.log(`Wrote: examples/${id}.env.example`);
}

main();
