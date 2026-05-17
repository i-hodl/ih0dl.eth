(() => {
  function resolveSitePath(value) {
    const raw = typeof value === "string" ? value.trim() : "";
    if (!raw) return "";
    if (/^[a-z]+:/i.test(raw) || /^\/\//.test(raw) || raw.startsWith("/")) {
      return raw;
    }
    if (raw.startsWith("../")) return raw;
    if (raw.startsWith("./")) return `../${raw.slice(2)}`;
    return `../${raw}`;
  }

  const MANIFEST_URL = resolveSitePath("data/collections-manifest.json");
  const BURNED_TOKENS_URL = resolveSitePath("data/burned-tokens.json");
  const DEFAULT_API_CONFIG_PATH = resolveSitePath("Collections/NFP/api.json");
  const DEFAULT_IMAGE = resolveSitePath("images/loading.gif");
  const SALES_CACHE_KEY = "ih0dl.sales.cache.v1";
  const SALES_CACHE_TTL_MS = 1000 * 60 * 60 * 6;
  const SALES_PAGE_SIZE = 100;
  const SALES_MAX_PAGES = 25;
  const RESERVOIR_SALES_PAGE_SIZE = 100;
  const RESERVOIR_SALES_MAX_PAGES = 30;
  const ETHERSCAN_TX_VALUE_CONCURRENCY = 3;
  const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
  const DEAD_ADDRESS = "0x000000000000000000000000000000000000dead";
  const WETH_CONTRACT = "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2";
  const IPFS_GATEWAYS = [
    "https://ipfs.io/ipfs/",
    "https://cloudflare-ipfs.com/ipfs/",
    "https://nftstorage.link/ipfs/"
  ];
  const IPNS_GATEWAYS = [
    "https://ipfs.io/ipns/",
    "https://cloudflare-ipfs.com/ipns/",
    "https://gateway.pinata.cloud/ipns/"
  ];
  const ARWEAVE_GATEWAYS = [
    "https://arweave.net/",
    "https://ar-io.dev/"
  ];
  const DEFAULT_ETH_RPC_ENDPOINTS = [
    "https://ethereum-rpc.publicnode.com",
    "https://eth.llamarpc.com",
    "https://cloudflare-eth.com"
  ];
  const ETH_MAINNET_CHAIN_ID = "0x1";
  const ERC721_OWNER_OF_SELECTOR = "0x6352211e";
  const ERC721_TOKEN_URI_SELECTOR = "0xc87b56dd";
  const FOUNDATION_LATEST_TOKEN_ID_SELECTOR = "0x8c0e8349";
  const FOUNDATION_MAX_TOKEN_ID_SELECTOR = "0x91ba317a";
  const RPC_CALL_TIMEOUT_MS = 6000;

  const dom = {
    title: document.getElementById("collection-title"),
    summary: document.getElementById("collection-summary"),
    meta: document.getElementById("collection-meta"),
    sales: document.getElementById("collection-sales"),
    logo: document.getElementById("collection-logo"),
    links: document.getElementById("collection-links"),
    search: document.getElementById("gallery-search"),
    status: document.getElementById("gallery-status"),
    grid: document.getElementById("gallery-grid")
  };

  const state = {
    collection: null,
    items: [],
    connectedWalletAddress: "",
    walletUi: null,
    walletEventsBound: false,
    ownerLookupPending: false,
    ownedTokenSet: new Set(),
    showOwnedOnly: false,
    mintPending: false
  };

  const apiConfigCache = new Map();

  function getCollectionIdFromUrl() {
    const params = new URLSearchParams(window.location.search);
    return params.get("id") || "";
  }

  function setStatus(message, tone) {
    if (!dom.status) return;
    const text = typeof message === "string" ? message.trim() : "";
    dom.status.hidden = !text;
    dom.status.textContent = text;
    dom.status.classList.remove("is-ready", "is-error");
    if (text && tone === "ready") dom.status.classList.add("is-ready");
    if (text && tone === "error") dom.status.classList.add("is-error");
  }

  function setSalesStatus(message, tone) {
    if (!dom.sales) return;
    dom.sales.hidden = false;
    dom.sales.textContent = message;
    dom.sales.classList.remove("is-ready", "is-error");
    if (tone === "ready") dom.sales.classList.add("is-ready");
    if (tone === "error") dom.sales.classList.add("is-error");
  }

  function hideSalesStatus() {
    if (!dom.sales) return;
    dom.sales.hidden = true;
    dom.sales.textContent = "";
    dom.sales.classList.remove("is-ready", "is-error");
  }

  function extractArweavePath(url) {
    if (!url || typeof url !== "string") return "";
    const trimmed = url.trim();
    if (!trimmed) return "";

    if (trimmed.startsWith("ar://")) {
      return trimmed.slice("ar://".length).replace(/^\/+/, "");
    }

    const match = trimmed.match(/^https?:\/\/[^/]*(?:arweave\.net|ar-io\.(?:dev|net))\/(.+)$/i);
    return match && match[1] ? match[1].replace(/^\/+/, "") : "";
  }

  function extractIpnsPath(url) {
    if (!url || typeof url !== "string") return "";
    const trimmed = url.trim();
    if (!trimmed) return "";

    if (trimmed.startsWith("ipns://")) {
      return trimmed.slice("ipns://".length).replace(/^\/+/, "");
    }

    const match = trimmed.match(/^https?:\/\/[^/]+\/ipns\/(.+)$/i);
    return match && match[1] ? match[1].replace(/^\/+/, "") : "";
  }

  function normalizeIpfsUrl(
    url,
    gatewayPrefix = IPFS_GATEWAYS[0],
    arweaveGateway = ARWEAVE_GATEWAYS[0],
    ipnsGateway = IPNS_GATEWAYS[0]
  ) {
    if (!url || typeof url !== "string") return "";
    const trimmed = url.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("ipfs://ipfs/")) {
      return `${gatewayPrefix}${trimmed.slice("ipfs://ipfs/".length)}`;
    }
    if (trimmed.startsWith("ipfs://")) {
      return `${gatewayPrefix}${trimmed.slice("ipfs://".length)}`;
    }
    if (trimmed.startsWith("ipfs/")) {
      return `https://ipfs.io/${trimmed}`;
    }

    const ipnsPath = extractIpnsPath(trimmed);
    if (ipnsPath) {
      return `${ipnsGateway}${ipnsPath}`;
    }

    const arweavePath = extractArweavePath(trimmed);
    if (arweavePath) {
      return `${arweaveGateway}${arweavePath}`;
    }

    return resolveSitePath(trimmed);
  }

  function normalizeExternalUrl(url) {
    if (!url || typeof url !== "string") return "";
    const trimmed = url.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("ipns://")) return normalizeIpfsUrl(trimmed);
    if (trimmed.startsWith("ar://")) return normalizeIpfsUrl(trimmed);
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^\/\//.test(trimmed)) return `https:${trimmed}`;
    if (/^[a-z]+:/i.test(trimmed)) return trimmed;
    if (trimmed.includes(".")) return `https://${trimmed}`;
    return "";
  }

  function resolveMetadataRelativeUrl(value, metadataUrl) {
    if (!value || typeof value !== "string") return "";
    const trimmed = value.trim();
    if (!trimmed) return "";

    if (/^[a-z]+:/i.test(trimmed) || /^\/\//.test(trimmed)) {
      return trimmed;
    }

    try {
      const base = new URL(metadataUrl);
      if (trimmed.startsWith("/")) {
        const namespace = base.pathname.match(/^\/(ipns|ipfs)\/[^/]+/i);
        if (namespace && namespace[0]) {
          return `${base.origin}${namespace[0]}${trimmed}`;
        }
        return `${base.origin}${trimmed}`;
      }
      return new URL(trimmed, metadataUrl).toString();
    } catch {
      return trimmed;
    }
  }

  function resolveCollectionImageOverride(collection, tokenIdRaw) {
    const overrides = collection?.imageOverrides;
    if (!overrides || typeof overrides !== "object") return "";

    const tokenKey = normalizeTokenKey(tokenIdRaw);
    if (!tokenKey) return "";

    const candidate =
      (typeof overrides[tokenKey] === "string" ? overrides[tokenKey] : "") ||
      (typeof overrides[String(tokenIdRaw || "").trim()] === "string" ? overrides[String(tokenIdRaw || "").trim()] : "");
    const value = String(candidate || "").trim();
    if (!value) return "";

    return normalizeIpfsUrl(value) || value;
  }

  function isEvmAddress(value) {
    if (!value || typeof value !== "string") return false;
    return /^0x[a-fA-F0-9]{40}$/.test(value.trim());
  }

  function getEvmContractAddress(collection) {
    const value = collection?.contractAddress;
    return isEvmAddress(value) ? value.trim() : "";
  }

  function normalizeAddress(value) {
    if (!value || typeof value !== "string") return "";
    return value.trim().toLowerCase();
  }

  function shortenAddress(value) {
    const normalized = normalizeAddress(value);
    if (!isEvmAddress(normalized)) return "";
    return `${normalized.slice(0, 6)}...${normalized.slice(-4)}`;
  }

  function isVideoAssetUrl(url) {
    if (!url || typeof url !== "string") return false;
    const clean = url.trim().split(/[?#]/)[0].toLowerCase();
    return clean.endsWith(".mp4") || clean.endsWith(".webm") || clean.endsWith(".ogg") || clean.endsWith(".mov");
  }

  function isNullOrBurnAddress(value) {
    const normalized = normalizeAddress(value);
    return !normalized || normalized === ZERO_ADDRESS || normalized === DEAD_ADDRESS;
  }

  function shouldUseRaribleApi(collection) {
    return !Boolean(collection?.disableRaribleApi);
  }

  function shouldUseFoundationContract(collection) {
    return Boolean(collection?.useFoundationContract);
  }

  function isFoundationMintCollection(collection) {
    return Boolean(shouldUseFoundationContract(collection) && getEvmContractAddress(collection));
  }

  function getMintRouterAddress(collection) {
    const value =
      typeof collection?.mintRouterAddress === "string" && collection.mintRouterAddress.trim()
        ? collection.mintRouterAddress.trim()
        : (typeof collection?.publicMintRouterAddress === "string" ? collection.publicMintRouterAddress.trim() : "");
    return isEvmAddress(value) ? value : "";
  }

  function getMintRouterMode(collection) {
    const mode = typeof collection?.mintRouterMode === "string" ? collection.mintRouterMode.trim().toLowerCase() : "";
    if (mode === "v2" || mode === "multi" || mode === "multicollection") return "v2";
    return "v1";
  }

  function getMintRouterCollectionAddress(collection) {
    const configured = typeof collection?.mintRouterCollectionAddress === "string"
      ? collection.mintRouterCollectionAddress.trim()
      : "";
    if (isEvmAddress(configured)) return configured;
    return getEvmContractAddress(collection);
  }

  function getMintPriceEth(collection) {
    const explicit = parseNumber(collection?.mintPriceEth);
    if (explicit > 0) return explicit;
    const fallback = parseNumber(collection?.salesMintPriceEth);
    return fallback > 0 ? fallback : 0;
  }

  function parseEthStringToWeiHex(value) {
    const raw = String(value ?? "").trim();
    if (!/^\d+(?:\.\d+)?$/.test(raw)) return "0x0";
    const [wholePart, fractionalPart = ""] = raw.split(".");
    const normalizedFraction = `${fractionalPart}000000000000000000`.slice(0, 18);
    try {
      const wholeWei = BigInt(wholePart || "0") * (10n ** 18n);
      const fractionalWei = BigInt(normalizedFraction || "0");
      const wei = wholeWei + fractionalWei;
      return `0x${wei.toString(16)}`;
    } catch {
      return "0x0";
    }
  }

  function getMintPriceWeiHex(collection) {
    const priceEth = getMintPriceEth(collection);
    if (!(priceEth > 0)) return "0x0";
    return parseEthStringToWeiHex(String(priceEth));
  }

  function getMintRouterV2Data(collection) {
    const collectionAddress = getMintRouterCollectionAddress(collection);
    if (!isEvmAddress(collectionAddress)) return "";
    return `0x${collectionAddress.slice(2).toLowerCase()}`;
  }

  function hasConfiguredPublicMint(collection) {
    if (!getMintRouterAddress(collection) || getMintPriceWeiHex(collection) === "0x0") return false;
    if (getMintRouterMode(collection) !== "v2") return true;
    return Boolean(getMintRouterV2Data(collection));
  }

  function hasInjectedWallet() {
    return Boolean(window.ethereum && typeof window.ethereum.request === "function");
  }

  function getOnchainRpcEndpoints(collection) {
    if (Array.isArray(collection?.rpcEndpoints)) {
      const endpoints = collection.rpcEndpoints
        .map((value) => (typeof value === "string" ? value.trim() : ""))
        .filter((value) => /^https?:\/\//i.test(value));
      if (endpoints.length) return endpoints;
    }
    return DEFAULT_ETH_RPC_ENDPOINTS;
  }

  function decodeAbiAddressHex(encodedValue) {
    if (!encodedValue || typeof encodedValue !== "string") return "";
    const raw = encodedValue.trim();
    if (!/^0x[0-9a-fA-F]{64,}$/.test(raw)) return "";
    const address = `0x${raw.slice(-40)}`;
    return isEvmAddress(address) ? address : "";
  }

  function decodeAbiUint256Hex(encodedValue) {
    if (!encodedValue || typeof encodedValue !== "string") return 0;
    const raw = encodedValue.trim();
    if (!/^0x[0-9a-fA-F]{64,}$/.test(raw)) return 0;
    try {
      const parsed = BigInt(raw);
      if (parsed <= 0n) return 0;
      if (parsed > BigInt(Number.MAX_SAFE_INTEGER)) {
        return Number.MAX_SAFE_INTEGER;
      }
      return Number(parsed);
    } catch {
      return 0;
    }
  }

  function parseNumber(value) {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function formatEth(value) {
    const number = parseNumber(value);
    if (number <= 0) return "0";
    if (number >= 1) return number.toFixed(3).replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
    return number.toFixed(5).replace(/0+$/, "").replace(/\.$/, "");
  }

  function formatUsd(value) {
    const number = parseNumber(value);
    if (number <= 0) return "$0";
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0
    }).format(number);
  }

  function getSalesCountOffset(collection) {
    const offset = Number.parseInt(collection?.salesCountOffset, 10);
    return Number.isFinite(offset) ? offset : 0;
  }

  function getSalesCountOverride(collection) {
    const override = Number.parseInt(collection?.salesCountOverride, 10);
    return Number.isFinite(override) && override >= 0 ? override : null;
  }

  function getSalesVolumeEthOffset(collection) {
    const offset = parseNumber(collection?.salesVolumeEthOffset);
    return offset > 0 ? offset : 0;
  }

  function getSalesMintPriceEth(collection) {
    const mintPrice = parseNumber(collection?.salesMintPriceEth);
    return mintPrice > 0 ? mintPrice : 0;
  }

  function getMintedSupplyCount(collection, loadedItemCount) {
    if (Number.isFinite(loadedItemCount) && loadedItemCount > 0) {
      return Math.floor(loadedItemCount);
    }
    const manifestCount = Number.parseInt(collection?.itemCount, 10);
    if (Number.isFinite(manifestCount) && manifestCount > 0) {
      return manifestCount;
    }
    return 0;
  }

  function applySalesOverrides(stats, collection, loadedItemCount = null) {
    const salesCount = Number.parseInt(stats?.salesCount || 0, 10) + getSalesCountOffset(collection);
    let nextSalesCount = Math.max(0, Number.isFinite(salesCount) ? salesCount : 0);
    let volumeEth = parseNumber(stats?.volumeEth);
    const volumeUsd = parseNumber(stats?.volumeUsd);
    const mintedSupplyCount = getMintedSupplyCount(collection, loadedItemCount);
    const mintPriceEth = getSalesMintPriceEth(collection);

    if (Boolean(collection?.salesCountFromMintedSupply) && mintedSupplyCount > 0) {
      nextSalesCount = mintedSupplyCount;
    }

    const salesCountOverride = getSalesCountOverride(collection);
    if (salesCountOverride !== null) {
      nextSalesCount = salesCountOverride;
    }

    if (Boolean(collection?.salesVolumeFromMintedSupply) && mintedSupplyCount > 0 && mintPriceEth > 0) {
      volumeEth = mintedSupplyCount * mintPriceEth;
    }
    volumeEth += getSalesVolumeEthOffset(collection);

    return {
      salesCount: nextSalesCount,
      volumeEth: Math.max(0, volumeEth),
      volumeUsd: Math.max(0, volumeUsd)
    };
  }

  function formatSalesLabel(stats, collection) {
    if (!stats || !Number.isFinite(stats.salesCount)) {
      return "Sales: Unavailable";
    }

    const bits = [`Sales: ${stats.salesCount}`];
    if (Number.isFinite(stats.volumeEth) && stats.volumeEth > 0) {
      bits.push(`Vol: Ξ${formatEth(stats.volumeEth)}`);
    } else if (Number.isFinite(stats.volumeUsd) && stats.volumeUsd > 0) {
      bits.push(`Vol: ${formatUsd(stats.volumeUsd)}`);
    }

    return bits.join(" | ");
  }

  function hasSalesSignal(stats) {
    if (!stats || typeof stats !== "object") return false;
    if (Number.isFinite(stats.salesCount) && stats.salesCount > 0) return true;
    if (Number.isFinite(stats.volumeEth) && stats.volumeEth > 0) return true;
    if (Number.isFinite(stats.volumeUsd) && stats.volumeUsd > 0) return true;
    return false;
  }

  function normalizeTokenKey(value) {
    if (value === null || value === undefined) return "";
    const raw = String(value).trim();
    if (!raw) return "";
    if (/^\d+$/.test(raw)) {
      try {
        return BigInt(raw).toString();
      } catch {
        return raw;
      }
    }
    return raw.toLowerCase();
  }

  function compareTokenKeys(a, b) {
    const aDigits = /^\d+$/.test(a);
    const bDigits = /^\d+$/.test(b);
    if (aDigits && bDigits) {
      const aInt = BigInt(a);
      const bInt = BigInt(b);
      if (aInt < bInt) return -1;
      if (aInt > bInt) return 1;
      return 0;
    }
    return a.localeCompare(b);
  }

  function buildGatewayCandidates(primaryUrl, rawUrl) {
    const candidates = [];
    const pushIfMissing = (url) => {
      if (url && !candidates.includes(url)) {
        candidates.push(url);
      }
    };

    pushIfMissing(normalizeIpfsUrl(primaryUrl || ""));

    const raw = rawUrl || "";
    if (raw.startsWith("ipfs://") || raw.startsWith("ipfs/")) {
      for (const gateway of IPFS_GATEWAYS) {
        pushIfMissing(normalizeIpfsUrl(raw, gateway, ARWEAVE_GATEWAYS[0], IPNS_GATEWAYS[0]));
      }
    }

    const ipnsPath = extractIpnsPath(raw);
    if (ipnsPath) {
      for (const gateway of IPNS_GATEWAYS) {
        pushIfMissing(`${gateway}${ipnsPath}`);
      }
    }

    const arweavePath = extractArweavePath(raw);
    if (arweavePath) {
      for (const gateway of ARWEAVE_GATEWAYS) {
        pushIfMissing(`${gateway}${arweavePath}`);
      }
    }

    return candidates.length ? candidates : [DEFAULT_IMAGE];
  }

  function readContractTokenString(itemId) {
    if (!itemId || typeof itemId !== "string") return null;
    const parts = itemId.split(":");
    if (parts.length < 3) return null;
    const tokenPart = String(parts[2] || "").trim();
    return tokenPart || null;
  }

  function readContractToken(itemId) {
    const tokenString = readContractTokenString(itemId);
    if (!tokenString) return null;
    const parsed = Number.parseInt(tokenString, 10);
    return Number.isFinite(parsed) ? parsed : null;
  }

  async function loadBurnedTokenMap() {
    try {
      const payload = await fetchJson(BURNED_TOKENS_URL);
      const contracts = payload && typeof payload.contracts === "object" ? payload.contracts : {};
      const map = new Map();

      for (const [contractAddress, tokenList] of Object.entries(contracts)) {
        if (!Array.isArray(tokenList) || !tokenList.length) continue;
        const contractKey = normalizeAddress(contractAddress);
        if (!contractKey) continue;

        const tokenSet = new Set();
        for (const tokenValue of tokenList) {
          const tokenKey = normalizeTokenKey(tokenValue);
          if (tokenKey) tokenSet.add(tokenKey);
        }

        if (tokenSet.size) {
          map.set(contractKey, tokenSet);
        }
      }

      return map;
    } catch {
      return new Map();
    }
  }

  function getItemTokenKey(item) {
    if (!item || typeof item !== "object") return "";
    if (item.tokenIdRaw !== undefined && item.tokenIdRaw !== null && item.tokenIdRaw !== "") {
      return normalizeTokenKey(item.tokenIdRaw);
    }
    return normalizeTokenKey(item.tokenId);
  }

  function filterBurnedItems(items, collection, burnedTokenMap) {
    if (!Array.isArray(items) || !items.length) return [];
    if (Boolean(collection?.showBurnedTokens)) return items.slice();
    if (!burnedTokenMap || typeof burnedTokenMap.get !== "function") return items.slice();

    const contractKey = normalizeAddress(getEvmContractAddress(collection) || collection?.contractAddress || "");
    if (!contractKey) return items.slice();

    const burnedTokenSet = burnedTokenMap.get(contractKey);
    if (!burnedTokenSet || !burnedTokenSet.size) return items.slice();

    return items.filter((item) => {
      const tokenKey = getItemTokenKey(item);
      if (!tokenKey) return true;
      return !burnedTokenSet.has(tokenKey);
    });
  }

  function parseEditionLabel(name) {
    if (!name || typeof name !== "string") return null;
    const trimmed = name.trim();
    if (!trimmed) return null;

    const match = trimmed.match(/^(.*?)(?:\s*#\s*)?(\d+)\s*\/\s*(\d+)\s*$/);
    if (!match) return null;

    const baseTitle = String(match[1] || "").trim();
    const editionIndex = Number.parseInt(match[2], 10);
    const editionTotal = Number.parseInt(match[3], 10);
    if (!baseTitle || !Number.isInteger(editionIndex) || !Number.isInteger(editionTotal)) {
      return null;
    }

    return {
      baseTitle,
      editionIndex,
      editionTotal
    };
  }

  function shouldCollapseEditions(collection) {
    return Boolean(collection?.collapseEditions);
  }

  function collapseEditionItems(items, collection) {
    if (!shouldCollapseEditions(collection)) {
      return Array.isArray(items) ? items.slice() : [];
    }

    const sourceItems = Array.isArray(items) ? items : [];
    const groups = new Map();
    const passthrough = [];

    for (const item of sourceItems) {
      const parsed = parseEditionLabel(item?.name || "");
      if (!parsed) {
        passthrough.push(item);
        continue;
      }

      const imageKey = normalizeIpfsUrl(item?.image || item?.rawImage || "").toLowerCase();
      const groupKey = `${parsed.baseTitle.toLowerCase()}|${imageKey}`;

      if (!groups.has(groupKey)) {
        groups.set(groupKey, {
          representative: item,
          baseTitle: parsed.baseTitle,
          editionTotal: parsed.editionTotal,
          seenTokens: new Set([getItemTokenKey(item)]),
          count: 1
        });
        continue;
      }

      const group = groups.get(groupKey);
      group.editionTotal = Math.max(group.editionTotal, parsed.editionTotal);
      group.count += 1;

      const tokenKey = getItemTokenKey(item);
      if (tokenKey) {
        group.seenTokens.add(tokenKey);
      }

      const representativeToken = getItemTokenKey(group.representative);
      if (tokenKey && (!representativeToken || compareTokenKeys(tokenKey, representativeToken) < 0)) {
        group.representative = item;
      }
    }

    const collapsed = [];
    for (const group of groups.values()) {
      const editionCount = Math.max(group.editionTotal, group.seenTokens.size || group.count);
      collapsed.push({
        ...group.representative,
        name: group.baseTitle,
        editionCount
      });
    }

    return collapsed.concat(passthrough);
  }

  function finalizeCollectionItems(items, collection, burnedTokenMap) {
    const visible = filterBurnedItems(items, collection, burnedTokenMap);
    return collapseEditionItems(visible, collection);
  }

  function pickRaribleImage(meta) {
    if (!meta || typeof meta !== "object") return "";

    if (Array.isArray(meta.content)) {
      const imageAsset = meta.content.find((entry) => {
        const typeTag = typeof entry?.["@type"] === "string" ? entry["@type"].toUpperCase() : "";
        const mimeType = typeof entry?.mimeType === "string" ? entry.mimeType.toLowerCase() : "";
        return typeTag === "IMAGE" || mimeType.startsWith("image/");
      });
      if (typeof imageAsset?.url === "string" && imageAsset.url.trim()) {
        return imageAsset.url.trim();
      }
    }

    if (typeof meta.image?.url === "string" && meta.image.url.trim()) {
      return meta.image.url.trim();
    }
    if (typeof meta.image === "string" && meta.image.trim()) {
      return meta.image.trim();
    }
    if (typeof meta.image_url === "string" && meta.image_url.trim()) {
      return meta.image_url.trim();
    }
    if (typeof meta.imageUrl === "string" && meta.imageUrl.trim()) {
      return meta.imageUrl.trim();
    }
    return "";
  }

  function buildTokenUriFromTemplate(template, tokenId) {
    if (!template || typeof template !== "string") return "";
    const token = String(tokenId || "").trim();
    if (!token) return "";

    const replaced = template
      .replace(/<\s*TOKEN(?:\s|_)*ID\s*>/gi, token)
      .replace(/{\s*TOKEN(?:\s|_)*ID\s*}/gi, token)
      .replace(/{\s*tokenId\s*}/g, token)
      .replace(/{\s*id\s*}/g, token)
      .replace(/%TOKEN_ID%/gi, token)
      .replace(/\$TOKEN_ID/gi, token)
      .replace(/\*/g, token);

    if (replaced !== template) {
      return replaced;
    }

    if (template.endsWith("/")) {
      return `${template}${token}`;
    }

    return "";
  }

  function replaceTokenPlaceholders(template, tokenId) {
    if (!template || typeof template !== "string") return "";
    const raw = template.trim();
    const token = String(tokenId || "").trim();
    if (!raw || !token) return "";

    const replaced = raw
      .replace(/<\s*TOKEN(?:\s|_)*ID\s*>/gi, token)
      .replace(/{\s*TOKEN(?:\s|_)*ID\s*}/gi, token)
      .replace(/{\s*tokenId\s*}/g, token)
      .replace(/{\s*id\s*}/g, token)
      .replace(/%TOKEN_ID%/gi, token)
      .replace(/\$TOKEN_ID/gi, token)
      .replace(/\*/g, token);

    if (replaced !== raw) return replaced;
    if (raw.endsWith("/")) return `${raw}${token}`;
    return raw;
  }

  function getCollectionTokenUriTemplates(collection) {
    const templates = [];
    const seen = new Set();
    const pushTemplate = (value) => {
      if (typeof value !== "string") return;
      const next = value.trim();
      if (!next || seen.has(next)) return;
      seen.add(next);
      templates.push(next);
    };

    if (Array.isArray(collection?.tokenUriTemplates)) {
      for (const value of collection.tokenUriTemplates) {
        pushTemplate(value);
      }
    }

    pushTemplate(collection?.tokenUriTemplate);
    return templates;
  }

  function getTemplateTokenIds(collection) {
    const set = new Set();

    if (Array.isArray(collection?.tokenIds)) {
      for (const tokenId of collection.tokenIds) {
        const tokenKey = normalizeTokenKey(tokenId);
        if (tokenKey) {
          set.add(tokenKey);
        }
      }
    }

    const start = Number.parseInt(collection?.tokenIdStart, 10);
    const end = Number.parseInt(collection?.tokenIdEnd, 10);
    if (Number.isInteger(start) && Number.isInteger(end) && start > 0 && end >= start) {
      const cappedEnd = Math.min(end, start + 4999);
      for (let tokenId = start; tokenId <= cappedEnd; tokenId += 1) {
        set.add(String(tokenId));
      }
    }

    return Array.from(set).sort(compareTokenKeys);
  }

  function normalizeTokenIdList(values) {
    if (!Array.isArray(values) || !values.length) return [];
    const set = new Set();
    for (const value of values) {
      const tokenKey = normalizeTokenKey(value);
      if (tokenKey) set.add(tokenKey);
    }
    return Array.from(set).sort(compareTokenKeys);
  }

  function buildItemsFromGalleryTemplate(collection, tokenIdsOverride = []) {
    const imageTemplate =
      typeof collection?.galleryImageTemplate === "string"
        ? collection.galleryImageTemplate.trim()
        : "";
    if (!imageTemplate) return [];

    const tokenIds = normalizeTokenIdList(tokenIdsOverride);
    const effectiveTokenIds = tokenIds.length ? tokenIds : getTemplateTokenIds(collection);
    if (!effectiveTokenIds.length) return [];

    const rawImageTemplate =
      typeof collection?.galleryRawImageTemplate === "string" && collection.galleryRawImageTemplate.trim()
        ? collection.galleryRawImageTemplate.trim()
        : imageTemplate;
    const nameTemplate =
      typeof collection?.galleryNameTemplate === "string" && collection.galleryNameTemplate.trim()
        ? collection.galleryNameTemplate.trim()
        : "Token <TOKEN ID>";
    const externalTemplate =
      typeof collection?.galleryExternalUrlTemplate === "string" && collection.galleryExternalUrlTemplate.trim()
        ? collection.galleryExternalUrlTemplate.trim()
        : "";

    return effectiveTokenIds
      .map((tokenIdRaw) => {
        const tokenString = String(tokenIdRaw);
        const imageValue = replaceTokenPlaceholders(imageTemplate, tokenString);
        const rawImageValue = replaceTokenPlaceholders(rawImageTemplate, tokenString);
        const image = normalizeIpfsUrl(imageValue) || normalizeIpfsUrl(rawImageValue);
        const rawImage = rawImageValue || imageValue;
        if (!image && !rawImage) return null;

        const parsedToken = Number.parseInt(tokenString, 10);
        const tokenId = Number.isFinite(parsedToken) ? parsedToken : null;
        const name =
          replaceTokenPlaceholders(nameTemplate, tokenString) || `Token ${tokenString}`;
        const externalUrl = normalizeExternalUrl(
          replaceTokenPlaceholders(externalTemplate, tokenString)
        );

        return {
          tokenId,
          tokenIdRaw: tokenString,
          name,
          description: "",
          image,
          rawImage,
          mediaType: isVideoAssetUrl(image || rawImage) ? "video" : "image",
          externalUrl
        };
      })
      .filter(Boolean)
      .sort((a, b) => {
        const tokenA = getItemTokenKey(a);
        const tokenB = getItemTokenKey(b);
        if (tokenA && tokenB) return compareTokenKeys(tokenA, tokenB);
        return (a?.name || "").localeCompare(b?.name || "");
      });
  }

  function getConfiguredMintedTokenIds(collection) {
    return normalizeTokenIdList(collection?.mintedTokenIds);
  }

  function getOnchainTokenProbeIds(collection, latestTokenId = 0) {
    const start = Number.parseInt(collection?.tokenIdStart, 10);
    const end = Number.parseInt(collection?.tokenIdEnd, 10);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return [];
    if (start < 0 || end < start) return [];
    const cappedEnd = Number.isFinite(latestTokenId) && latestTokenId > 0 ? Math.min(end, latestTokenId) : end;
    if (cappedEnd < start) return [];
    const count = cappedEnd - start + 1;
    if (count <= 0 || count > 500) return [];

    const tokenIds = [];
    for (let tokenId = start; tokenId <= cappedEnd; tokenId += 1) {
      tokenIds.push(String(tokenId));
    }
    return normalizeTokenIdList(tokenIds);
  }

  async function resolveMintedTokenIds(collection, apiConfigValue) {
    if (!Boolean(collection?.onlyMintedTokens)) return [];

    const configured = getConfiguredMintedTokenIds(collection);
    const shouldProbeOnchain = shouldUseFoundationContract(collection);
    if (configured.length && !shouldProbeOnchain) {
      return configured;
    }

    const contractAddress = getEvmContractAddress(collection);
    if (!contractAddress) {
      return configured;
    }

    const latestTokenId = shouldProbeOnchain
      ? await fetchFoundationLatestTokenIdFromOnchainRpc(contractAddress, collection)
      : 0;
    const onchainProbeIds = getOnchainTokenProbeIds(collection, latestTokenId);
    if (shouldProbeOnchain && onchainProbeIds.length) {
      try {
        const ownerChecks = await mapWithConcurrency(onchainProbeIds, 6, async (tokenIdRaw) => {
          const ownerAddress = await fetchTokenOwnerFromOnchainRpc(contractAddress, tokenIdRaw, collection);
          return ownerAddress ? tokenIdRaw : "";
        });
        const fetched = normalizeTokenIdList(ownerChecks.filter(Boolean));
        if (fetched.length) {
          return fetched;
        }
      } catch {
        // Fall back to configured and Etherscan token ids.
      }
    }

    if (configured.length) {
      return configured;
    }

    const apiConfig = apiConfigValue || await fetchApiConfig(collection);
    const etherscanApiKey = apiConfig?.etherscanApiKey || "";
    if (!etherscanApiKey) {
      return configured;
    }

    try {
      const fetched = await fetchEtherscanTokenIds(contractAddress, etherscanApiKey);
      if (fetched.length) {
        return fetched;
      }
    } catch {
      // Fall back to configured minted token ids.
    }

    return configured;
  }

  function filterItemsToAllowedTokenIds(items, allowedTokenIds) {
    const source = Array.isArray(items) ? items : [];
    const allowed = normalizeTokenIdList(allowedTokenIds);
    if (!allowed.length) {
      return source.slice();
    }

    const allowedSet = new Set(allowed);
    return source.filter((item) => {
      const tokenKey = getItemTokenKey(item);
      return tokenKey ? allowedSet.has(tokenKey) : false;
    });
  }

  async function fetchJson(url, options) {
    const endpoint = resolveSitePath(url);
    const response = await fetch(endpoint, { cache: "no-cache", ...(options || {}) });
    if (!response.ok) {
      throw new Error(`Request failed (${response.status}) for ${endpoint || url}`);
    }
    return response.json();
  }

  async function mapWithConcurrency(items, limit, mapper) {
    const values = Array.isArray(items) ? items : [];
    if (!values.length) return [];

    const size = Math.max(1, Math.min(limit || 1, values.length));
    const output = new Array(values.length);
    let cursor = 0;

    const worker = async () => {
      while (cursor < values.length) {
        const index = cursor;
        cursor += 1;
        output[index] = await mapper(values[index], index);
      }
    };

    const workers = [];
    for (let i = 0; i < size; i += 1) {
      workers.push(worker());
    }

    await Promise.all(workers);
    return output;
  }

  function hasLocalFolderUrl(collection) {
    const folderUrl = collection?.folderUrl;
    if (!folderUrl || typeof folderUrl !== "string") return false;
    return !/^https?:\/\//i.test(folderUrl);
  }

  async function resolveCollectionConfig(collection) {
    if (!collection || typeof collection !== "object") {
      return collection;
    }

    const resolved = { ...collection };
    if (!hasLocalFolderUrl(collection)) {
      return resolved;
    }

    const contractConfigUrl = `${collection.folderUrl}contract.json`;
    try {
      const contractConfig = await fetchJson(contractConfigUrl);
      if (contractConfig && typeof contractConfig.contractAddress === "string") {
        const nextAddress = contractConfig.contractAddress.trim();
        if (nextAddress) {
          resolved.contractAddress = nextAddress;
        }
      }
    } catch {
      // Optional config; keep manifest value if contract.json is absent/unreadable.
    }

    return resolved;
  }

  async function fetchImageFromOriginalMetaUri(uri) {
    if (!uri || typeof uri !== "string") return "";
    const endpointCandidates = buildGatewayCandidates("", uri)
      .filter((url) => url && url !== DEFAULT_IMAGE);

    for (const endpoint of endpointCandidates) {
      try {
        const payload = await fetchJson(endpoint);
        if (payload && typeof payload.image === "string" && payload.image.trim()) {
          return payload.image.trim();
        }
      } catch {
        // Keep trying alternate gateways.
      }
    }

    return "";
  }

  async function fetchApiConfig(collection) {
    const configPath =
      typeof collection?.apiConfigPath === "string" ? collection.apiConfigPath.trim() : "";
    const config = {
      raribleApiKey: "",
      reservoirApiKey:
        typeof collection?.reservoirApiKey === "string" ? collection.reservoirApiKey.trim() : "",
      manifoldApiKey:
        typeof collection?.manifoldApiKey === "string" ? collection.manifoldApiKey.trim() : "",
      etherscanApiKey:
        typeof collection?.etherscanApiKey === "string" ? collection.etherscanApiKey.trim() : ""
    };

    if (!configPath) {
      return config;
    }
    if (apiConfigCache.has(configPath)) {
      return apiConfigCache.get(configPath);
    }

    try {
      const apiPayload = await fetchJson(configPath);
      if (typeof apiPayload?.raribleApiKey === "string") {
        config.raribleApiKey = apiPayload.raribleApiKey.trim();
      }
      if (typeof apiPayload?.reservoirApiKey === "string") {
        config.reservoirApiKey = apiPayload.reservoirApiKey.trim();
      }
      if (typeof apiPayload?.manifoldApiKey === "string") {
        config.manifoldApiKey = apiPayload.manifoldApiKey.trim();
      }
      if (typeof apiPayload?.etherscanApiKey === "string") {
        config.etherscanApiKey = apiPayload.etherscanApiKey.trim();
      }
    } catch {
      // Use inline defaults when API config cannot be loaded.
    }

    apiConfigCache.set(configPath, config);
    return config;
  }

  async function resolveRaribleApiKey(collection, apiConfigValue) {
    if (typeof apiConfigValue?.raribleApiKey === "string" && apiConfigValue.raribleApiKey.trim()) {
      return apiConfigValue.raribleApiKey.trim();
    }

    const fromCollection = await fetchApiConfig(collection);
    if (fromCollection.raribleApiKey) {
      return fromCollection.raribleApiKey;
    }

    const fromDefault = await fetchApiConfig({ apiConfigPath: DEFAULT_API_CONFIG_PATH });
    return fromDefault.raribleApiKey || "";
  }

  async function resolveReservoirApiKey(collection, apiConfigValue) {
    if (typeof apiConfigValue?.reservoirApiKey === "string" && apiConfigValue.reservoirApiKey.trim()) {
      return apiConfigValue.reservoirApiKey.trim();
    }

    const fromCollection = await fetchApiConfig(collection);
    if (fromCollection.reservoirApiKey) {
      return fromCollection.reservoirApiKey;
    }

    const fromDefault = await fetchApiConfig({ apiConfigPath: DEFAULT_API_CONFIG_PATH });
    return fromDefault.reservoirApiKey || "";
  }

  async function resolveEtherscanApiKey(collection, apiConfigValue) {
    if (typeof apiConfigValue?.etherscanApiKey === "string" && apiConfigValue.etherscanApiKey.trim()) {
      return apiConfigValue.etherscanApiKey.trim();
    }

    const fromCollection = await fetchApiConfig(collection);
    if (fromCollection.etherscanApiKey) {
      return fromCollection.etherscanApiKey;
    }

    const fromDefault = await fetchApiConfig({ apiConfigPath: DEFAULT_API_CONFIG_PATH });
    return fromDefault.etherscanApiKey || "";
  }

  function readSalesCache() {
    try {
      const raw = localStorage.getItem(SALES_CACHE_KEY);
      if (!raw) return { contracts: {} };
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return { contracts: {} };
      if (!parsed.contracts || typeof parsed.contracts !== "object") {
        return { contracts: {} };
      }
      return parsed;
    } catch {
      return { contracts: {} };
    }
  }

  function writeSalesCache(cachePayload) {
    try {
      localStorage.setItem(SALES_CACHE_KEY, JSON.stringify(cachePayload));
    } catch {
      // Ignore cache write failures.
    }
  }

  function getCachedSales(cachePayload, contractAddress) {
    const key = normalizeAddress(contractAddress);
    if (!key) return null;
    const entry = cachePayload?.contracts?.[key];
    if (!entry || typeof entry !== "object") return null;
    if (!Number.isFinite(entry.ts)) return null;
    if (Date.now() - entry.ts > SALES_CACHE_TTL_MS) return null;
    return {
      salesCount: Number.parseInt(entry.salesCount || 0, 10),
      volumeEth: parseNumber(entry.volumeEth),
      volumeUsd: parseNumber(entry.volumeUsd)
    };
  }

  function setCachedSales(cachePayload, contractAddress, stats) {
    const key = normalizeAddress(contractAddress);
    if (!key || !stats) return;

    if (!cachePayload.contracts || typeof cachePayload.contracts !== "object") {
      cachePayload.contracts = {};
    }

    cachePayload.contracts[key] = {
      ts: Date.now(),
      salesCount: Number.isFinite(stats.salesCount) ? stats.salesCount : 0,
      volumeEth: Number.isFinite(stats.volumeEth) ? stats.volumeEth : 0,
      volumeUsd: Number.isFinite(stats.volumeUsd) ? stats.volumeUsd : 0
    };
  }

  function parseReservoirSaleNativeEth(sale) {
    const nativeAmount = parseNumber(sale?.price?.amount?.native);
    if (nativeAmount > 0) return nativeAmount;

    const decimalAmount = parseNumber(sale?.price?.amount?.decimal);
    const symbol = String(sale?.price?.currency?.symbol || "").toUpperCase();
    if (decimalAmount > 0 && (symbol === "ETH" || symbol === "WETH")) {
      return decimalAmount;
    }

    return 0;
  }

  function parseReservoirSaleUsd(sale) {
    const usdAmount = parseNumber(sale?.price?.amount?.usd);
    if (usdAmount > 0) return usdAmount;
    return parseNumber(sale?.price?.currency?.amount?.usd);
  }

  async function fetchSalesStatsFromReservoir(contractAddress, reservoirApiKey) {
    const normalized = normalizeAddress(contractAddress);
    if (!normalized) {
      return { salesCount: 0, volumeEth: 0, volumeUsd: 0 };
    }

    const headers = { Accept: "application/json" };
    if (reservoirApiKey) {
      headers["x-api-key"] = reservoirApiKey;
    }

    let continuation = "";
    let page = 0;
    let salesCount = 0;
    let volumeEth = 0;
    let volumeUsd = 0;
    const seen = new Set();

    while (page < RESERVOIR_SALES_MAX_PAGES) {
      const params = new URLSearchParams();
      params.set("collection", normalized);
      params.set("limit", String(RESERVOIR_SALES_PAGE_SIZE));
      if (continuation) {
        params.set("continuation", continuation);
      }

      const endpoint = `https://api.reservoir.tools/sales/v6?${params.toString()}`;
      const payload = await fetchJson(endpoint, { headers });
      const sales = Array.isArray(payload?.sales) ? payload.sales : [];
      if (!sales.length) break;

      for (const sale of sales) {
        const id =
          sale?.id ||
          `${sale?.txHash || ""}:${sale?.token?.tokenId || ""}:${sale?.timestamp || ""}:${sale?.orderId || ""}`;
        if (seen.has(id)) continue;
        seen.add(id);

        salesCount += 1;
        volumeEth += parseReservoirSaleNativeEth(sale);
        volumeUsd += parseReservoirSaleUsd(sale);
      }

      page += 1;
      const next = typeof payload?.continuation === "string" ? payload.continuation.trim() : "";
      if (!next) break;
      continuation = next;
    }

    return { salesCount, volumeEth, volumeUsd };
  }

  async function fetchSalesStatsFromRarible(contractAddress, raribleApiKey) {
    const normalized = normalizeAddress(contractAddress);
    if (!normalized || !raribleApiKey) {
      return { salesCount: 0, volumeEth: 0, volumeUsd: 0 };
    }

    const headers = {
      Accept: "application/json",
      Authorization: `Bearer ${raribleApiKey}`,
      "X-API-KEY": raribleApiKey
    };

    let cursor = "";
    let page = 0;
    let salesCount = 0;
    let volumeEth = 0;
    let volumeUsd = 0;
    const seen = new Set();

    while (page < SALES_MAX_PAGES) {
      const params = new URLSearchParams();
      params.set("type", "SELL");
      params.set("collection", `ETHEREUM:${normalized}`);
      params.set("size", String(SALES_PAGE_SIZE));
      if (cursor) params.set("cursor", cursor);

      const endpoint = `https://api.rarible.org/v0.1/activities/byCollection?${params.toString()}`;
      const payload = await fetchJson(endpoint, { headers });
      const activities = Array.isArray(payload?.activities) ? payload.activities : [];

      if (!activities.length) break;

      for (const activity of activities) {
        const id = activity?.id || `${activity?.transactionHash || ""}:${activity?.date || ""}`;
        if (seen.has(id)) continue;
        seen.add(id);

        salesCount += 1;
        volumeUsd += parseNumber(activity?.amountUsd || activity?.priceUsd);

        const paymentType = String(activity?.payment?.type?.["@type"] || "").toUpperCase();
        const paymentContract = normalizeAddress(String(activity?.payment?.type?.contract || "").replace(/^ETHEREUM:/i, ""));
        const price = parseNumber(activity?.price || activity?.payment?.value);

        if (price > 0 && (paymentType === "ETH" || (paymentType === "ERC20" && paymentContract === WETH_CONTRACT))) {
          volumeEth += price;
        }
      }

      page += 1;
      const nextCursor =
        typeof payload?.cursor === "string" && payload.cursor.trim()
          ? payload.cursor.trim()
          : (typeof payload?.continuation === "string" && payload.continuation.trim() ? payload.continuation.trim() : "");
      if (!nextCursor) break;
      cursor = nextCursor;
    }

    return { salesCount, volumeEth, volumeUsd };
  }

  function hexWeiToEth(valueHex) {
    if (typeof valueHex !== "string") return 0;
    const trimmed = valueHex.trim();
    if (!/^0x[0-9a-f]+$/i.test(trimmed)) return 0;

    try {
      const wei = BigInt(trimmed);
      if (wei <= 0n) return 0;
      return Number(wei) / 1e18;
    } catch {
      return 0;
    }
  }

  async function fetchSalesStatsFromEtherscan(contractAddress, etherscanApiKey, options = {}) {
    if (!contractAddress || !etherscanApiKey) {
      return { salesCount: 0, volumeEth: 0, volumeUsd: 0 };
    }

    const includePrimaryMints = Boolean(options?.includePrimaryMints);

    const transfersPayload = await fetchFirstSuccessfulJson(
      buildEtherscanApiUrls({
        module: "account",
        action: "tokennfttx",
        contractaddress: contractAddress,
        page: "1",
        offset: "10000",
        sort: "asc",
        apikey: etherscanApiKey
      })
    );

    const transferEntries = Array.isArray(transfersPayload?.result) ? transfersPayload.result : [];
    if (!transferEntries.length) {
      return { salesCount: 0, volumeEth: 0, volumeUsd: 0 };
    }

    const transferCountsByTx = new Map();
    for (const entry of transferEntries) {
      const txHash = String(entry?.hash || entry?.transactionHash || "").trim();
      if (!txHash) continue;

      const from = normalizeAddress(entry?.from || entry?.fromAddress || "");
      const to = normalizeAddress(entry?.to || entry?.toAddress || "");
      const fromIsBurn = isNullOrBurnAddress(from);
      const toIsBurn = isNullOrBurnAddress(to);

      // Never treat burns as sales.
      if (toIsBurn) {
        continue;
      }

      // Mint-based primary sales can be included per collection when enabled.
      if (fromIsBurn && !includePrimaryMints) {
        continue;
      }

      const tokenKey = normalizeTokenKey(entry?.tokenID ?? entry?.tokenId ?? "");
      const eventKey = `${txHash}:${from}:${to}:${tokenKey}`;
      if (!transferCountsByTx.has(txHash)) {
        transferCountsByTx.set(txHash, new Set());
      }
      transferCountsByTx.get(txHash).add(eventKey);
    }

    if (!transferCountsByTx.size) {
      return { salesCount: 0, volumeEth: 0, volumeUsd: 0 };
    }

    const txHashes = Array.from(transferCountsByTx.keys());
    const txValues = await mapWithConcurrency(txHashes, ETHERSCAN_TX_VALUE_CONCURRENCY, async (txHash) => {
      let valueHex = "";
      try {
        const txPayload = await fetchFirstSuccessfulJson(
          buildEtherscanApiUrls({
            module: "proxy",
            action: "eth_getTransactionByHash",
            txhash: txHash,
            apikey: etherscanApiKey
          })
        );
        valueHex = typeof txPayload?.result?.value === "string" ? txPayload.result.value : "";
      } catch {
        valueHex = "";
      }
      return {
        txHash,
        valueEth: hexWeiToEth(valueHex)
      };
    });

    let salesCount = 0;
    let volumeEth = 0;
    for (const txValue of txValues) {
      if (!txValue || !txValue.txHash) continue;
      if (!(txValue.valueEth > 0)) continue;

      const transferCount = transferCountsByTx.get(txValue.txHash)?.size || 0;
      if (!transferCount) continue;

      salesCount += transferCount;
      volumeEth += txValue.valueEth;
    }

    return { salesCount, volumeEth, volumeUsd: 0 };
  }

  async function fetchSalesStatsForContract(contractAddress, providerKeys = {}, options = {}) {
    let primaryStats = { salesCount: 0, volumeEth: 0, volumeUsd: 0 };
    let reservoirError = null;
    try {
      primaryStats = await fetchSalesStatsFromReservoir(contractAddress, providerKeys?.reservoirApiKey || "");
    } catch (error) {
      reservoirError = error;
    }

    const raribleApiKey = providerKeys?.raribleApiKey || "";
    if (!hasSalesSignal(primaryStats) && raribleApiKey) {
      primaryStats = await fetchSalesStatsFromRarible(contractAddress, raribleApiKey);
    }

    const etherscanApiKey = providerKeys?.etherscanApiKey || "";
    if (etherscanApiKey) {
      try {
        const etherscanStats = await fetchSalesStatsFromEtherscan(contractAddress, etherscanApiKey, options);
        if (!hasSalesSignal(primaryStats)) {
          return etherscanStats;
        }

        return {
          salesCount: Math.max(primaryStats.salesCount || 0, etherscanStats.salesCount || 0),
          volumeEth: Math.max(primaryStats.volumeEth || 0, etherscanStats.volumeEth || 0),
          volumeUsd: primaryStats.volumeUsd || 0
        };
      } catch {
        // Keep primary stats when Etherscan fallback fails.
      }
    }

    if (hasSalesSignal(primaryStats)) {
      return primaryStats;
    }

    if (reservoirError) throw reservoirError;
    return primaryStats;
  }

  async function hydrateCollectionSales(collection, apiConfigValue, loadedItemCount = null, options = {}) {
    const contractAddress = getEvmContractAddress(collection);
    if (!contractAddress) {
      hideSalesStatus();
      return;
    }

    const skipNetwork = Boolean(options?.skipNetwork);

    setSalesStatus("Sales: Loading...");
    const cachePayload = readSalesCache();
    const cached = getCachedSales(cachePayload, contractAddress);
    if (cached) {
      const overridden = applySalesOverrides(cached, collection, loadedItemCount);
      if (!hasSalesSignal(overridden)) {
        hideSalesStatus();
      } else {
        setSalesStatus(formatSalesLabel(overridden, collection), "ready");
      }
    }

    const overrideOnlyStats = applySalesOverrides(
      { salesCount: 0, volumeEth: 0, volumeUsd: 0 },
      collection,
      loadedItemCount
    );
    const hasOverrideOnlyValue =
      overrideOnlyStats.salesCount > 0 ||
      overrideOnlyStats.volumeEth > 0 ||
      overrideOnlyStats.volumeUsd > 0;

    if (skipNetwork) {
      if (!cached && hasOverrideOnlyValue) {
        setSalesStatus(formatSalesLabel(overrideOnlyStats, collection), "ready");
      } else if (!cached && !hasOverrideOnlyValue) {
        hideSalesStatus();
      }
      return;
    }

    const reservoirApiKey = await resolveReservoirApiKey(collection, apiConfigValue);
    const raribleApiKey = await resolveRaribleApiKey(collection, apiConfigValue);
    const etherscanApiKey = await resolveEtherscanApiKey(collection, apiConfigValue);

    try {
      const fetchedStats = await fetchSalesStatsForContract(contractAddress, {
        reservoirApiKey,
        raribleApiKey,
        etherscanApiKey
      }, {
        includePrimaryMints: Boolean(collection?.includePrimaryMintsInSales)
      });
      setCachedSales(cachePayload, contractAddress, fetchedStats);
      writeSalesCache(cachePayload);
      const overridden = applySalesOverrides(fetchedStats, collection, loadedItemCount);
      if (!hasSalesSignal(overridden)) {
        hideSalesStatus();
      } else {
        setSalesStatus(formatSalesLabel(overridden, collection), "ready");
      }
    } catch {
      if (!cached) {
        if (hasOverrideOnlyValue) {
          setSalesStatus(formatSalesLabel(overrideOnlyStats, collection), "ready");
        } else {
          setSalesStatus("Sales: Unavailable", "error");
        }
      }
    }
  }

  function encodeUint256Hex(value) {
    const tokenKey = normalizeTokenKey(value);
    if (!/^\d+$/.test(tokenKey)) return "";
    try {
      return BigInt(tokenKey).toString(16).padStart(64, "0");
    } catch {
      return "";
    }
  }

  function decodeAbiStringHex(encodedValue) {
    if (!encodedValue || typeof encodedValue !== "string") return "";
    const raw = encodedValue.trim();
    if (!raw) return "";
    if (!raw.startsWith("0x")) return raw;
    const body = raw.slice(2);
    if (!body) return "";

    const decodeAtOffset = (offsetChars) => {
      if (!Number.isInteger(offsetChars) || offsetChars < 0) return "";
      if (body.length < offsetChars + 64) return "";

      const lengthHex = body.slice(offsetChars, offsetChars + 64);
      const byteLengthBig = BigInt(`0x${lengthHex || "0"}`);
      if (byteLengthBig <= 0n) return "";

      const byteLength = Number(byteLengthBig);
      if (!Number.isFinite(byteLength) || byteLength <= 0) return "";

      const start = offsetChars + 64;
      const end = start + (byteLength * 2);
      if (body.length < end) return "";

      const bytesHex = body.slice(start, end);
      const pairs = bytesHex.match(/.{1,2}/g) || [];
      const bytes = new Uint8Array(pairs.map((pair) => Number.parseInt(pair, 16)));
      return new TextDecoder().decode(bytes).trim();
    };

    try {
      if (body.length >= 128) {
        const offsetBytes = BigInt(`0x${body.slice(0, 64) || "0"}`);
        const decoded = decodeAtOffset(Number(offsetBytes * 2n));
        if (decoded) return decoded;
      }

      if (body.length >= 64) {
        const decoded = decodeAtOffset(0);
        if (decoded) return decoded;
      }
    } catch {
      return "";
    }

    return "";
  }

  function buildEtherscanApiUrls(params) {
    const query = new URLSearchParams(params);
    return [
      `https://api.etherscan.io/v2/api?chainid=1&${query.toString()}`,
      `https://api.etherscan.io/api?${query.toString()}`
    ];
  }

  async function fetchFirstSuccessfulJson(urls) {
    for (const url of urls) {
      try {
        return await fetchJson(url);
      } catch {
        // Try next endpoint variant.
      }
    }
    return null;
  }

  async function fetchEtherscanTokenIds(contractAddress, etherscanApiKey) {
    if (!contractAddress || !etherscanApiKey) return [];

    const urls = buildEtherscanApiUrls({
      module: "account",
      action: "tokennfttx",
      contractaddress: contractAddress,
      page: "1",
      offset: "10000",
      sort: "asc",
      apikey: etherscanApiKey
    });

    const payload = await fetchFirstSuccessfulJson(urls);
    const entries = Array.isArray(payload?.result) ? payload.result : [];
    if (!entries.length) return [];

    const tokenSet = new Set();
    for (const entry of entries) {
      const tokenKey = normalizeTokenKey(entry?.tokenID ?? entry?.tokenId ?? "");
      if (tokenKey) tokenSet.add(tokenKey);
    }

    return Array.from(tokenSet).sort(compareTokenKeys);
  }

  async function fetchTokenUriFromEtherscanProxy(contractAddress, tokenIdRaw, etherscanApiKey) {
    if (!contractAddress || !etherscanApiKey) return "";
    const encodedTokenId = encodeUint256Hex(tokenIdRaw);
    if (!encodedTokenId) return "";

    const urls = buildEtherscanApiUrls({
      module: "proxy",
      action: "eth_call",
      to: contractAddress,
      data: `0xc87b56dd${encodedTokenId}`,
      tag: "latest",
      apikey: etherscanApiKey
    });

    const payload = await fetchFirstSuccessfulJson(urls);
    const result = typeof payload?.result === "string" ? payload.result.trim() : "";
    if (!result) return "";
    return decodeAbiStringHex(result);
  }

  async function fetchEthCallResultViaRpc(contractAddress, calldata, collection) {
    if (!contractAddress || !calldata) return "";

    const rpcEndpoints = getOnchainRpcEndpoints(collection);
    const payload = {
      jsonrpc: "2.0",
      id: Date.now(),
      method: "eth_call",
      params: [{ to: contractAddress, data: calldata }, "latest"]
    };

    for (const endpoint of rpcEndpoints) {
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      let timeoutId = null;
      if (controller && typeof window !== "undefined" && typeof window.setTimeout === "function") {
        timeoutId = window.setTimeout(() => controller.abort(), RPC_CALL_TIMEOUT_MS);
      }
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller ? controller.signal : undefined
        });
        if (!response.ok) continue;
        const data = await response.json();
        if (data && typeof data.result === "string") {
          const result = data.result.trim();
          if (result) return result;
        }
      } catch {
        // Try next endpoint.
      } finally {
        if (timeoutId !== null && typeof window !== "undefined" && typeof window.clearTimeout === "function") {
          window.clearTimeout(timeoutId);
        }
      }
    }

    return "";
  }

  async function fetchTokenOwnerFromOnchainRpc(contractAddress, tokenIdRaw, collection) {
    const encodedTokenId = encodeUint256Hex(tokenIdRaw);
    if (!encodedTokenId) return "";
    const raw = await fetchEthCallResultViaRpc(
      contractAddress,
      `${ERC721_OWNER_OF_SELECTOR}${encodedTokenId}`,
      collection
    );
    return decodeAbiAddressHex(raw);
  }

  async function fetchTokenUriFromOnchainRpc(contractAddress, tokenIdRaw, collection) {
    const encodedTokenId = encodeUint256Hex(tokenIdRaw);
    if (!encodedTokenId) return "";
    const raw = await fetchEthCallResultViaRpc(
      contractAddress,
      `${ERC721_TOKEN_URI_SELECTOR}${encodedTokenId}`,
      collection
    );
    return decodeAbiStringHex(raw);
  }

  async function fetchFoundationLatestTokenIdFromOnchainRpc(contractAddress, collection) {
    if (!contractAddress || !shouldUseFoundationContract(collection)) return 0;

    const latestRaw = await fetchEthCallResultViaRpc(
      contractAddress,
      FOUNDATION_LATEST_TOKEN_ID_SELECTOR,
      collection
    );
    const latestTokenId = decodeAbiUint256Hex(latestRaw);
    if (latestTokenId > 0) {
      return latestTokenId;
    }

    const maxRaw = await fetchEthCallResultViaRpc(
      contractAddress,
      FOUNDATION_MAX_TOKEN_ID_SELECTOR,
      collection
    );
    return decodeAbiUint256Hex(maxRaw);
  }

  async function fetchItemsFromContract(collection, apiConfigValue) {
    if (!shouldUseRaribleApi(collection)) return [];

    const contractAddress = getEvmContractAddress(collection);
    if (!contractAddress) return [];

    const apiConfig = apiConfigValue || await fetchApiConfig(collection);
    const apiKey = apiConfig?.raribleApiKey || "";

    const endpoint =
      `https://api.rarible.org/v0.1/items/byCollection?collection=ETHEREUM%3A${contractAddress}&limit=100`;

    const headers = { Accept: "application/json" };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
      headers["X-API-KEY"] = apiKey;
    }

    const response = await fetch(endpoint, { headers });
    if (!response.ok) {
      throw new Error(`Rarible request failed (${response.status})`);
    }

    const payload = await response.json();
    const entries = Array.isArray(payload.items) ? payload.items : [];

    const mapped = await Promise.all(entries.map(async (entry) => {
      const tokenIdRaw = readContractTokenString(entry.id);
      const tokenId = readContractToken(entry.id);
      const meta = entry?.meta || {};
      let rawImage = pickRaribleImage(meta);
      if (!rawImage && typeof meta.originalMetaUri === "string") {
        rawImage = await fetchImageFromOriginalMetaUri(meta.originalMetaUri);
      }

      const rawAnimation =
        typeof meta.animation_url === "string" ? meta.animation_url.trim() :
          (typeof meta.animationUrl === "string" ? meta.animationUrl.trim() : "");
      const animation = normalizeIpfsUrl(rawAnimation);
      const image = normalizeIpfsUrl(rawImage);
      const media = image || animation;
      if (!media) return null;

      return {
        tokenId,
        tokenIdRaw: tokenIdRaw || "",
        name: (meta.name || (tokenIdRaw ? `Token ${tokenIdRaw}` : "Untitled")).trim(),
        description: typeof meta.description === "string" ? meta.description.trim() : "",
        image: media,
        rawImage,
        animation,
        rawAnimation,
        mediaType: isVideoAssetUrl(media) ? "video" : "image",
        externalUrl: ""
      };
    }));

    return mapped
      .filter(Boolean)
      .sort((a, b) => {
        if (Number.isFinite(a.tokenId) && Number.isFinite(b.tokenId)) {
          return a.tokenId - b.tokenId;
        }
        return a.name.localeCompare(b.name);
      });
  }

  async function fetchMetadataFromTokenUri(metadataUrl) {
    if (!metadataUrl) return null;
    const endpoints = buildGatewayCandidates("", metadataUrl)
      .filter((url) => url && url !== DEFAULT_IMAGE);
    for (const endpoint of endpoints) {
      try {
        const metadata = await fetchJson(endpoint);
        if (metadata && typeof metadata === "object") {
          return { meta: metadata, sourceUrl: endpoint };
        }
      } catch {
        // Keep trying alternate gateways for metadata.
      }
    }
    return null;
  }

  function buildItemFromMetadata(metadata, tokenIdRaw, metadataSourceUrl, collection) {
    if (!metadata || typeof metadata !== "object") return null;

    const rawImageValue = pickRaribleImage(metadata);
    const rawImage = resolveMetadataRelativeUrl(rawImageValue, metadataSourceUrl);
    const rawAnimation =
      typeof metadata.animation_url === "string" ? metadata.animation_url.trim() :
        (typeof metadata.animationUrl === "string" ? metadata.animationUrl.trim() : "");
    const animation = normalizeIpfsUrl(resolveMetadataRelativeUrl(rawAnimation, metadataSourceUrl));
    const overrideImage = resolveCollectionImageOverride(collection, tokenIdRaw);
    const image = normalizeIpfsUrl(rawImage);
    const finalImage = overrideImage || image || animation;
    if (!finalImage) return null;

    const parsedToken = Number.parseInt(tokenIdRaw, 10);
    const tokenId = Number.isFinite(parsedToken) ? parsedToken : null;
    const external =
      typeof metadata.external_url === "string" ? metadata.external_url.trim() :
        (typeof metadata.externalUrl === "string" ? metadata.externalUrl.trim() : "");
    const name =
      typeof metadata.name === "string" && metadata.name.trim()
        ? metadata.name.trim()
        : `Token ${tokenIdRaw}`;

    return {
      tokenId,
      tokenIdRaw,
      name,
      description: typeof metadata.description === "string" ? metadata.description.trim() : "",
      image: finalImage,
      rawImage: overrideImage || rawImage,
      animation,
      rawAnimation,
      mediaType: isVideoAssetUrl(finalImage) ? "video" : "image",
      externalUrl: normalizeExternalUrl(resolveMetadataRelativeUrl(external, metadataSourceUrl))
    };
  }

  async function fetchItemFromTokenUri(metadataUrl, tokenIdRaw, collection) {
    const resolved = await fetchMetadataFromTokenUri(metadataUrl);
    if (!resolved) return null;
    return buildItemFromMetadata(resolved.meta, tokenIdRaw, resolved.sourceUrl, collection);
  }

  async function fetchItemFromTokenUriTemplate(collection, template, tokenIdRaw) {
    const metadataUrl = buildTokenUriFromTemplate(template, tokenIdRaw);
    if (!metadataUrl) return null;
    return fetchItemFromTokenUri(metadataUrl, tokenIdRaw, collection);
  }

  async function resolveWorkingTokenUriTemplate(collection, preferredTokenRaw = "") {
    const templates = getCollectionTokenUriTemplates(collection);
    if (!templates.length) return "";
    if (templates.length === 1) return templates[0];

    const preferredToken = normalizeTokenKey(preferredTokenRaw);
    const tokenIds = getTemplateTokenIds(collection);
    const probeIds = [];

    if (preferredToken) {
      probeIds.push(preferredToken);
    } else if (tokenIds.length) {
      probeIds.push(tokenIds[0]);
      if (tokenIds.length > 2) {
        probeIds.push(tokenIds[Math.floor((tokenIds.length - 1) / 2)]);
      }
      if (tokenIds.length > 1) {
        probeIds.push(tokenIds[tokenIds.length - 1]);
      }
    }

    if (!probeIds.length) {
      return templates[0];
    }

    let bestTemplate = templates[0];
    let bestScore = -1;

    for (const template of templates) {
      let score = 0;
      for (const probeTokenId of probeIds) {
        try {
          const item = await fetchItemFromTokenUriTemplate(collection, template, probeTokenId);
          if (item) score += 1;
        } catch {
          // Continue probing this template.
        }
        if (score === probeIds.length) {
          return template;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestTemplate = template;
      }
    }

    return bestScore > 0 ? bestTemplate : templates[0];
  }

  async function fetchItemsFromTokenUriTemplate(collection, templateValue, tokenIdsOverride = []) {
    const template =
      typeof templateValue === "string" && templateValue.trim()
        ? templateValue.trim()
        : getCollectionTokenUriTemplates(collection)[0] || "";
    if (!template) return [];

    const tokenIds = normalizeTokenIdList(tokenIdsOverride);
    const effectiveTokenIds = tokenIds.length ? tokenIds : getTemplateTokenIds(collection);
    if (!effectiveTokenIds.length) return [];

    const mapped = await mapWithConcurrency(effectiveTokenIds, 12, async (tokenIdRaw) => {
      return fetchItemFromTokenUriTemplate(collection, template, tokenIdRaw);
    });

    return mapped.filter(Boolean);
  }

  async function fetchItemFromEtherscanProxyToken(collection, tokenIdRaw, apiConfigValue) {
    const contractAddress = getEvmContractAddress(collection);
    if (!contractAddress) return null;

    if (shouldUseFoundationContract(collection)) {
      const tokenUri = await fetchTokenUriFromOnchainRpc(contractAddress, tokenIdRaw, collection);
      if (tokenUri) {
        return fetchItemFromTokenUri(tokenUri, tokenIdRaw, collection);
      }
    }

    const apiConfig = apiConfigValue || await fetchApiConfig(collection);
    const etherscanApiKey = apiConfig?.etherscanApiKey || "";
    if (!etherscanApiKey) return null;

    const tokenUri = await fetchTokenUriFromEtherscanProxy(contractAddress, tokenIdRaw, etherscanApiKey);
    if (!tokenUri) return null;

    return fetchItemFromTokenUri(tokenUri, tokenIdRaw, collection);
  }

  async function fetchItemsFromEtherscanProxy(collection, apiConfigValue, tokenIdsOverride = []) {
    const contractAddress = getEvmContractAddress(collection);
    if (!contractAddress) return [];

    const apiConfig = apiConfigValue || await fetchApiConfig(collection);
    const etherscanApiKey = apiConfig?.etherscanApiKey || "";
    const useOnchainTokenUri = shouldUseFoundationContract(collection);

    const configuredTokenIds = normalizeTokenIdList(tokenIdsOverride);
    let tokenIds = configuredTokenIds.slice();
    if (!tokenIds.length && etherscanApiKey) {
      tokenIds = await fetchEtherscanTokenIds(contractAddress, etherscanApiKey);
    }
    if (!tokenIds.length) return [];
    if (!etherscanApiKey && !useOnchainTokenUri) return [];

    const mapped = await mapWithConcurrency(tokenIds, 6, async (tokenIdRaw) => {
      return fetchItemFromEtherscanProxyToken(collection, tokenIdRaw, apiConfig);
    });

    return mapped
      .filter(Boolean)
      .sort((a, b) => {
        const tokenA = getItemTokenKey(a);
        const tokenB = getItemTokenKey(b);
        if (tokenA && tokenB) return compareTokenKeys(tokenA, tokenB);
        return (a?.name || "").localeCompare(b?.name || "");
      });
  }

  function createButton(label, url, kind) {
    const button = document.createElement("a");
    button.className = `button ${kind}`;
    const href = /^https?:\/\//i.test(url) ? url : resolveSitePath(url);
    button.href = href;
    button.textContent = label;

    if (/^https?:\/\//i.test(href)) {
      button.target = "_blank";
      button.rel = "noreferrer";
    }

    return button;
  }

  function createActionButton(label, kind) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `button ${kind}`;
    button.textContent = label;
    return button;
  }

  function setWalletStatus(message, tone) {
    const statusNode = state.walletUi?.status;
    if (!statusNode) return;
    const text = typeof message === "string" ? message.trim() : "";
    statusNode.hidden = !text;
    statusNode.textContent = text;
    statusNode.classList.remove("is-ready", "is-error");
    if (text && tone === "ready") statusNode.classList.add("is-ready");
    if (text && tone === "error") statusNode.classList.add("is-error");
  }

  function setOwnedFilterEnabled(enabled) {
    state.showOwnedOnly = Boolean(enabled);
    const walletUi = state.walletUi;
    if (walletUi?.ownedButton) {
      walletUi.ownedButton.textContent = state.showOwnedOnly ? "Show All" : "View Mine";
      walletUi.ownedButton.setAttribute("aria-pressed", state.showOwnedOnly ? "true" : "false");
    }
  }

  function getOwnershipFilteredItems(sourceItems) {
    if (!state.showOwnedOnly) return sourceItems.slice();
    if (!state.ownedTokenSet || !state.ownedTokenSet.size) return [];
    return sourceItems.filter((item) => {
      const tokenKey = getItemTokenKey(item);
      return tokenKey ? state.ownedTokenSet.has(tokenKey) : false;
    });
  }

  function updateWalletControls() {
    const walletUi = state.walletUi;
    if (!walletUi) return;

    const collection = state.collection;
    const hasWallet = hasInjectedWallet();
    const connectedAddress = normalizeAddress(state.connectedWalletAddress);
    const isConnected = isEvmAddress(connectedAddress);
    const pendingMint = Boolean(state.mintPending);
    const pendingOwnerLookup = Boolean(state.ownerLookupPending);
    const mintConfigured = hasConfiguredPublicMint(collection);
    const mintPriceEth = getMintPriceEth(collection);
    const mintLabel = mintPriceEth > 0 ? `Mint 1 (${formatEth(mintPriceEth)} ETH)` : "Mint 1";

    walletUi.connectButton.disabled = !hasWallet;
    walletUi.connectButton.textContent = isConnected ? shortenAddress(connectedAddress) || "Wallet Connected" : "Connect Wallet";

    walletUi.mintButton.disabled = !hasWallet || !isConnected || pendingMint || !mintConfigured;
    walletUi.mintButton.textContent = pendingMint ? "Minting..." : mintLabel;

    walletUi.ownedButton.disabled = !hasWallet || !isConnected || pendingOwnerLookup || !state.items.length;
    walletUi.ownedButton.textContent = state.showOwnedOnly ? "Show All" : "View Mine";
    walletUi.ownedButton.setAttribute("aria-pressed", state.showOwnedOnly ? "true" : "false");

    if (!hasWallet) {
      setWalletStatus("Install an EVM wallet to mint from this collection.", "error");
      return;
    }

    if (!isConnected) {
      setWalletStatus("Connect wallet to mint and filter by owned tokens.", "");
      return;
    }

    if (!mintConfigured) {
      setWalletStatus("Public mint router is not configured yet.", "error");
      return;
    }

    if (!pendingMint && !pendingOwnerLookup) {
      setWalletStatus(`Connected: ${shortenAddress(connectedAddress)}`, "ready");
    }
  }

  async function ensureEthereumMainnet() {
    if (!hasInjectedWallet()) return false;
    try {
      const chainId = await window.ethereum.request({ method: "eth_chainId" });
      if (String(chainId || "").toLowerCase() === ETH_MAINNET_CHAIN_ID) return true;
    } catch {
      // Continue with chain switch request.
    }

    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: ETH_MAINNET_CHAIN_ID }]
      });
      return true;
    } catch {
      return false;
    }
  }

  async function waitForTransactionReceipt(txHash, maxAttempts = 30, delayMs = 2000) {
    if (!hasInjectedWallet() || !txHash) return null;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        const receipt = await window.ethereum.request({
          method: "eth_getTransactionReceipt",
          params: [txHash]
        });
        if (receipt) return receipt;
      } catch {
        // Keep polling until timeout.
      }
      await new Promise((resolve) => window.setTimeout(resolve, delayMs));
    }
    return null;
  }

  async function connectWallet() {
    if (!hasInjectedWallet()) {
      updateWalletControls();
      return "";
    }

    try {
      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      const walletAddress = Array.isArray(accounts) ? normalizeAddress(accounts[0] || "") : "";
      if (isEvmAddress(walletAddress)) {
        state.connectedWalletAddress = walletAddress;
        updateWalletControls();
        return walletAddress;
      }
    } catch {
      // Wallet connection rejected or unavailable.
    }

    state.connectedWalletAddress = "";
    updateWalletControls();
    return "";
  }

  async function loadOwnedTokenSet(collection, walletAddress) {
    const contractAddress = getEvmContractAddress(collection);
    const walletKey = normalizeAddress(walletAddress);
    if (!contractAddress || !walletKey || !state.items.length) {
      state.ownedTokenSet = new Set();
      return;
    }

    const candidateIds = state.items
      .map((item) => getItemTokenKey(item))
      .filter((tokenKey) => /^\d+$/.test(tokenKey));
    const uniqueTokenIds = Array.from(new Set(candidateIds)).sort(compareTokenKeys);
    if (!uniqueTokenIds.length) {
      state.ownedTokenSet = new Set();
      return;
    }

    state.ownerLookupPending = true;
    updateWalletControls();
    setWalletStatus("Checking on-chain ownership...", "");

    try {
      const checks = await mapWithConcurrency(uniqueTokenIds, 8, async (tokenIdRaw) => {
        const owner = await fetchTokenOwnerFromOnchainRpc(contractAddress, tokenIdRaw, collection);
        return normalizeAddress(owner) === walletKey ? tokenIdRaw : "";
      });
      state.ownedTokenSet = new Set(checks.filter(Boolean));
    } finally {
      state.ownerLookupPending = false;
      updateWalletControls();
    }
  }

  async function refreshOwnedItems() {
    const collection = state.collection;
    if (!collection) return;
    const walletAddress = normalizeAddress(state.connectedWalletAddress);
    if (!isEvmAddress(walletAddress)) {
      state.ownedTokenSet = new Set();
      setOwnedFilterEnabled(false);
      applyFilter();
      updateWalletControls();
      return;
    }

    await loadOwnedTokenSet(collection, walletAddress);
    const ownedCount = state.ownedTokenSet.size;
    if (state.showOwnedOnly && ownedCount === 0) {
      setWalletStatus("No owned tokens found for this wallet.", "error");
    } else {
      setWalletStatus(`Owned tokens found: ${ownedCount}`, "ready");
    }
    applyFilter();
  }

  async function handleConnectWalletClick() {
    const connectedAddress = await connectWallet();
    if (!isEvmAddress(connectedAddress)) {
      setWalletStatus("Wallet connection was not approved.", "error");
      return;
    }
    await refreshOwnedItems();
  }

  async function handleOwnedFilterClick() {
    const walletAddress = normalizeAddress(state.connectedWalletAddress);
    if (!isEvmAddress(walletAddress)) {
      const connectedAddress = await connectWallet();
      if (!isEvmAddress(connectedAddress)) {
        setWalletStatus("Connect wallet to view owned tokens.", "error");
        return;
      }
    }

    if (!state.ownedTokenSet.size && state.items.length) {
      await refreshOwnedItems();
    }

    setOwnedFilterEnabled(!state.showOwnedOnly);
    applyFilter();
  }

  async function handleMintClick() {
    const collection = state.collection;
    const routerAddress = getMintRouterAddress(collection);
    if (!collection || !routerAddress) {
      setWalletStatus("Public mint router is not configured yet.", "error");
      return;
    }

    if (!hasInjectedWallet()) {
      setWalletStatus("Wallet provider not found.", "error");
      return;
    }

    const connectedAddress = normalizeAddress(state.connectedWalletAddress) || normalizeAddress(await connectWallet());
    if (!isEvmAddress(connectedAddress)) {
      setWalletStatus("Connect wallet to mint.", "error");
      return;
    }

    const onMainnet = await ensureEthereumMainnet();
    if (!onMainnet) {
      setWalletStatus("Switch to Ethereum mainnet to mint.", "error");
      return;
    }

    const mintValue = getMintPriceWeiHex(collection);
    if (!mintValue || mintValue === "0x0") {
      setWalletStatus("Mint price is not configured.", "error");
      return;
    }

    const routerMode = getMintRouterMode(collection);
    const txParams = {
      from: connectedAddress,
      to: routerAddress,
      value: mintValue
    };

    if (routerMode === "v2") {
      const routerData = getMintRouterV2Data(collection);
      if (!routerData) {
        setWalletStatus("Router v2 is missing a valid collection address.", "error");
        return;
      }
      txParams.data = routerData;
    }

    state.mintPending = true;
    updateWalletControls();
    setWalletStatus("Confirm mint transaction in wallet...", "");

    try {
      const txHash = await window.ethereum.request({
        method: "eth_sendTransaction",
        params: [txParams]
      });

      setWalletStatus(`Mint submitted: ${String(txHash || "").slice(0, 10)}...`, "ready");
      setStatus("Mint submitted. Waiting for confirmation...", "ready");

      const receipt = await waitForTransactionReceipt(txHash);
      if (receipt?.status && String(receipt.status).toLowerCase() === "0x0") {
        throw new Error("Mint transaction reverted on-chain");
      }

      setStatus("Refreshing gallery from chain...", "ready");

      const refreshedItems = await loadItemsForCollection(collection, await loadBurnedTokenMap(), await fetchApiConfig(collection));
      state.items = (Array.isArray(refreshedItems) ? refreshedItems : []).map((item, index) => ({ ...item, __idx: index }));
      await refreshOwnedItems();
      applyFilter();

      if (collection && state.items.length) {
        hydrateCollectionSales(collection, await fetchApiConfig(collection), state.items.length, { skipNetwork: true }).catch(() => {
          // Ignore sales refresh errors after mint.
        });
      }
      setStatus("", "ready");
    } catch (error) {
      console.warn("Mint failed:", error);
      setWalletStatus("Mint failed or was rejected.", "error");
    } finally {
      state.mintPending = false;
      updateWalletControls();
    }
  }

  async function syncWalletFromProvider() {
    if (!hasInjectedWallet()) {
      state.connectedWalletAddress = "";
      updateWalletControls();
      return;
    }

    try {
      const accounts = await window.ethereum.request({ method: "eth_accounts" });
      const walletAddress = Array.isArray(accounts) ? normalizeAddress(accounts[0] || "") : "";
      state.connectedWalletAddress = isEvmAddress(walletAddress) ? walletAddress : "";
    } catch {
      state.connectedWalletAddress = "";
    }

    updateWalletControls();
  }

  function bindWalletEvents() {
    if (!hasInjectedWallet() || state.walletEventsBound) return;
    const provider = window.ethereum;
    if (typeof provider.on !== "function") return;

    provider.on("accountsChanged", (accounts) => {
      const walletAddress = Array.isArray(accounts) ? normalizeAddress(accounts[0] || "") : "";
      state.connectedWalletAddress = isEvmAddress(walletAddress) ? walletAddress : "";
      state.ownedTokenSet = new Set();
      setOwnedFilterEnabled(false);
      updateWalletControls();
      applyFilter();
      if (isEvmAddress(state.connectedWalletAddress) && state.items.length) {
        refreshOwnedItems().catch(() => {
          // Ignore ownership refresh failures from wallet event.
        });
      }
    });

    provider.on("chainChanged", () => {
      updateWalletControls();
    });

    state.walletEventsBound = true;
  }

  function renderFoundationControls(collection, parentFragment) {
    if (!isFoundationMintCollection(collection)) return;
    if (!parentFragment) return;

    const wrap = document.createElement("div");
    wrap.className = "wallet-cta";

    const connectButton = createActionButton("Connect Wallet", "button-primary");
    connectButton.addEventListener("click", () => {
      handleConnectWalletClick().catch(() => {
        setWalletStatus("Wallet connection failed.", "error");
      });
    });
    wrap.appendChild(connectButton);

    const mintButton = createActionButton("Mint 1", "button-secondary");
    mintButton.addEventListener("click", () => {
      handleMintClick().catch(() => {
        setWalletStatus("Mint request failed.", "error");
      });
    });
    wrap.appendChild(mintButton);

    const ownedButton = createActionButton("View Mine", "button-ghost");
    ownedButton.addEventListener("click", () => {
      handleOwnedFilterClick().catch(() => {
        setWalletStatus("Unable to refresh owned tokens.", "error");
      });
    });
    wrap.appendChild(ownedButton);

    const status = document.createElement("p");
    status.className = "wallet-status";
    status.hidden = true;
    wrap.appendChild(status);

    state.walletUi = {
      root: wrap,
      connectButton,
      mintButton,
      ownedButton,
      status
    };

    parentFragment.appendChild(wrap);
    bindWalletEvents();
    syncWalletFromProvider().catch(() => {
      updateWalletControls();
    });
  }

  function renderCollectionHeader(collection) {
    state.collection = collection;
    state.ownedTokenSet = new Set();
    setOwnedFilterEnabled(false);
    state.walletUi = null;

    if (dom.title) {
      dom.title.textContent = collection.name || "Collection";
      document.title = `${collection.name || "Collection"} | iH0DL`;
    }
    if (dom.summary) {
      dom.summary.textContent = collection.summary || "Collection archive.";
    }
    if (dom.logo) {
      dom.logo.src = normalizeIpfsUrl(collection.logoUrl || "") || DEFAULT_IMAGE;
      dom.logo.alt = `${collection.name || "Collection"} logo`;
      dom.logo.onerror = () => {
        dom.logo.src = DEFAULT_IMAGE;
      };
    }

    const evmContractAddress = getEvmContractAddress(collection);
    const evmContractAddressForUrl = evmContractAddress ? evmContractAddress.toLowerCase() : "";
    const mintRouterAddress = getMintRouterAddress(collection);

    if (evmContractAddress) {
      setSalesStatus("Sales: Loading...");
    } else {
      hideSalesStatus();
    }

    if (dom.links) {
      const fragment = document.createDocumentFragment();
      fragment.appendChild(createButton("Back", resolveSitePath("index.html"), "button-secondary"));

      if (evmContractAddressForUrl) {
        fragment.appendChild(
          createButton(
            "View Contract",
            `https://etherscan.io/address/${evmContractAddressForUrl}`,
            "button-ghost"
          )
        );
      }

      if (mintRouterAddress) {
        fragment.appendChild(
          createButton(
            "Mint Router",
            `https://etherscan.io/address/${mintRouterAddress.toLowerCase()}`,
            "button-ghost"
          )
        );
      }

      if (Array.isArray(collection.links)) {
        for (const link of collection.links.slice(0, 3)) {
          if (!link || !link.url || !link.label) continue;
          fragment.appendChild(createButton(link.label, link.url, "button-ghost"));
        }
      }

      renderFoundationControls(collection, fragment);

      dom.links.replaceChildren(fragment);
    }
  }

  function updateMetaLine(collection, visibleCount, totalCount) {
    if (!dom.meta) return;

    const fragment = document.createDocumentFragment();
    const summaryBits = [];
    summaryBits.push(`${visibleCount} visible`);
    if (visibleCount !== totalCount) {
      summaryBits.push(`${totalCount} total`);
    }
    summaryBits.push(collection.platform || "Collection");

    fragment.appendChild(document.createTextNode(summaryBits.join(" | ")));

    if (collection.contractAddress) {
      fragment.appendChild(document.createTextNode(" | Contract: "));
      const code = document.createElement("code");
      code.textContent = collection.contractAddress;
      fragment.appendChild(code);
    }

    dom.meta.replaceChildren(fragment);
  }

  function createMediaImage(item) {
    const sources = buildGatewayCandidates(item.image || item.animation || "", item.rawImage || item.rawAnimation || "");
    const isVideo = item?.mediaType === "video" || isVideoAssetUrl(sources[0]);

    if (isVideo) {
      const video = document.createElement("video");
      video.muted = true;
      video.loop = true;
      video.autoplay = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.setAttribute("aria-label", item.name || "Collection item");
      video.dataset.srcIndex = "0";
      video.dataset.srcList = JSON.stringify(sources);
      video.src = sources[0];
      video.onloadeddata = () => {
        video.play().catch(() => {
          // Autoplay can be blocked; keep controls-free preview.
        });
      };
      video.onerror = () => {
        const sourceList = JSON.parse(video.dataset.srcList || "[]");
        const nextIndex = Number.parseInt(video.dataset.srcIndex || "0", 10) + 1;
        if (nextIndex < sourceList.length) {
          video.dataset.srcIndex = String(nextIndex);
          video.src = sourceList[nextIndex];
          video.load();
        } else {
          const fallback = document.createElement("img");
          fallback.loading = "lazy";
          fallback.decoding = "async";
          fallback.alt = item.name || "Collection item";
          fallback.src = DEFAULT_IMAGE;
          video.replaceWith(fallback);
        }
      };
      return video;
    }

    const image = document.createElement("img");
    image.loading = "lazy";
    image.decoding = "async";
    image.alt = item.name || "Collection item";
    image.src = sources[0];
    image.dataset.srcIndex = "0";
    image.dataset.srcList = JSON.stringify(sources);
    image.onerror = () => {
      const sourceList = JSON.parse(image.dataset.srcList || "[]");
      const nextIndex = Number.parseInt(image.dataset.srcIndex || "0", 10) + 1;
      if (nextIndex < sourceList.length) {
        image.dataset.srcIndex = String(nextIndex);
        image.src = sourceList[nextIndex];
      } else if (image.src !== DEFAULT_IMAGE) {
        image.src = DEFAULT_IMAGE;
      }
    };
    return image;
  }

  function buildItemDetailsUrl(collection, item) {
    const params = new URLSearchParams();
    params.set("id", collection.id || "");
    params.set("idx", String(Number.isInteger(item.__idx) ? item.__idx : 0));

    const tokenValue =
      item.tokenIdRaw !== null && item.tokenIdRaw !== undefined && item.tokenIdRaw !== ""
        ? String(item.tokenIdRaw)
        : (item.tokenId !== null && item.tokenId !== undefined && item.tokenId !== "")
          ? String(item.tokenId)
          : "";
    if (tokenValue) {
      params.set("token", tokenValue);
    }

    return resolveSitePath(`NFT/?${params.toString()}`);
  }

  function createItemCard(item, collection) {
    const article = document.createElement("article");
    article.className = "gallery-card";

    const media = document.createElement("a");
    media.className = "gallery-media";
    const detailsUrl = buildItemDetailsUrl(collection, item);
    media.href = detailsUrl;
    media.appendChild(createMediaImage(item));
    article.appendChild(media);

    const body = document.createElement("div");
    body.className = "gallery-card-content";

    const title = document.createElement("h2");
    title.textContent = item.name || "Untitled";
    body.appendChild(title);

    const token = document.createElement("p");
    token.className = "token-line";
    const tokenLabel =
      item.tokenIdRaw !== null && item.tokenIdRaw !== undefined && item.tokenIdRaw !== ""
        ? String(item.tokenIdRaw)
        : (item.tokenId !== null && item.tokenId !== undefined && item.tokenId !== "")
          ? String(item.tokenId)
          : "";
    if (Number.isInteger(item.editionCount) && item.editionCount > 1) {
      token.textContent = `${item.editionCount} editions`;
    } else {
      token.textContent = tokenLabel ? `Token #${tokenLabel}` : "Unnumbered";
    }
    body.appendChild(token);

    const link = document.createElement("a");
    link.className = "open-link";
    link.href = detailsUrl;
    link.textContent = "View details";
    body.appendChild(link);

    article.appendChild(body);
    return article;
  }

  function renderItems(items, totalCount = state.items.length) {
    if (!dom.grid || !state.collection) return;

    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "gallery-empty";
      empty.textContent = "No items matched this filter. Clear the search to view all available pieces.";
      dom.grid.replaceChildren(empty);
      updateMetaLine(state.collection, 0, totalCount);
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const item of items) {
      fragment.appendChild(createItemCard(item, state.collection));
    }
    dom.grid.replaceChildren(fragment);
    updateMetaLine(state.collection, items.length, totalCount);
  }

  function applyFilter() {
    const baseItems = getOwnershipFilteredItems(state.items);
    const query = (dom.search?.value || "").trim().toLowerCase();
    if (!query) {
      renderItems(baseItems, baseItems.length);
      setStatus("", "ready");
      return;
    }

    const filtered = baseItems.filter((item) => {
      const title = (item.name || "").toLowerCase();
      const token =
        item.tokenIdRaw !== null && item.tokenIdRaw !== undefined && item.tokenIdRaw !== ""
          ? String(item.tokenIdRaw)
          : (item.tokenId !== null && item.tokenId !== undefined && item.tokenId !== "")
            ? String(item.tokenId)
            : "";
      const editions = Number.isInteger(item.editionCount) ? String(item.editionCount) : "";
      return title.includes(query) || token.includes(query) || editions.includes(query);
    });

    renderItems(filtered, baseItems.length);
    setStatus("", "ready");
  }

  async function loadItemsForCollection(collection, burnedTokenMap, apiConfigValue) {
    const apiConfig = apiConfigValue || await fetchApiConfig(collection);
    const mintedTokenIds = await resolveMintedTokenIds(collection, apiConfig);
    const evmContractAddress = getEvmContractAddress(collection);

    if (evmContractAddress) {
      try {
        const proxyItems = await fetchItemsFromEtherscanProxy(collection, apiConfig, mintedTokenIds);
        if (Array.isArray(proxyItems) && proxyItems.length) {
          return finalizeCollectionItems(
            filterItemsToAllowedTokenIds(proxyItems, mintedTokenIds),
            collection,
            burnedTokenMap
          );
        }
      } catch (error) {
        console.warn("Unable to fetch onchain proxy items for collection:", collection.id, error);
      }
    }

    const templatedGalleryItems = buildItemsFromGalleryTemplate(collection, mintedTokenIds);
    if (templatedGalleryItems.length) {
      return finalizeCollectionItems(
        filterItemsToAllowedTokenIds(templatedGalleryItems, mintedTokenIds),
        collection,
        burnedTokenMap
      );
    }

    const templateProbeToken = mintedTokenIds.length ? mintedTokenIds[0] : "";
    const template = await resolveWorkingTokenUriTemplate(collection, templateProbeToken);
    const templateItems = await fetchItemsFromTokenUriTemplate(collection, template, mintedTokenIds);
    if (Array.isArray(templateItems) && templateItems.length) {
      return finalizeCollectionItems(
        filterItemsToAllowedTokenIds(templateItems, mintedTokenIds),
        collection,
        burnedTokenMap
      );
    }

    if (evmContractAddress) {
      try {
        const liveItems = await fetchItemsFromContract(collection, apiConfig);
        if (Array.isArray(liveItems) && liveItems.length) {
          return finalizeCollectionItems(
            filterItemsToAllowedTokenIds(liveItems, mintedTokenIds),
            collection,
            burnedTokenMap
          );
        }
      } catch (error) {
        console.warn("Unable to fetch Rarible items for collection:", collection.id, error);
      }
    }

    if (collection.itemsPath) {
      try {
        const payload = await fetchJson(collection.itemsPath);
        if (Array.isArray(payload.items)) {
          return finalizeCollectionItems(
            filterItemsToAllowedTokenIds(payload.items, mintedTokenIds),
            collection,
            burnedTokenMap
          );
        }
      } catch (error) {
        console.warn("Unable to read cached item feed:", collection.itemsPath, error);
      }
    }

    return [];
  }

  async function init() {
    const collectionId = getCollectionIdFromUrl();
    if (!collectionId) {
      if (dom.title) dom.title.textContent = "Collection not specified";
      if (dom.summary) dom.summary.textContent = "Open this page from the Collections archive.";
      setStatus("Missing collection id in URL.", "error");
      return;
    }

    setStatus("Loading collection metadata...");

    let manifest;
    try {
      manifest = await fetchJson(MANIFEST_URL);
    } catch (error) {
      if (dom.title) dom.title.textContent = "Unable to load collection";
      if (dom.summary) dom.summary.textContent = "The collection manifest could not be loaded.";
      setStatus("Manifest request failed.", "error");
      console.error(error);
      return;
    }

    const collections = Array.isArray(manifest.collections) ? manifest.collections : [];
    const collection = collections.find((entry) => entry.id === collectionId);
    if (!collection) {
      if (dom.title) dom.title.textContent = "Unknown collection";
      if (dom.summary) dom.summary.textContent = `No collection found for id "${collectionId}".`;
      setStatus("Collection id not found in manifest.", "error");
      return;
    }

    const resolvedCollection = await resolveCollectionConfig(collection);
    renderCollectionHeader(resolvedCollection);
    const burnedTokenMap = await loadBurnedTokenMap();
    const collectionApiConfig = await fetchApiConfig(resolvedCollection);
    hydrateCollectionSales(resolvedCollection, collectionApiConfig).catch((error) => {
      console.warn("Unable to load sales stats:", resolvedCollection.id, error);
      setSalesStatus("Sales: Unavailable", "error");
    });
    setStatus("Loading gallery items...");

    try {
      const items = await loadItemsForCollection(resolvedCollection, burnedTokenMap, collectionApiConfig);
      state.items = (Array.isArray(items) ? items : []).map((item, index) => ({ ...item, __idx: index }));

      applyFilter();
      if (isEvmAddress(state.connectedWalletAddress) && isFoundationMintCollection(resolvedCollection)) {
        refreshOwnedItems().catch(() => {
          // Keep gallery usable even if ownership lookup fails.
        });
      }
      hydrateCollectionSales(resolvedCollection, collectionApiConfig, state.items.length, { skipNetwork: true }).catch(() => {
        // Keep previously rendered sales line if refresh fails.
      });
      setStatus("", "ready");
    } catch (error) {
      setStatus("Unable to load gallery items.", "error");
      const empty = document.createElement("p");
      empty.className = "gallery-empty";
      empty.textContent = "The gallery feed failed to load. Please try again in a moment.";
      dom.grid.replaceChildren(empty);
      console.error("Failed to load gallery items:", error);
    }

    if (dom.search) {
      dom.search.addEventListener("input", applyFilter, { passive: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
