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
  const DEFAULT_IMAGE = resolveSitePath("images/loading.gif");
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
  const ERC721_OWNER_OF_SELECTOR = "0x6352211e";
  const ERC721_TOKEN_URI_SELECTOR = "0xc87b56dd";
  const FOUNDATION_LATEST_TOKEN_ID_SELECTOR = "0x8c0e8349";
  const FOUNDATION_MAX_TOKEN_ID_SELECTOR = "0x91ba317a";
  const RPC_CALL_TIMEOUT_MS = 6000;

  const dom = {
    status: document.getElementById("item-status"),
    image: document.getElementById("item-image"),
    mediaWrap: document.querySelector(".item-media-wrap"),
    collection: document.getElementById("item-collection"),
    title: document.getElementById("item-title"),
    token: document.getElementById("item-token"),
    description: document.getElementById("item-description"),
    links: document.getElementById("item-links"),
    metaGrid: document.getElementById("item-meta-grid")
  };

  const apiConfigCache = new Map();
  const DESCRIPTION_COLLAPSE_THRESHOLD = 340;
  const DESCRIPTION_COLLAPSE_LINES = 6;
  const SUPERRARE_COLLECTION_IDS = new Set([
    "cypher8",
    "generis",
    "frame-by-frame",
    "octocore",
    "nfp"
  ]);

  function setStatus(message, tone) {
    if (!dom.status) return;
    const text = typeof message === "string" ? message.trim() : "";
    dom.status.hidden = !text;
    dom.status.textContent = text;
    dom.status.classList.remove("is-ready", "is-error");
    if (text && tone === "ready") dom.status.classList.add("is-ready");
    if (text && tone === "error") dom.status.classList.add("is-error");
  }

  function shouldCollapseDescription(text) {
    if (!text || typeof text !== "string") return false;
    const trimmed = text.trim();
    if (!trimmed) return false;
    if (trimmed.length >= DESCRIPTION_COLLAPSE_THRESHOLD) return true;
    const lines = trimmed.split(/\r?\n/).length;
    return lines > 4;
  }

  function getDescriptionToggleButton() {
    if (!dom.description || !dom.description.parentElement) return null;

    let button = dom.description.parentElement.querySelector(".description-toggle");
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "description-toggle";
      button.hidden = true;
      button.setAttribute("aria-controls", "item-description");
      dom.description.insertAdjacentElement("afterend", button);
    }

    return button;
  }

  function renderDescription(descriptionText) {
    if (!dom.description) return;

    const trimmed = typeof descriptionText === "string" ? descriptionText.trim() : "";
    dom.description.textContent = trimmed || "No description available.";
    dom.description.style.setProperty("--description-lines", String(DESCRIPTION_COLLAPSE_LINES));

    const toggle = getDescriptionToggleButton();
    if (!toggle) return;

    const collapsible = shouldCollapseDescription(trimmed);
    if (!collapsible) {
      dom.description.classList.remove("is-collapsed");
      toggle.hidden = true;
      toggle.textContent = "";
      toggle.setAttribute("aria-expanded", "false");
      toggle.onclick = null;
      return;
    }

    let expanded = false;
    dom.description.classList.add("is-collapsed");
    toggle.hidden = false;
    toggle.textContent = "Read more";
    toggle.setAttribute("aria-expanded", "false");
    toggle.onclick = () => {
      expanded = !expanded;
      dom.description.classList.toggle("is-collapsed", !expanded);
      toggle.textContent = expanded ? "Read less" : "Read more";
      toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
    };
  }

  function getParams() {
    const params = new URLSearchParams(window.location.search);
    const idxParam = params.get("idx");
    const parsedIdx = Number.parseInt(idxParam || "", 10);
    return {
      collectionId: params.get("id") || "",
      idx: Number.isInteger(parsedIdx) && parsedIdx >= 0 ? parsedIdx : -1,
      token: params.get("token") || ""
    };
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

  function isVideoAssetUrl(url) {
    if (!url || typeof url !== "string") return false;
    const clean = url.trim().split(/[?#]/)[0].toLowerCase();
    return clean.endsWith(".mp4") || clean.endsWith(".webm") || clean.endsWith(".ogg") || clean.endsWith(".mov");
  }

  function shouldUseRaribleApi(collection) {
    return !Boolean(collection?.disableRaribleApi);
  }

  function shouldUseFoundationContract(collection) {
    return Boolean(collection?.useFoundationContract);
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

  function buildGatewayCandidates(rawUrl) {
    const candidates = [];
    const pushIfMissing = (url) => {
      if (url && !candidates.includes(url)) {
        candidates.push(url);
      }
    };

    const raw = String(rawUrl || "").trim();
    if (!raw) return [];

    pushIfMissing(normalizeIpfsUrl(raw));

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

    return candidates;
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

  function pickAnimationUrl(meta) {
    if (!meta || typeof meta !== "object") return "";
    if (typeof meta.animation_url === "string" && meta.animation_url.trim()) {
      return meta.animation_url.trim();
    }
    if (typeof meta.animationUrl === "string" && meta.animationUrl.trim()) {
      return meta.animationUrl.trim();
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

  function getConfiguredMintedTokenIds(collection) {
    return normalizeTokenIdList(collection?.mintedTokenIds);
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

  function normalizeAttributeValue(value) {
    if (value === null || value === undefined) return "";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  function normalizeAttributes(meta) {
    const attrs = Array.isArray(meta?.attributes) ? meta.attributes : [];
    return attrs
      .map((entry, index) => {
        if (!entry || typeof entry !== "object") return null;
        const key =
          entry.key ||
          entry.trait_type ||
          entry.traitType ||
          entry.name ||
          `Attribute ${index + 1}`;
        const value = normalizeAttributeValue(entry.value);
        if (!key || !value) return null;
        return { key: String(key), value: String(value) };
      })
      .filter(Boolean);
  }

  async function fetchJson(url) {
    const endpoint = resolveSitePath(url);
    const response = await fetch(endpoint, { cache: "no-cache" });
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

  async function fetchImageFromOriginalMetaUri(uri) {
    if (!uri || typeof uri !== "string") return "";

    const endpointCandidates = buildGatewayCandidates(uri);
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

  function hasLocalFolderUrl(collection) {
    const folderUrl = collection?.folderUrl;
    if (!folderUrl || typeof folderUrl !== "string") return false;
    return !/^https?:\/\//i.test(folderUrl);
  }

  async function resolveCollectionConfig(collection) {
    const resolved = { ...collection };
    if (!hasLocalFolderUrl(collection)) return resolved;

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
      // Keep manifest value when local contract.json is missing.
    }

    return resolved;
  }

  async function fetchApiConfig(collection) {
    const configPath =
      typeof collection?.apiConfigPath === "string" ? collection.apiConfigPath.trim() : "";
    const config = {
      raribleApiKey: "",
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
      if (typeof apiPayload?.etherscanApiKey === "string") {
        config.etherscanApiKey = apiPayload.etherscanApiKey.trim();
      }
    } catch {
      // Use inline defaults when API config cannot be loaded.
    }

    apiConfigCache.set(configPath, config);
    return config;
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

  function encodeUint256Hex(value) {
    const tokenKey = normalizeTokenKey(value);
    if (!/^\d+$/.test(tokenKey)) return "";
    try {
      return BigInt(tokenKey).toString(16).padStart(64, "0");
    } catch {
      return "";
    }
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

      const image = normalizeIpfsUrl(rawImage);
      const rawAnimation = pickAnimationUrl(meta);
      const animation = normalizeIpfsUrl(rawAnimation);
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
    const metadataEndpoints = buildGatewayCandidates(metadataUrl);
    for (const endpoint of metadataEndpoints) {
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
    const rawAnimationValue = pickAnimationUrl(metadata);
    const rawAnimation = resolveMetadataRelativeUrl(rawAnimationValue, metadataSourceUrl);
    const overrideImage = resolveCollectionImageOverride(collection, tokenIdRaw);
    const image = normalizeIpfsUrl(rawImage);
    const animation = normalizeIpfsUrl(rawAnimation);
    const finalMedia = overrideImage || image || animation;
    if (!finalMedia) return null;

    const parsedToken = Number.parseInt(tokenIdRaw, 10);
    const tokenId = Number.isFinite(parsedToken) ? parsedToken : null;
    const name =
      typeof metadata.name === "string" && metadata.name.trim()
        ? metadata.name.trim()
        : `Token ${tokenIdRaw}`;

    return {
      tokenId,
      tokenIdRaw,
      name,
      description: typeof metadata.description === "string" ? metadata.description.trim() : "",
      image: finalMedia,
      rawImage: overrideImage || rawImage,
      animation,
      rawAnimation,
      mediaType: isVideoAssetUrl(finalMedia) ? "video" : "image",
      externalUrl: normalizeExternalUrl(
        resolveMetadataRelativeUrl(
          typeof metadata.external_url === "string" ? metadata.external_url.trim() :
            (typeof metadata.externalUrl === "string" ? metadata.externalUrl.trim() : ""),
          metadataSourceUrl
        )
      )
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

  async function loadItemsForCollection(collection, burnedTokenMap, preferredTokenRaw) {
    const apiConfig = await fetchApiConfig(collection);
    const preferredToken = normalizeTokenKey(preferredTokenRaw);
    const mintedTokenIds = await resolveMintedTokenIds(collection, apiConfig);
    if (preferredToken && mintedTokenIds.length && !mintedTokenIds.includes(preferredToken)) {
      return [];
    }

    const evmContractAddress = getEvmContractAddress(collection);
    const templateProbeToken = preferredToken || (mintedTokenIds[0] || "");
    const template = await resolveWorkingTokenUriTemplate(collection, templateProbeToken);
    const allowedTemplateTokenIds = mintedTokenIds.length ? mintedTokenIds : getTemplateTokenIds(collection);

    if (preferredToken && evmContractAddress) {
      try {
        const preferredItem = await fetchItemFromEtherscanProxyToken(collection, preferredToken, apiConfig);
        if (preferredItem) {
          const filteredSingle = finalizeCollectionItems(
            filterItemsToAllowedTokenIds([preferredItem], mintedTokenIds),
            collection,
            burnedTokenMap
          );
          if (filteredSingle.length) {
            return filteredSingle;
          }
        }
      } catch {
        // Continue with list-based fallbacks.
      }
    }

    if (template && !shouldCollapseEditions(collection)) {
      if (preferredToken) {
        const hasTemplateToken = !allowedTemplateTokenIds.length || allowedTemplateTokenIds.includes(preferredToken);
        if (hasTemplateToken) {
          const preferredItem = await fetchItemFromTokenUriTemplate(collection, template, preferredToken);
          if (preferredItem) {
            const filteredSingle = finalizeCollectionItems([preferredItem], collection, burnedTokenMap);
            if (filteredSingle.length) {
              return filteredSingle;
            }
          }
        }
      }
    }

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
      } catch {
        // Continue with template and API fallbacks.
      }
    }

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
      } catch {
        // Continue with cached fallback.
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
      } catch {
        // Continue with empty fallback.
      }
    }

    return [];
  }

  function extractTokenFromExternalUrl(url, contractAddress) {
    if (!url) return "";
    const escapedContract = contractAddress.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`${escapedContract}:([0-9]+)`, "i");
    const match = String(url).match(pattern);
    return match ? match[1] : "";
  }

  function resolveTokenString(item, collection, tokenFromQuery) {
    if (tokenFromQuery) return tokenFromQuery;
    if (item.tokenIdRaw !== null && item.tokenIdRaw !== undefined && item.tokenIdRaw !== "") {
      return String(item.tokenIdRaw);
    }
    if (item.tokenId !== null && item.tokenId !== undefined && item.tokenId !== "") {
      return String(item.tokenId);
    }
    const contractAddress = getEvmContractAddress(collection);
    if (!contractAddress) return "";
    return extractTokenFromExternalUrl(item.externalUrl || "", contractAddress);
  }

  async function fetchRaribleItemMetadata(collection, tokenString) {
    if (!shouldUseRaribleApi(collection)) return null;

    const contractAddress = getEvmContractAddress(collection);
    if (!contractAddress || !tokenString) return null;

    const itemId = `ETHEREUM:${contractAddress}:${tokenString}`;
    const endpoint = `https://api.rarible.org/v0.1/items/${itemId}`;

    const apiConfig = await fetchApiConfig(collection);
    const apiKey = apiConfig?.raribleApiKey || "";
    const headers = { Accept: "application/json" };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
      headers["X-API-KEY"] = apiKey;
    }

    try {
      const response = await fetch(endpoint, { headers });
      if (response.ok) {
        return response.json();
      }
    } catch {
      // Continue to Etherscan metadata fallback.
    }

    try {
      if (shouldUseFoundationContract(collection)) {
        const tokenUri = await fetchTokenUriFromOnchainRpc(contractAddress, tokenString, collection);
        if (tokenUri) {
          const metadata = await fetchMetadataFromTokenUri(tokenUri);
          if (metadata && metadata.meta && typeof metadata.meta === "object") {
            return { meta: metadata.meta };
          }
        }
      }
    } catch {
      // Continue to Etherscan metadata fallback.
    }

    const etherscanApiKey = apiConfig?.etherscanApiKey || "";
    if (!etherscanApiKey) return null;

    try {
      const tokenUri = await fetchTokenUriFromEtherscanProxy(contractAddress, tokenString, etherscanApiKey);
      if (!tokenUri) return null;
      const metadata = await fetchMetadataFromTokenUri(tokenUri);
      if (!metadata || !metadata.meta || typeof metadata.meta !== "object") return null;
      return { meta: metadata.meta };
    } catch {
      return null;
    }
  }

  function createMetaItem(key, value) {
    const row = document.createElement("article");
    row.className = "meta-item";

    const label = document.createElement("p");
    label.className = "meta-key";
    label.textContent = key;
    row.appendChild(label);

    const text = document.createElement("p");
    text.className = "meta-value";
    text.textContent = value;
    row.appendChild(text);
    return row;
  }

  function renderMetadataGrid(baseRows, attributes) {
    if (!dom.metaGrid) return;

    const fragment = document.createDocumentFragment();
    for (const row of baseRows) {
      fragment.appendChild(createMetaItem(row.key, row.value));
    }
    for (const attr of attributes) {
      fragment.appendChild(createMetaItem(attr.key, attr.value));
    }

    dom.metaGrid.replaceChildren(fragment);
  }

  function createLink(label, href, kind = "button-ghost") {
    const link = document.createElement("a");
    link.className = `button ${kind}`;
    link.href = href;
    if (/^https?:\/\//i.test(href)) {
      link.target = "_blank";
      link.rel = "noreferrer";
    }
    link.textContent = label;
    return link;
  }

  function shouldShowSuperRareLink(collection) {
    if (!collection || typeof collection !== "object") return false;
    const id = typeof collection.id === "string" ? collection.id.trim() : "";
    return Boolean(id) && SUPERRARE_COLLECTION_IDS.has(id);
  }

  function resolveSuperRareUrl(collection, item, tokenString) {
    if (!collection || typeof collection !== "object") return "";

    const contractAddress = getEvmContractAddress(collection);
    const token = typeof tokenString === "string" ? tokenString.trim() : "";
    if (contractAddress && token) {
      return `https://superrare.com/artwork/eth/${contractAddress}/${encodeURIComponent(token)}`;
    }

    if (Array.isArray(collection.links)) {
      for (const link of collection.links) {
        const label = typeof link?.label === "string" ? link.label.trim().toLowerCase() : "";
        const url = normalizeExternalUrl(link?.url || "");
        if (label.includes("superrare") && url) {
          return url;
        }
      }
    }

    const externalUrl = normalizeExternalUrl(item?.externalUrl || "");
    if (/https?:\/\/(?:www\.)?superrare\.(?:com|co)\//i.test(externalUrl)) {
      return externalUrl;
    }

    return "https://superrare.com/ih0dl";
  }

  function renderLinks(collection, item, tokenString) {
    if (!dom.links) return;

    const fragment = document.createDocumentFragment();
    const usedUrls = new Set();
    const appendLink = (label, href, kind = "button-ghost") => {
      const url = normalizeExternalUrl(href || "");
      if (!url || usedUrls.has(url)) return;
      usedUrls.add(url);
      fragment.appendChild(createLink(label, url, kind));
    };

    fragment.appendChild(
      createLink(
        "Back to Gallery",
        resolveSitePath(`Collection/?id=${encodeURIComponent(collection.id)}`),
        "button-secondary"
      )
    );

    const contractAddress = getEvmContractAddress(collection);
    const contractAddressForUrl = contractAddress ? contractAddress.toLowerCase() : "";
    const hidePlatformLinks = Boolean(collection?.hidePlatformLinks);
    if (!hidePlatformLinks && contractAddressForUrl && tokenString) {
      appendLink("Rarible", `https://og.rarible.com/token/${contractAddressForUrl}:${tokenString}`);
      appendLink("OpenSea", `https://opensea.io/assets/ethereum/${contractAddressForUrl}/${tokenString}`);

      if (shouldShowSuperRareLink(collection)) {
        appendLink("SuperRare", resolveSuperRareUrl(collection, item, tokenString));
      }

      appendLink("Manifold", `https://gallery.manifold.xyz/${contractAddressForUrl}/${tokenString}`);
      appendLink("Etherscan", `https://etherscan.io/token/${contractAddressForUrl}?a=${tokenString}`);
    }

    const externalUrl = normalizeExternalUrl(item.externalUrl || "");
    if (externalUrl) {
      appendLink("Original Link", externalUrl);
    }

    dom.links.replaceChildren(fragment);
  }

  function renderMedia(name, item, meta, collection) {
    const metaImage = pickRaribleImage(meta);
    const metaAnimation = pickAnimationUrl(meta);

    let primaryRaw = "";
    if (Boolean(collection?.preferItemImage)) {
      primaryRaw = item.rawImage || item.image || "";
    }
    if (!primaryRaw) {
      primaryRaw = metaImage;
    }
    if (!primaryRaw) {
      primaryRaw = item.rawImage || item.image || metaAnimation || item.rawAnimation || item.animation || "";
    }

    const fallbackRaw = metaAnimation || item.rawAnimation || item.animation || "";
    const candidates = [
      ...buildGatewayCandidates(primaryRaw),
      ...buildGatewayCandidates(fallbackRaw)
    ];

    const sourceList = [];
    for (const candidate of candidates) {
      if (candidate && !sourceList.includes(candidate)) {
        sourceList.push(candidate);
      }
    }
    if (!sourceList.length) {
      sourceList.push(DEFAULT_IMAGE);
    }

    const isVideo =
      item?.mediaType === "video" ||
      isVideoAssetUrl(sourceList[0]) ||
      isVideoAssetUrl(fallbackRaw);

    const nextSource = (element) => {
      const nextIndex = Number.parseInt(element.dataset.srcIndex || "0", 10) + 1;
      if (nextIndex < sourceList.length) {
        element.dataset.srcIndex = String(nextIndex);
        element.src = sourceList[nextIndex];
        if (typeof element.load === "function") {
          element.load();
        }
        return true;
      }
      return false;
    };

    if (!dom.mediaWrap) {
      if (dom.image) {
        dom.image.src = sourceList[0];
        dom.image.alt = name;
        dom.image.onerror = () => {
          if (!nextSource(dom.image)) {
            dom.image.src = DEFAULT_IMAGE;
          }
        };
      }
      return;
    }

    if (isVideo) {
      const video = document.createElement("video");
      video.autoplay = true;
      video.loop = true;
      video.muted = true;
      video.controls = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.dataset.srcIndex = "0";
      video.src = sourceList[0];
      video.setAttribute("aria-label", name || "Artwork video");
      video.onloadeddata = () => {
        video.play().catch(() => {
          // Autoplay can be blocked by the browser.
        });
      };
      video.onerror = () => {
        if (!nextSource(video)) {
          const fallback = document.createElement("img");
          fallback.src = DEFAULT_IMAGE;
          fallback.alt = name || "Artwork";
          fallback.loading = "eager";
          fallback.decoding = "async";
          dom.mediaWrap.replaceChildren(fallback);
        }
      };
      dom.mediaWrap.replaceChildren(video);
      return;
    }

    const image = document.createElement("img");
    image.src = sourceList[0];
    image.alt = name || "Artwork";
    image.loading = "eager";
    image.decoding = "async";
    image.onerror = () => {
      if (!nextSource(image) && image.src !== DEFAULT_IMAGE) {
        image.src = DEFAULT_IMAGE;
      }
    };
    dom.mediaWrap.replaceChildren(image);
  }

  function renderItem(collection, item, tokenString, enrichedMeta) {
    const meta = enrichedMeta?.meta || {};
    const attributes = normalizeAttributes(meta);

    const name = (meta.name || item.name || "Untitled").trim();
    const description = (meta.description || item.description || "").trim();

    if (dom.title) {
      dom.title.textContent = name;
      document.title = `${name} | ${collection.name} | iH0DL`;
    }
    if (dom.collection) {
      dom.collection.textContent = `${collection.name} | ${collection.platform || "Collection"}`;
    }
    renderMedia(name, item, meta, collection);
    renderDescription(description);

    if (dom.token) {
      const contractAddress = collection.contractAddress || "Not listed";
      if (Number.isInteger(item.editionCount) && item.editionCount > 1) {
        dom.token.innerHTML = `Editions: <code>${item.editionCount}</code> | Contract: <code>${contractAddress}</code>`;
      } else {
        const tokenLabel = tokenString || "Unknown";
        dom.token.innerHTML = `Token: <code>${tokenLabel}</code> | Contract: <code>${contractAddress}</code>`;
      }
    }

    renderLinks(collection, item, tokenString);

    const baseRows = [
      { key: "Collection", value: collection.name || "Unknown" },
      { key: "Platform", value: collection.platform || "Collection" },
      { key: "Contract", value: collection.contractAddress || "Not listed" }
    ];
    if (Number.isInteger(item.editionCount) && item.editionCount > 1) {
      baseRows.push({ key: "Editions", value: String(item.editionCount) });
    } else {
      baseRows.push({ key: "Token", value: tokenString || "Unknown" });
    }
    renderMetadataGrid(baseRows, attributes);
  }

  function selectItemByParams(items, idx, tokenFromQuery) {
    if (tokenFromQuery) {
      const tokenKey = normalizeTokenKey(tokenFromQuery);
      const matched = items.find((item) => getItemTokenKey(item) === tokenKey);
      if (matched) return matched;
      return null;
    }

    if (Number.isInteger(idx) && idx >= 0 && idx < items.length) {
      return items[idx];
    }

    return items[0] || null;
  }

  async function init() {
    const params = getParams();
    if (!params.collectionId) {
      setStatus("Missing collection id.", "error");
      if (dom.title) dom.title.textContent = "Artwork not found";
      return;
    }

    setStatus("Loading collection...");

    let manifest;
    try {
      manifest = await fetchJson(MANIFEST_URL);
    } catch (error) {
      setStatus("Failed to load collection manifest.", "error");
      console.error(error);
      return;
    }

    const collections = Array.isArray(manifest.collections) ? manifest.collections : [];
    const collection = collections.find((entry) => entry.id === params.collectionId);
    if (!collection) {
      setStatus("Collection not found.", "error");
      if (dom.title) dom.title.textContent = "Unknown collection";
      return;
    }

    const resolvedCollection = await resolveCollectionConfig(collection);
    const burnedTokenMap = await loadBurnedTokenMap();

    setStatus("Loading artwork list...");
    const items = await loadItemsForCollection(resolvedCollection, burnedTokenMap, params.token);
    if (!items.length) {
      setStatus("No artworks available for this collection.", "error");
      if (dom.title) dom.title.textContent = "No artwork found";
      return;
    }

    const selectedItem = selectItemByParams(items, params.idx, params.token);
    if (!selectedItem) {
      setStatus("Unable to resolve the selected artwork.", "error");
      return;
    }

    const tokenString = resolveTokenString(selectedItem, resolvedCollection, params.token);
    setStatus("Loading metadata...");
    const enriched = await fetchRaribleItemMetadata(resolvedCollection, tokenString);
    renderItem(resolvedCollection, selectedItem, tokenString, enriched);
    setStatus("", "ready");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
