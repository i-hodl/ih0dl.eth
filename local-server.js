#!/usr/bin/env node

const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const ROOT = process.cwd();
const PORT = Number.parseInt(process.env.PORT || "4173", 10);
const HOST = process.env.HOST || "127.0.0.1";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8"
};

function safePathFromRequest(requestUrl) {
  const parsed = new URL(requestUrl, "http://localhost");
  const decodedPath = decodeURIComponent(parsed.pathname);
  const cleaned = path.normalize(decodedPath).replace(/^(\.\.[/\\])+/, "");
  const relative = cleaned === "/" ? "index.html" : cleaned.replace(/^[/\\]+/, "");
  const abs = path.resolve(ROOT, relative);

  if (!abs.startsWith(ROOT)) {
    return null;
  }

  return abs;
}

function send(res, status, headers, body) {
  res.writeHead(status, {
    "Cache-Control": "no-store",
    ...headers
  });
  res.end(body);
}

function sendFile(res, filePath) {
  fs.stat(filePath, (statErr, stats) => {
    if (statErr) {
      send(res, 404, { "Content-Type": "text/plain; charset=utf-8" }, "Not found");
      return;
    }

    const finalPath = stats.isDirectory() ? path.join(filePath, "index.html") : filePath;
    fs.readFile(finalPath, (readErr, data) => {
      if (readErr) {
        send(res, 404, { "Content-Type": "text/plain; charset=utf-8" }, "Not found");
        return;
      }

      const ext = path.extname(finalPath).toLowerCase();
      const type = MIME_TYPES[ext] || "application/octet-stream";
      send(res, 200, { "Content-Type": type }, data);
    });
  });
}

const server = http.createServer((req, res) => {
  const method = req.method || "GET";
  if (method !== "GET" && method !== "HEAD") {
    send(res, 405, { "Content-Type": "text/plain; charset=utf-8" }, "Method not allowed");
    return;
  }

  const targetPath = safePathFromRequest(req.url || "/");
  if (!targetPath) {
    send(res, 400, { "Content-Type": "text/plain; charset=utf-8" }, "Bad request");
    return;
  }

  sendFile(res, targetPath);
});

server.listen(PORT, HOST, () => {
  console.log(`Local server running at http://${HOST}:${PORT}`);
  console.log(`Serving: ${ROOT}`);
});
