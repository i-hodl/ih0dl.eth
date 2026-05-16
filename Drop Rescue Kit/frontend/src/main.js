import { ethers } from "https://cdn.jsdelivr.net/npm/ethers@6.13.2/+esm";

const ROUTER_ABI = [
  "function mint(uint256 quantity) external payable",
  "function mintPriceWei() view returns (uint256)",
  "function mintedThroughRouter() view returns (uint256)",
  "function maxMintableThroughRouter() view returns (uint256)",
  "function maxPerMint() view returns (uint256)",
  "function paused() view returns (bool)"
];

function isAddress(value) {
  try {
    return Boolean(ethers.getAddress(value));
  } catch {
    return false;
  }
}

function normalizeAddress(value) {
  if (!value || typeof value !== "string") return "";
  return value.trim();
}

function explorerAddress(chainId, address) {
  if (!isAddress(address)) return "";
  if (Number(chainId) === 1) return `https://etherscan.io/address/${address}`;
  if (Number(chainId) === 11155111) return `https://sepolia.etherscan.io/address/${address}`;
  return "";
}

function explorerTx(chainId, txHash) {
  const clean = String(txHash || "").trim();
  if (!/^0x[a-fA-F0-9]{64}$/.test(clean)) return "";
  if (Number(chainId) === 1) return `https://etherscan.io/tx/${clean}`;
  if (Number(chainId) === 11155111) return `https://sepolia.etherscan.io/tx/${clean}`;
  return "";
}

function formatWeiToEth(weiString) {
  try {
    return `${ethers.formatEther(BigInt(weiString))} ETH`;
  } catch {
    return "-";
  }
}

function makeLink(label, href, className = "drk-btn") {
  const a = document.createElement("a");
  a.className = className;
  a.textContent = label;
  a.href = href;
  a.target = "_blank";
  a.rel = "noreferrer";
  return a;
}

function setStatus(node, message, tone = "") {
  node.textContent = message;
  node.classList.remove("ok", "error");
  if (tone === "ok") node.classList.add("ok");
  if (tone === "error") node.classList.add("error");
}

function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function getCollectionIdFromQuery() {
  const params = new URLSearchParams(window.location.search);
  return String(params.get("id") || "").trim().toLowerCase();
}

function getDefaultConfigUrl() {
  return new URL("./collections.json", import.meta.url).toString();
}

function createLayout(root, mode = "standalone") {
  root.innerHTML = `
    <div class="drk-shell ${mode === "embed" ? "drk-embed" : ""}">
      <header class="drk-header">
        <h1>Drop Rescue Kit</h1>
        <p>Transparent rescue routes for surviving NFT drops.</p>
      </header>
      <section class="drk-grid">
        <article class="drk-card drk-card--intro">
          <h2 id="drk-name">Loading collection...</h2>
          <p id="drk-description">Loading collection config and chain data.</p>
          <p id="drk-statement" class="drk-footnote"></p>
        </article>

        <article class="drk-card drk-card--verify">
          <h3>Verification</h3>
          <div class="drk-kv"><span>Collection</span><code id="drk-collection-address">-</code></div>
          <div class="drk-kv"><span>Router</span><code id="drk-router-address">-</code></div>
          <div class="drk-kv"><span>Artist Wallet</span><code id="drk-artist-wallet">-</code></div>
          <div class="drk-kv"><span>Network</span><code id="drk-network">-</code></div>
          <div id="drk-verify-links" class="drk-links"></div>
        </article>

        <article class="drk-card drk-card--mint">
          <h3>Rescue Mint</h3>
          <p>Price: <strong id="drk-price">-</strong></p>
          <p>Router minted: <strong id="drk-minted">-</strong></p>
          <p>Router remaining: <strong id="drk-remaining">-</strong></p>
          <div class="drk-row">
            <button id="drk-connect" class="drk-btn" type="button">Connect Wallet</button>
            <input id="drk-qty" class="drk-input" type="number" min="1" step="1" value="1" />
            <button id="drk-mint" class="drk-btn drk-btn--hot" type="button">Mint</button>
          </div>
          <p id="drk-wallet-status" class="drk-status">Wallet not connected.</p>
          <p id="drk-tx-status" class="drk-status">Awaiting action.</p>
        </article>

        <article class="drk-card">
          <h3>Links</h3>
          <div id="drk-links" class="drk-links"></div>
        </article>

        <article class="drk-card">
          <h3>Receipt Trail</h3>
          <ul id="drk-receipt" class="drk-receipt"></ul>
        </article>
      </section>
      <p class="drk-footnote">Rescue route: verify every address and tx before minting.</p>
    </div>
  `;

  return {
    name: root.querySelector("#drk-name"),
    description: root.querySelector("#drk-description"),
    statement: root.querySelector("#drk-statement"),
    collectionAddress: root.querySelector("#drk-collection-address"),
    routerAddress: root.querySelector("#drk-router-address"),
    artistWallet: root.querySelector("#drk-artist-wallet"),
    network: root.querySelector("#drk-network"),
    verifyLinks: root.querySelector("#drk-verify-links"),
    price: root.querySelector("#drk-price"),
    minted: root.querySelector("#drk-minted"),
    remaining: root.querySelector("#drk-remaining"),
    connect: root.querySelector("#drk-connect"),
    qty: root.querySelector("#drk-qty"),
    mint: root.querySelector("#drk-mint"),
    walletStatus: root.querySelector("#drk-wallet-status"),
    txStatus: root.querySelector("#drk-tx-status"),
    links: root.querySelector("#drk-links"),
    receipt: root.querySelector("#drk-receipt")
  };
}

async function loadConfig(configUrl) {
  const response = await fetch(configUrl, { cache: "no-cache" });
  if (!response.ok) throw new Error(`Unable to load config (${response.status})`);
  return response.json();
}

function findCollection(payload, explicitId) {
  const collections = Array.isArray(payload?.collections) ? payload.collections : [];
  if (!collections.length) throw new Error("No collections found in config.");

  const id = String(explicitId || "").trim().toLowerCase();
  if (!id) return collections[0];

  const match = collections.find((item) => String(item?.id || "").toLowerCase() === id);
  if (!match) throw new Error(`Collection not found for id: ${id}`);
  return match;
}

function renderCollectionBasics(dom, collection) {
  dom.name.textContent = collection.name || "Unnamed collection";
  dom.description.textContent = collection.description || "No description provided.";
  dom.statement.textContent = collection.officialRescueStatement || "";

  const collectionAddress = normalizeAddress(collection.collectionContractAddress);
  const routerAddress = normalizeAddress(collection.routerContractAddress);
  const artistWallet = normalizeAddress(collection.artistWallet);

  dom.collectionAddress.textContent = collectionAddress || "-";
  dom.routerAddress.textContent = routerAddress || "-";
  dom.artistWallet.textContent = artistWallet || "-";
  dom.network.textContent = `${collection.chainId || "?"} (${Number(collection.chainId) === 1 ? "Ethereum Mainnet" : "Custom"})`;
  dom.price.textContent = formatWeiToEth(collection.mintPriceWei);

  clearNode(dom.verifyLinks);
  const cLink = explorerAddress(collection.chainId, collectionAddress);
  if (cLink) dom.verifyLinks.appendChild(makeLink("Collection Etherscan", cLink));

  const rLink = explorerAddress(collection.chainId, routerAddress);
  if (rLink) dom.verifyLinks.appendChild(makeLink("Router Etherscan", rLink));
}

function renderLinks(dom, collection) {
  clearNode(dom.links);
  const links = Array.isArray(collection.externalLinks) ? collection.externalLinks : [];
  for (const link of links) {
    if (!link?.label || !link?.url) continue;
    dom.links.appendChild(makeLink(link.label, link.url));
  }
}

function renderReceipt(dom, collection) {
  clearNode(dom.receipt);
  const receipt = collection.receipt || {};
  const rows = [
    {
      label: "Original collection contract",
      value: receipt.originalCollectionContract || collection.collectionContractAddress,
      href: explorerAddress(collection.chainId, receipt.originalCollectionContract || collection.collectionContractAddress)
    },
    {
      label: "Rescue router contract",
      value: receipt.rescueRouterContract || collection.routerContractAddress,
      href: explorerAddress(collection.chainId, receipt.rescueRouterContract || collection.routerContractAddress)
    },
    {
      label: "Grant minter tx",
      value: receipt.grantMinterTx || "Not provided",
      href: explorerTx(collection.chainId, receipt.grantMinterTx || "")
    },
    {
      label: "Router deployment tx",
      value: receipt.routerDeploymentTx || "Not provided",
      href: explorerTx(collection.chainId, receipt.routerDeploymentTx || "")
    },
    {
      label: "Metadata location",
      value: receipt.metadataLocation || collection.metadataBaseUri || "Not provided",
      href: String(receipt.metadataLocation || collection.metadataBaseUri || "").replace(/^ipfs:\/\//, "https://ipfs.io/ipfs/")
    },
    {
      label: "Notes",
      value: receipt.notes || "No notes provided"
    }
  ];

  for (const row of rows) {
    const li = document.createElement("li");
    const strong = document.createElement("strong");
    strong.textContent = `${row.label}: `;
    li.appendChild(strong);
    if (row.href) {
      li.appendChild(makeLink(row.value, row.href, ""));
    } else {
      li.appendChild(document.createTextNode(row.value));
    }
    dom.receipt.appendChild(li);
  }
}

async function refreshRouterStats(dom, collection, readProvider) {
  if (!isAddress(collection.routerContractAddress)) {
    dom.minted.textContent = "Not configured";
    dom.remaining.textContent = "Not configured";
    dom.mint.disabled = true;
    setStatus(dom.txStatus, "Router not configured for this collection.", "error");
    return;
  }

  try {
    const contract = new ethers.Contract(collection.routerContractAddress, ROUTER_ABI, readProvider);
    const [minted, cap, paused, maxPerMint] = await Promise.all([
      contract.mintedThroughRouter(),
      contract.maxMintableThroughRouter(),
      contract.paused(),
      contract.maxPerMint()
    ]);

    dom.minted.textContent = minted.toString();

    const mintedValue = BigInt(minted.toString());
    const capValue = BigInt(cap.toString());
    if (capValue === 0n) {
      dom.remaining.textContent = "Uncapped";
    } else {
      dom.remaining.textContent = (capValue > mintedValue ? capValue - mintedValue : 0n).toString();
    }

    if (BigInt(maxPerMint.toString()) > 0n) {
      dom.qty.max = maxPerMint.toString();
    } else {
      dom.qty.removeAttribute("max");
    }

    dom.mint.disabled = Boolean(paused);
    setStatus(dom.txStatus, paused ? "Router is paused." : "Router is active.", paused ? "error" : "ok");
  } catch (error) {
    dom.minted.textContent = "Unavailable";
    dom.remaining.textContent = "Unavailable";
    setStatus(dom.txStatus, `Could not read router stats: ${error.message}`, "error");
  }
}

export async function mountDropRescueApp(options = {}) {
  const root = options.root || document.getElementById("drk-app");
  if (!root) throw new Error("Drop Rescue Kit root element not found.");

  const mode = options.mode === "embed" ? "embed" : "standalone";
  const dom = createLayout(root, mode);

  const configUrl = options.configUrl || getDefaultConfigUrl();
  const payload = await loadConfig(configUrl);
  const queryId = getCollectionIdFromQuery();
  const collection = findCollection(payload, options.collectionId || queryId);
  renderCollectionBasics(dom, collection);
  renderLinks(dom, collection);
  renderReceipt(dom, collection);

  const readProvider = new ethers.JsonRpcProvider(options.rpcUrl || "https://ethereum-rpc.publicnode.com");
  await refreshRouterStats(dom, collection, readProvider);

  const state = {
    signer: null,
    account: "",
    chainId: 0
  };

  dom.connect.addEventListener("click", async () => {
    if (!window.ethereum) {
      setStatus(dom.walletStatus, "No injected wallet found. Install MetaMask.", "error");
      return;
    }

    try {
      const provider = new ethers.BrowserProvider(window.ethereum);
      await provider.send("eth_requestAccounts", []);
      const signer = await provider.getSigner();
      const account = await signer.getAddress();
      const network = await provider.getNetwork();

      state.signer = signer;
      state.account = account;
      state.chainId = Number(network.chainId);
      setStatus(dom.walletStatus, `Connected: ${account}`, "ok");

      if (Number(collection.chainId) && Number(collection.chainId) !== state.chainId) {
        setStatus(dom.walletStatus, `Connected to chain ${state.chainId}, expected ${collection.chainId}.`, "error");
      }
    } catch (error) {
      setStatus(dom.walletStatus, `Wallet connection failed: ${error.message}`, "error");
    }
  });

  dom.mint.addEventListener("click", async () => {
    if (!isAddress(collection.routerContractAddress)) {
      setStatus(dom.txStatus, "Router is not configured.", "error");
      return;
    }
    if (!state.signer) {
      setStatus(dom.txStatus, "Connect wallet before minting.", "error");
      return;
    }
    if (Number(collection.chainId) && Number(collection.chainId) !== state.chainId) {
      setStatus(dom.txStatus, `Wrong network. Expected chain ${collection.chainId}.`, "error");
      return;
    }

    const qty = Number.parseInt(dom.qty.value || "", 10);
    if (!Number.isInteger(qty) || qty <= 0) {
      setStatus(dom.txStatus, "Quantity must be a positive integer.", "error");
      return;
    }

    try {
      const priceWei = BigInt(collection.mintPriceWei || "0");
      const value = priceWei * BigInt(qty);
      const contract = new ethers.Contract(collection.routerContractAddress, ROUTER_ABI, state.signer);

      dom.mint.disabled = true;
      setStatus(dom.txStatus, "Sending mint transaction...", "");

      const tx = await contract.mint(BigInt(qty), { value });
      const txUrl = explorerTx(collection.chainId, tx.hash);
      setStatus(dom.txStatus, txUrl ? `Tx submitted: ${txUrl}` : `Tx submitted: ${tx.hash}`, "ok");

      const receipt = await tx.wait();
      if (receipt?.status === 1n || receipt?.status === 1) {
        setStatus(dom.txStatus, "Mint confirmed on-chain.", "ok");
      } else {
        setStatus(dom.txStatus, "Mint reverted.", "error");
      }

      await refreshRouterStats(dom, collection, readProvider);
    } catch (error) {
      setStatus(dom.txStatus, `Mint failed: ${error.message}`, "error");
    } finally {
      dom.mint.disabled = false;
    }
  });

  return {
    collection,
    refresh: () => refreshRouterStats(dom, collection, readProvider)
  };
}

if (typeof window !== "undefined" && document.getElementById("drk-app")) {
  mountDropRescueApp().catch((error) => {
    const root = document.getElementById("drk-app");
    if (root) root.textContent = `Drop Rescue Kit failed to load: ${error.message}`;
  });
}
