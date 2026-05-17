#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const ROOT = process.cwd();
const JS_CHECK_FILES = [
  "collections-page.js",
  "collection-gallery.js",
  "collection-item.js"
];

const BASE_JSON_FILES = [
  "data/collections-manifest.json",
  "beta/manifold-studio.config.json",
  "beta/drops/index.json",
  "beta/drops/foundation-bloctopus.json",
  "beta/drops/foundation-chromacclivity.json",
  "beta/drops/claims/manifold-claims.template.json"
];

const REQUIRED_STATIC_ASSETS = [
  "favicon.ico",
  "images/ih0dl.eth.png"
];

function parseArgs(argv) {
  const args = {};
  for (const part of argv) {
    if (!part.startsWith("--")) continue;
    const raw = part.slice(2);
    const [key, ...rest] = raw.split("=");
    args[key] = rest.length ? rest.join("=") : "true";
  }
  return args;
}

function fail(message) {
  throw new Error(message);
}

function toAbs(relPath) {
  return path.resolve(ROOT, relPath);
}

function ensureFile(relPath) {
  const abs = toAbs(relPath);
  if (!fs.existsSync(abs)) {
    fail(`Missing required file: ${relPath}`);
  }
}

function ensureLocalAsset(relPath) {
  const directPath = String(relPath || "").trim();
  if (!directPath) return;
  if (fs.existsSync(toAbs(directPath))) return;

  const decodedPath = decodeURIComponent(directPath);
  if (decodedPath !== directPath && fs.existsSync(toAbs(decodedPath))) return;

  fail(`Missing required asset: ${relPath}`);
}

function runNodeCheck(relPath) {
  const result = spawnSync(process.execPath, ["--check", relPath], {
    cwd: ROOT,
    encoding: "utf8"
  });
  if (result.status !== 0) {
    fail(`node --check failed for ${relPath}\n${result.stderr || result.stdout || ""}`);
  }
}

function parseJsonFile(relPath) {
  ensureFile(relPath);
  const text = fs.readFileSync(toAbs(relPath), "utf8");
  try {
    return JSON.parse(text);
  } catch (error) {
    fail(`JSON parse failed for ${relPath}: ${error.message}`);
  }
}

function normalizeBase(url) {
  if (!url) return "";
  return String(url).trim().replace(/\/+$/, "");
}

function joinUrl(base, route) {
  const cleanBase = normalizeBase(base);
  const cleanRoute = String(route || "").startsWith("/") ? route : `/${route || ""}`;
  return `${cleanBase}${cleanRoute}`;
}

async function fetchWithTimeout(url, timeoutMs = 20000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      cache: "no-store"
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

async function assertRouteOk(label, url) {
  const response = await fetchWithTimeout(url, 20000);
  if (response.status >= 400) {
    fail(`${label} failed: ${url} -> HTTP ${response.status}`);
  }
}

async function ensureLocalServer(localBaseUrl) {
  const localRoutes = ["/index.html"];

  try {
    await assertRouteOk("Local warmup", joinUrl(localBaseUrl, localRoutes[0]));
    return async () => {};
  } catch {
    // Fall through and try launching local server.
  }

  const localUrl = new URL(localBaseUrl);
  const host = localUrl.hostname || "127.0.0.1";
  const port = localUrl.port || "4311";

  const child = spawn(process.execPath, ["local-server.js"], {
    cwd: ROOT,
    env: {
      ...process.env,
      HOST: host,
      PORT: port
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  let ready = false;
  let stderr = "";

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Timed out waiting for local-server.js"));
    }, 7000);

    child.stdout.on("data", (chunk) => {
      const text = String(chunk);
      if (text.includes("Local server running")) {
        ready = true;
        clearTimeout(timer);
        resolve();
      }
    });

    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });

    child.on("exit", (code) => {
      if (!ready) {
        clearTimeout(timer);
        reject(new Error(`local-server.js exited before ready (code ${code})\n${stderr}`));
      }
    });
  });

  return async () => {
    if (!child.killed) {
      child.kill("SIGTERM");
    }
  };
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const cid = (args.cid || process.env.IPFS_CID || "").trim();
  const ensBase = normalizeBase(args.ens || process.env.ENS_BASE_URL || "");
  const localBase = normalizeBase(args["local-base"] || process.env.LOCAL_BASE_URL || "http://127.0.0.1:4311");

  for (const file of JS_CHECK_FILES) {
    ensureFile(file);
    runNodeCheck(file);
  }

  const manifest = parseJsonFile("data/collections-manifest.json");
  for (const file of BASE_JSON_FILES.filter((entry) => entry !== "data/collections-manifest.json")) {
    parseJsonFile(file);
  }

  for (const asset of REQUIRED_STATIC_ASSETS) {
    ensureFile(asset);
  }

  const collectionList = Array.isArray(manifest?.collections) ? manifest.collections : [];
  for (const collection of collectionList) {
    const logoPath = typeof collection?.logoUrl === "string" ? collection.logoUrl.trim() : "";
    if (!logoPath) continue;
    if (/^[a-z]+:/i.test(logoPath) || logoPath.startsWith("//")) continue;
    ensureLocalAsset(logoPath);
  }

  if (!cid) {
    fail("Missing IPFS_CID. Run with --cid=<published CID> (or set IPFS_CID) for full publish gate.");
  }
  if (!ensBase) {
    fail("Missing ENS_BASE_URL. Run with --ens=https://<your-ens-mirror> (or set ENS_BASE_URL) for full publish gate.");
  }

  const smokeRoutes = [
    "/index.html",
    "/Collection/?id=chromacclivity",
    "/Collection/?id=bloctopus",
    "/Collection/?id=inner-demons",
    "/Collection/?id=cypher8",
    "/Collection/?id=trashpunks",
    "/NFT/?id=chromacclivity&token=1"
  ];

  const stopLocal = await ensureLocalServer(localBase);

  const environments = [
    { label: "localhost", base: localBase },
    { label: "ipfs.io", base: `https://ipfs.io/ipfs/${cid}` },
    { label: "dweb.link", base: `https://${cid}.ipfs.dweb.link` },
    { label: "ens", base: ensBase }
  ];

  try {
    for (const env of environments) {
      for (const route of smokeRoutes) {
        const url = joinUrl(env.base, route);
        await assertRouteOk(`${env.label} route`, url);
      }
    }
  } finally {
    await stopLocal();
  }

  console.log("publish-gate:ok");
}

run().catch((error) => {
  console.error(`publish-gate:failed\n${error.message}`);
  process.exit(1);
});
