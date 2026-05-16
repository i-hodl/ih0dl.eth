(() => {
  const ETH_MAINNET_CHAIN_ID = "0x1";
  const ETHERS_CDN = "https://cdn.jsdelivr.net/npm/ethers@6.13.5/dist/ethers.umd.min.js";
  const DEFAULT_COLLECTION_ADDRESS = "0x2867856D82CFA066707d09990F7ea230Ffb5C10D";

  const GRANT_MINTER_ABI = [
    {
      inputs: [{ internalType: "address", name: "account", type: "address" }],
      name: "grantMinter",
      outputs: [],
      stateMutability: "nonpayable",
      type: "function"
    }
  ];

  const SET_COLLECTION_CONFIG_ABI = [
    {
      inputs: [
        { internalType: "address", name: "collectionAddress", type: "address" },
        { internalType: "uint256", name: "mintPriceWei", type: "uint256" },
        { internalType: "uint256", name: "maxPerWallet", type: "uint256" },
        { internalType: "bool", name: "enabled", type: "bool" }
      ],
      name: "setCollectionConfig",
      outputs: [],
      stateMutability: "nonpayable",
      type: "function"
    }
  ];

  const dom = {
    connectWallet: document.getElementById("connect-wallet"),
    switchMainnet: document.getElementById("switch-mainnet"),
    walletLine: document.getElementById("wallet-line"),
    statusLine: document.getElementById("status-line"),

    routerBytecode: document.getElementById("router-bytecode"),
    routerOwner: document.getElementById("router-owner"),
    payoutAddress: document.getElementById("payout-address"),
    deployedRouterAddress: document.getElementById("deployed-router-address"),
    deployRouter: document.getElementById("deploy-router"),
    deployTxLine: document.getElementById("deploy-tx-line"),

    configRouterAddress: document.getElementById("config-router-address"),
    configCollectionAddress: document.getElementById("config-collection-address"),
    configMintPriceEth: document.getElementById("config-mint-price-eth"),
    configMaxPerWallet: document.getElementById("config-max-per-wallet"),
    configEnabled: document.getElementById("config-enabled"),
    configureCollection: document.getElementById("configure-collection"),
    configTxLine: document.getElementById("config-tx-line"),

    grantCollectionAddress: document.getElementById("grant-collection-address"),
    grantRouterAddress: document.getElementById("grant-router-address"),
    grantMinter: document.getElementById("grant-minter"),
    grantTxLine: document.getElementById("grant-tx-line"),

    manifestSnippet: document.getElementById("manifest-snippet")
  };

  const state = {
    account: "",
    chainId: "",
    ethersReady: false,
    ethersLoadPromise: null
  };

  function hasWallet() {
    return Boolean(window.ethereum && typeof window.ethereum.request === "function");
  }

  function normalizeAddress(value) {
    if (!value || typeof value !== "string") return "";
    return value.trim();
  }

  function isAddress(value) {
    const candidate = normalizeAddress(value);
    return /^0x[a-fA-F0-9]{40}$/.test(candidate);
  }

  function shortenAddress(value) {
    const candidate = normalizeAddress(value);
    if (!isAddress(candidate)) return "";
    return `${candidate.slice(0, 6)}...${candidate.slice(-4)}`;
  }

  function setTone(node, tone) {
    if (!node) return;
    node.classList.remove("is-ready", "is-error");
    if (tone === "ready") node.classList.add("is-ready");
    if (tone === "error") node.classList.add("is-error");
  }

  function setStatus(message, tone = "") {
    if (!dom.statusLine) return;
    dom.statusLine.textContent = message;
    setTone(dom.statusLine, tone);
  }

  function setDeployLine(message, tone = "") {
    if (!dom.deployTxLine) return;
    dom.deployTxLine.textContent = message;
    setTone(dom.deployTxLine, tone);
  }

  function setConfigLine(message, tone = "") {
    if (!dom.configTxLine) return;
    dom.configTxLine.textContent = message;
    setTone(dom.configTxLine, tone);
  }

  function setGrantLine(message, tone = "") {
    if (!dom.grantTxLine) return;
    dom.grantTxLine.textContent = message;
    setTone(dom.grantTxLine, tone);
  }

  function refreshWalletLine() {
    if (!dom.walletLine) return;
    if (!state.account) {
      dom.walletLine.textContent = "Wallet: Not connected";
      setTone(dom.walletLine, "");
      return;
    }
    const networkLabel = state.chainId === ETH_MAINNET_CHAIN_ID ? "Mainnet" : state.chainId || "Unknown";
    dom.walletLine.textContent = `Wallet: ${shortenAddress(state.account)} | Chain: ${networkLabel}`;
    setTone(dom.walletLine, state.chainId === ETH_MAINNET_CHAIN_ID ? "ready" : "");
  }

  function updateManifestSnippet(routerAddress = "", collectionAddress = "") {
    if (!dom.manifestSnippet) return;

    const safeRouter = isAddress(routerAddress) ? routerAddress : "";
    const safeCollection = isAddress(collectionAddress) ? collectionAddress : "";

    dom.manifestSnippet.textContent = [
      `"mintRouterAddress": "${safeRouter}"`,
      '"mintRouterMode": "v2"',
      `"mintRouterCollectionAddress": "${safeCollection}"`
    ].join(",\n");
  }

  function syncRouterAddress(value) {
    const next = normalizeAddress(value);
    if (dom.configRouterAddress) dom.configRouterAddress.value = next;
    if (dom.grantRouterAddress) dom.grantRouterAddress.value = next;
  }

  function syncCollectionAddress(value) {
    const next = normalizeAddress(value);
    if (dom.configCollectionAddress) dom.configCollectionAddress.value = next;
    if (dom.grantCollectionAddress) dom.grantCollectionAddress.value = next;
  }

  async function ensureEthersLoaded() {
    if (window.ethers && window.ethers.AbiCoder) {
      state.ethersReady = true;
      return window.ethers;
    }
    if (state.ethersLoadPromise) {
      await state.ethersLoadPromise;
      return window.ethers;
    }

    state.ethersLoadPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector("script[data-router-ethers='1']");
      if (existing) {
        existing.addEventListener("load", () => resolve(window.ethers), { once: true });
        existing.addEventListener("error", () => reject(new Error("Failed to load ethers")), { once: true });
        return;
      }

      const script = document.createElement("script");
      script.src = ETHERS_CDN;
      script.async = true;
      script.dataset.routerEthers = "1";
      script.onload = () => resolve(window.ethers);
      script.onerror = () => reject(new Error("Failed to load ethers"));
      document.head.appendChild(script);
    });

    const ethersValue = await state.ethersLoadPromise;
    if (!ethersValue || !ethersValue.AbiCoder) {
      throw new Error("ethers library unavailable");
    }
    state.ethersReady = true;
    return ethersValue;
  }

  async function refreshWalletState() {
    if (!hasWallet()) {
      state.account = "";
      state.chainId = "";
      refreshWalletLine();
      return;
    }

    try {
      const accounts = await window.ethereum.request({ method: "eth_accounts" });
      state.account = Array.isArray(accounts) && isAddress(accounts[0] || "") ? accounts[0] : "";
    } catch {
      state.account = "";
    }

    try {
      state.chainId = await window.ethereum.request({ method: "eth_chainId" });
    } catch {
      state.chainId = "";
    }

    refreshWalletLine();
    if (state.account) {
      if (!dom.routerOwner.value) dom.routerOwner.value = state.account;
      if (!dom.payoutAddress.value) dom.payoutAddress.value = state.account;
    }
  }

  async function connectWallet() {
    if (!hasWallet()) {
      setStatus("MetaMask not found in this browser.", "error");
      return;
    }

    try {
      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      state.account = Array.isArray(accounts) && isAddress(accounts[0] || "") ? accounts[0] : "";
      state.chainId = await window.ethereum.request({ method: "eth_chainId" });
      refreshWalletLine();

      if (state.account && !dom.routerOwner.value) dom.routerOwner.value = state.account;
      if (state.account && !dom.payoutAddress.value) dom.payoutAddress.value = state.account;

      setStatus("Wallet connected.", "ready");
    } catch (error) {
      console.warn("Wallet connection rejected:", error);
      setStatus("Wallet connection was rejected.", "error");
    }
  }

  async function switchToMainnet() {
    if (!hasWallet()) {
      setStatus("MetaMask not found in this browser.", "error");
      return false;
    }

    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: ETH_MAINNET_CHAIN_ID }]
      });
      state.chainId = ETH_MAINNET_CHAIN_ID;
      refreshWalletLine();
      setStatus("Switched to Ethereum mainnet.", "ready");
      return true;
    } catch (error) {
      console.warn("Mainnet switch failed:", error);
      setStatus("Could not switch to Ethereum mainnet.", "error");
      return false;
    }
  }

  function sanitizeBytecode(raw) {
    const source = String(raw || "").trim();
    if (!source) return "";
    const prefixed = source.startsWith("0x") ? source : `0x${source}`;
    if (!/^0x[0-9a-fA-F]+$/.test(prefixed)) return "";
    if ((prefixed.length - 2) % 2 !== 0) return "";
    return prefixed;
  }

  async function waitForReceipt(txHash, attempts = 40, delayMs = 2500) {
    if (!hasWallet()) return null;
    for (let i = 0; i < attempts; i += 1) {
      try {
        const receipt = await window.ethereum.request({
          method: "eth_getTransactionReceipt",
          params: [txHash]
        });
        if (receipt) return receipt;
      } catch {
        // Continue polling.
      }
      await new Promise((resolve) => window.setTimeout(resolve, delayMs));
    }
    return null;
  }

  async function ensureWalletAndMainnet() {
    if (!hasWallet()) {
      setStatus("MetaMask not found in this browser.", "error");
      return false;
    }

    if (!state.account) {
      await connectWallet();
    }
    if (!state.account) {
      setStatus("Connect wallet first.", "error");
      return false;
    }

    if (state.chainId !== ETH_MAINNET_CHAIN_ID) {
      const switched = await switchToMainnet();
      if (!switched) return false;
    }

    return true;
  }

  async function deployRouter() {
    setDeployLine("");
    if (!(await ensureWalletAndMainnet())) return;

    let ethersValue;
    try {
      ethersValue = await ensureEthersLoaded();
    } catch {
      setStatus("Could not load ethers helper library.", "error");
      return;
    }

    const bytecode = sanitizeBytecode(dom.routerBytecode.value);
    const ownerAddress = normalizeAddress(dom.routerOwner.value || state.account);
    const payoutAddress = normalizeAddress(dom.payoutAddress.value || state.account);

    if (!bytecode) {
      setStatus("Invalid router bytecode.", "error");
      return;
    }
    if (!isAddress(ownerAddress) || !isAddress(payoutAddress)) {
      setStatus("Owner or payout address is invalid.", "error");
      return;
    }

    const abiCoder = ethersValue.AbiCoder.defaultAbiCoder();
    const encodedArgs = abiCoder.encode(["address", "address"], [ownerAddress, payoutAddress]);
    const deployData = `${bytecode}${encodedArgs.slice(2)}`;

    setStatus("Confirm router deployment in MetaMask...", "");

    try {
      const txHash = await window.ethereum.request({
        method: "eth_sendTransaction",
        params: [{ from: state.account, data: deployData }]
      });

      setDeployLine(`Deploy tx: https://etherscan.io/tx/${txHash}`, "ready");
      setStatus("Deployment submitted. Waiting for confirmation...", "");

      const receipt = await waitForReceipt(txHash);
      const deployedAddress = normalizeAddress(receipt?.contractAddress || "");
      if (isAddress(deployedAddress)) {
        dom.deployedRouterAddress.value = deployedAddress;
        syncRouterAddress(deployedAddress);
        updateManifestSnippet(deployedAddress, dom.configCollectionAddress.value);
        setStatus(`Router deployed at ${deployedAddress}`, "ready");
      } else {
        setStatus("Deploy tx submitted. Check Etherscan for deployed address.", "ready");
      }
    } catch (error) {
      console.warn("Router deployment failed:", error);
      setStatus("Router deploy was rejected or failed.", "error");
    }
  }

  async function configureCollection() {
    setConfigLine("");
    if (!(await ensureWalletAndMainnet())) return;

    let ethersValue;
    try {
      ethersValue = await ensureEthersLoaded();
    } catch {
      setStatus("Could not load ethers helper library.", "error");
      return;
    }

    const routerAddress = normalizeAddress(dom.configRouterAddress.value || dom.deployedRouterAddress.value);
    const collectionAddress = normalizeAddress(dom.configCollectionAddress.value || DEFAULT_COLLECTION_ADDRESS);
    const mintPrice = String(dom.configMintPriceEth.value || "").trim();
    const maxPerWalletRaw = String(dom.configMaxPerWallet.value || "0").trim();
    const enabled = Boolean(dom.configEnabled.checked);

    if (!isAddress(routerAddress) || !isAddress(collectionAddress)) {
      setStatus("Router or collection address is invalid.", "error");
      return;
    }
    if (!/^\d+(?:\.\d+)?$/.test(mintPrice) || Number.parseFloat(mintPrice) <= 0) {
      setStatus("Mint price must be a positive ETH value.", "error");
      return;
    }
    if (!/^\d+$/.test(maxPerWalletRaw)) {
      setStatus("Max per wallet must be an integer.", "error");
      return;
    }

    let mintPriceWei;
    let maxPerWallet;
    try {
      mintPriceWei = ethersValue.parseEther(mintPrice);
      maxPerWallet = BigInt(maxPerWalletRaw);
    } catch {
      setStatus("Could not parse config values.", "error");
      return;
    }

    let calldata = "";
    try {
      const iface = new ethersValue.Interface(SET_COLLECTION_CONFIG_ABI);
      calldata = iface.encodeFunctionData("setCollectionConfig", [
        collectionAddress,
        mintPriceWei,
        maxPerWallet,
        enabled
      ]);
    } catch {
      setStatus("Could not encode setCollectionConfig calldata.", "error");
      return;
    }

    setStatus("Confirm router config transaction in MetaMask...", "");

    try {
      const txHash = await window.ethereum.request({
        method: "eth_sendTransaction",
        params: [{
          from: state.account,
          to: routerAddress,
          data: calldata
        }]
      });

      setConfigLine(`Config tx: https://etherscan.io/tx/${txHash}`, "ready");
      setStatus("Collection config submitted.", "ready");

      syncCollectionAddress(collectionAddress);
      syncRouterAddress(routerAddress);
      updateManifestSnippet(routerAddress, collectionAddress);
    } catch (error) {
      console.warn("setCollectionConfig failed:", error);
      setStatus("Collection config was rejected or failed.", "error");
    }
  }

  async function grantMinter() {
    setGrantLine("");
    if (!(await ensureWalletAndMainnet())) return;

    let ethersValue;
    try {
      ethersValue = await ensureEthersLoaded();
    } catch {
      setStatus("Could not load ethers helper library.", "error");
      return;
    }

    const collectionAddress = normalizeAddress(dom.grantCollectionAddress.value || DEFAULT_COLLECTION_ADDRESS);
    const routerAddress = normalizeAddress(dom.grantRouterAddress.value || dom.deployedRouterAddress.value || "");

    if (!isAddress(collectionAddress) || !isAddress(routerAddress)) {
      setStatus("Collection or router address is invalid.", "error");
      return;
    }

    let calldata = "";
    try {
      const iface = new ethersValue.Interface(GRANT_MINTER_ABI);
      calldata = iface.encodeFunctionData("grantMinter", [routerAddress]);
    } catch {
      setStatus("Could not encode grantMinter calldata.", "error");
      return;
    }

    setStatus("Confirm grantMinter transaction in MetaMask...", "");

    try {
      const txHash = await window.ethereum.request({
        method: "eth_sendTransaction",
        params: [{
          from: state.account,
          to: collectionAddress,
          data: calldata
        }]
      });

      setGrantLine(`Grant tx: https://etherscan.io/tx/${txHash}`, "ready");
      setStatus("grantMinter submitted. Public mint should be live after confirmation.", "ready");

      syncCollectionAddress(collectionAddress);
      syncRouterAddress(routerAddress);
      updateManifestSnippet(routerAddress, collectionAddress);
    } catch (error) {
      console.warn("grantMinter failed:", error);
      setStatus("grantMinter was rejected or failed.", "error");
    }
  }

  function bindWalletEvents() {
    if (!hasWallet() || typeof window.ethereum.on !== "function") return;
    window.ethereum.on("accountsChanged", async (accounts) => {
      state.account = Array.isArray(accounts) && isAddress(accounts[0] || "") ? accounts[0] : "";
      await refreshWalletState();
    });
    window.ethereum.on("chainChanged", async (chainId) => {
      state.chainId = String(chainId || "");
      await refreshWalletState();
    });
  }

  function init() {
    updateManifestSnippet("", DEFAULT_COLLECTION_ADDRESS);

    if (!dom.configCollectionAddress.value) dom.configCollectionAddress.value = DEFAULT_COLLECTION_ADDRESS;
    if (!dom.grantCollectionAddress.value) dom.grantCollectionAddress.value = DEFAULT_COLLECTION_ADDRESS;

    dom.connectWallet?.addEventListener("click", () => {
      connectWallet().catch(() => {
        setStatus("Wallet connection failed.", "error");
      });
    });

    dom.switchMainnet?.addEventListener("click", () => {
      switchToMainnet().catch(() => {
        setStatus("Mainnet switch failed.", "error");
      });
    });

    dom.deployRouter?.addEventListener("click", () => {
      deployRouter().catch(() => {
        setStatus("Router deploy failed.", "error");
      });
    });

    dom.configureCollection?.addEventListener("click", () => {
      configureCollection().catch(() => {
        setStatus("Collection config failed.", "error");
      });
    });

    dom.grantMinter?.addEventListener("click", () => {
      grantMinter().catch(() => {
        setStatus("grantMinter failed.", "error");
      });
    });

    dom.deployedRouterAddress?.addEventListener("input", () => {
      syncRouterAddress(dom.deployedRouterAddress.value);
      updateManifestSnippet(dom.deployedRouterAddress.value, dom.configCollectionAddress.value);
    });

    dom.configRouterAddress?.addEventListener("input", () => {
      if (dom.grantRouterAddress) dom.grantRouterAddress.value = dom.configRouterAddress.value;
      updateManifestSnippet(dom.configRouterAddress.value, dom.configCollectionAddress.value);
    });

    dom.configCollectionAddress?.addEventListener("input", () => {
      if (dom.grantCollectionAddress) dom.grantCollectionAddress.value = dom.configCollectionAddress.value;
      updateManifestSnippet(dom.configRouterAddress.value || dom.deployedRouterAddress.value, dom.configCollectionAddress.value);
    });

    dom.grantCollectionAddress?.addEventListener("input", () => {
      if (dom.configCollectionAddress) dom.configCollectionAddress.value = dom.grantCollectionAddress.value;
      updateManifestSnippet(dom.configRouterAddress.value || dom.deployedRouterAddress.value, dom.grantCollectionAddress.value);
    });

    dom.grantRouterAddress?.addEventListener("input", () => {
      if (dom.configRouterAddress) dom.configRouterAddress.value = dom.grantRouterAddress.value;
      updateManifestSnippet(dom.grantRouterAddress.value, dom.configCollectionAddress.value);
    });

    refreshWalletState().catch(() => {
      refreshWalletLine();
    });
    bindWalletEvents();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
