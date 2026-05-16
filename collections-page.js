(() => {
  const MANIFEST_URL = "data/collections-manifest.json";
  const GALLERY_URL = "Collection/";
  const DEFAULT_API_CONFIG_PATH = "Collections/NFP/api.json";
  const SALES_CACHE_KEY = "ih0dl.sales.cache.v1";
  const SALES_CACHE_TTL_MS = 1000 * 60 * 60 * 6;
  const SALES_PAGE_SIZE = 100;
  const SALES_MAX_PAGES = 25;
  const SALES_CONCURRENCY = 3;
  const WETH_CONTRACT = "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2";
  const YEAR_ORDER = ["Recent Highlights", "2026", "2025", "2024", "2023", "2022", "2021", "2020"];

  const apiConfigCache = new Map();

  function getYearRank(year) {
    const idx = YEAR_ORDER.indexOf(year);
    return idx === -1 ? YEAR_ORDER.length + 1 : idx;
  }

  function formatItemCount(itemCount) {
    if (!Number.isFinite(itemCount) || itemCount <= 0) {
      return "Dynamic feed";
    }
    return itemCount === 1 ? "1 piece" : `${itemCount} pieces`;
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

  function formatContractAddress(contractAddress) {
    if (!contractAddress || typeof contractAddress !== "string") {
      return "Not listed";
    }
    return contractAddress.trim() || "Not listed";
  }

  function formatEth(value) {
    const number = Number.parseFloat(value || 0);
    if (!Number.isFinite(number) || number <= 0) return "0";
    if (number >= 1) return number.toFixed(3).replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
    return number.toFixed(5).replace(/0+$/, "").replace(/\.$/, "");
  }

  function formatUsd(value) {
    const number = Number.parseFloat(value || 0);
    if (!Number.isFinite(number) || number <= 0) return "$0";
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0
    }).format(number);
  }

  function formatSalesLabel(stats) {
    if (!stats || !Number.isFinite(stats.salesCount)) {
      return "Sales: Unavailable";
    }

    const countLabel = `Sales: ${stats.salesCount}`;
    if (stats.salesCount <= 0) return countLabel;

    if (Number.isFinite(stats.volumeEth) && stats.volumeEth > 0) {
      return `${countLabel} | Vol: Ξ${formatEth(stats.volumeEth)}`;
    }

    if (Number.isFinite(stats.volumeUsd) && stats.volumeUsd > 0) {
      return `${countLabel} | Vol: ${formatUsd(stats.volumeUsd)}`;
    }

    return countLabel;
  }

  function createCollectionCard(collection) {
    const anchor = document.createElement("a");
    anchor.className = "collection-item collection-card";
    anchor.href = `${GALLERY_URL}?id=${encodeURIComponent(collection.id)}`;
    anchor.setAttribute("aria-label", `Open ${collection.name} gallery`);
    anchor.dataset.collectionId = collection.id || "";

    const media = document.createElement("span");
    media.className = "collection-logo-wrap";

    const logo = document.createElement("img");
    logo.className = "collection-logo";
    logo.loading = "lazy";
    logo.decoding = "async";
    logo.fetchPriority = "low";
    logo.width = 900;
    logo.height = 900;
    logo.src = collection.logoUrl || "images/loading.gif";
    logo.alt = `${collection.name} logo`;
    logo.onerror = () => {
      logo.src = "images/loading.gif";
    };
    media.appendChild(logo);

    const content = document.createElement("span");
    content.className = "collection-card-content";

    const year = document.createElement("p");
    year.className = "eyebrow collection-year";
    year.textContent = collection.year || "Archive";
    content.appendChild(year);

    const platform = document.createElement("span");
    platform.className = "platform";
    platform.textContent = collection.platform || "Collection";
    content.appendChild(platform);

    const title = document.createElement("strong");
    title.textContent = collection.name || "Untitled Collection";
    content.appendChild(title);

    const summary = document.createElement("p");
    summary.textContent = collection.summary || "Collection archive.";
    content.appendChild(summary);

    const contract = document.createElement("p");
    contract.className = "contract-line";
    contract.textContent = "Contract: ";

    const contractCode = document.createElement("code");
    contractCode.textContent = formatContractAddress(collection.contractAddress);
    contract.appendChild(contractCode);
    content.appendChild(contract);

    const meta = document.createElement("span");
    meta.className = "collection-meta";
    meta.textContent = formatItemCount(collection.itemCount);
    content.appendChild(meta);

    anchor.appendChild(media);
    anchor.appendChild(content);

    return anchor;
  }

  function renderCollections(collections) {
    const groupsRoot = document.getElementById("collections-groups");
    if (!groupsRoot) return [];

    const ordered = collections
      .slice()
      .sort((a, b) => {
        const rankA = getYearRank(a.year || "Archive");
        const rankB = getYearRank(b.year || "Archive");
        if (rankA !== rankB) return rankA - rankB;
        return a.name.localeCompare(b.name);
      });

    const feed = document.createElement("div");
    feed.className = "collection-feed";
    for (const item of ordered) {
      feed.appendChild(createCollectionCard(item));
    }

    groupsRoot.replaceChildren(feed);
    return ordered;
  }

  function setSalesText(collectionId, text) {
    if (!collectionId) return;
    const node = document.querySelector(`[data-collection-id="${collectionId}"] .collection-sales`);
    if (!node) return;
    node.textContent = text;
  }

  async function fetchJson(url, options) {
    const response = await fetch(url, options);
    if (!response.ok) {
      throw new Error(`Request failed (${response.status}) for ${url}`);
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

  async function fetchApiConfig(path) {
    const configPath = typeof path === "string" ? path.trim() : "";
    if (!configPath) {
      return { raribleApiKey: "" };
    }

    if (apiConfigCache.has(configPath)) {
      return apiConfigCache.get(configPath);
    }

    let config = { raribleApiKey: "" };
    try {
      const payload = await fetchJson(configPath, { cache: "no-cache" });
      if (typeof payload?.raribleApiKey === "string") {
        config = { raribleApiKey: payload.raribleApiKey.trim() };
      }
    } catch {
      config = { raribleApiKey: "" };
    }

    apiConfigCache.set(configPath, config);
    return config;
  }

  async function resolveRaribleApiKey(collections) {
    const pathSet = new Set([DEFAULT_API_CONFIG_PATH]);
    for (const collection of collections) {
      if (collection && typeof collection.apiConfigPath === "string" && collection.apiConfigPath.trim()) {
        pathSet.add(collection.apiConfigPath.trim());
      }
    }

    for (const path of pathSet) {
      const config = await fetchApiConfig(path);
      if (config.raribleApiKey) {
        return config.raribleApiKey;
      }
    }

    return "";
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
      volumeEth: Number.parseFloat(entry.volumeEth || 0),
      volumeUsd: Number.parseFloat(entry.volumeUsd || 0)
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

  function parseNumber(value) {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  async function fetchSalesStatsForContract(contractAddress, raribleApiKey) {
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
      if (cursor) {
        params.set("cursor", cursor);
      }

      const endpoint = `https://api.rarible.org/v0.1/activities/byCollection?${params.toString()}`;
      const payload = await fetchJson(endpoint, { headers });
      const activities = Array.isArray(payload?.activities) ? payload.activities : [];

      if (!activities.length) {
        break;
      }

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

      if (!nextCursor) {
        break;
      }

      cursor = nextCursor;
    }

    return { salesCount, volumeEth, volumeUsd };
  }

  async function hydrateSalesStats(collections, statusNode) {
    const byContract = new Map();
    for (const collection of collections) {
      const address = getEvmContractAddress(collection);
      if (!address) {
        setSalesText(collection.id, "Sales: N/A");
        continue;
      }

      const key = normalizeAddress(address);
      if (!byContract.has(key)) {
        byContract.set(key, {
          contractAddress: address,
          collectionIds: [collection.id]
        });
      } else {
        byContract.get(key).collectionIds.push(collection.id);
      }
    }

    if (!byContract.size) return;

    const cachePayload = readSalesCache();
    const pending = [];

    for (const entry of byContract.values()) {
      const cached = getCachedSales(cachePayload, entry.contractAddress);
      if (cached) {
        const label = formatSalesLabel(cached);
        for (const id of entry.collectionIds) {
          setSalesText(id, label);
        }
      } else {
        for (const id of entry.collectionIds) {
          setSalesText(id, "Sales: Loading...");
        }
        pending.push(entry);
      }
    }

    if (!pending.length) return;

    const raribleApiKey = await resolveRaribleApiKey(collections);
    if (!raribleApiKey) {
      for (const entry of pending) {
        for (const id of entry.collectionIds) {
          setSalesText(id, "Sales: Unavailable");
        }
      }
      return;
    }

    await mapWithConcurrency(pending, SALES_CONCURRENCY, async (entry) => {
      try {
        const stats = await fetchSalesStatsForContract(entry.contractAddress, raribleApiKey);
        const label = formatSalesLabel(stats);
        for (const id of entry.collectionIds) {
          setSalesText(id, label);
        }
        setCachedSales(cachePayload, entry.contractAddress, stats);
      } catch {
        for (const id of entry.collectionIds) {
          setSalesText(id, "Sales: Unavailable");
        }
      }
    });

    writeSalesCache(cachePayload);

    if (statusNode) {
      statusNode.textContent = "";
      statusNode.classList.remove("is-ready", "is-error");
      statusNode.hidden = true;
    }
  }

  async function init() {
    const status = document.getElementById("collection-status");
    try {
      const response = await fetch(MANIFEST_URL, { cache: "no-cache" });
      if (!response.ok) {
        throw new Error(`Manifest request failed with status ${response.status}`);
      }

      const payload = await response.json();
      const collections = Array.isArray(payload.collections) ? payload.collections : [];

      if (!collections.length) {
        if (status) {
          status.textContent = "No collections found in the manifest.";
          status.classList.add("is-error");
        }
        return;
      }

      renderCollections(collections);

      if (status) {
        status.textContent = "";
        status.classList.remove("is-ready", "is-error");
        status.hidden = true;
      }

    } catch (error) {
      if (status) {
        status.textContent = "Unable to load collections right now.";
        status.classList.add("is-error");
      }
      console.error("Failed to initialize collections page:", error);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
