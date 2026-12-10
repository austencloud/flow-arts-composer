// HTTP/2 relay in front of `wrangler pages dev` for start-speed timing.
// Production serves over HTTP/2, so hundreds of small chunks share one
// connection; the local server speaks HTTP/1.1, where a browser opens six
// connections and each chunk waits its turn, which made a local first visit
// three times slower than the live site and hid what a chunk change does.
// Responses are cached in memory after the first request, so a warm-up visit
// makes the timed visits measure the browser, not the local worker.
//   node scripts/startup-h2-relay.mjs <listenPort> <upstreamPort> <certDir> [staticDir]
import http2 from "node:http2";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
const [listen = "4200", upstream = "4199", certDir = ".cert", staticDir = ".svelte-kit/cloudflare"] = process.argv.slice(2);
const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".csv": "text/csv", ".wasm": "application/wasm", ".txt": "text/plain", ".ico": "image/x-icon", ".avif": "image/avif" };
// Built files come straight from disk; only pages go to the worker, which
// fell over under hundreds of chunk requests in a row.
function fromDisk(url) {
  let rel;
  try { rel = decodeURIComponent(url.split("?")[0]); } catch { return null; }
  if (rel.endsWith("/")) return null;
  const root = path.resolve(staticDir);
  const file = path.resolve(root, "." + rel);
  if (!file.startsWith(root + path.sep)) return null;
  try { if (!fs.statSync(file).isFile()) return null; } catch { return null; }
  const ext = path.extname(file).toLowerCase();
  if (!TYPES[ext]) return null;
  return { status: 200, headers: { "content-type": TYPES[ext], "cache-control": "no-store" }, raw: fs.readFileSync(file) };
}
const cache = new Map();
const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "content-length", "content-encoding"]);

const server = http2.createSecureServer({
  cert: fs.readFileSync(path.join(certDir, "dev-cert.pem")),
  key: fs.readFileSync(path.join(certDir, "dev-key.pem")),
  allowHTTP1: true,
});
server.on("request", async (req, res) => {
  const url = req.url;
  try {
    let hit = req.method === "GET" ? cache.get(url) : undefined;
    if (!hit && req.method === "GET") {
      const disk = fromDisk(url);
      if (disk) {
        let raw = disk.raw;
        if (/javascript|css|json|svg|text|csv/.test(disk.headers["content-type"]) && raw.length > 1024) {
          raw = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } });
          disk.headers["content-encoding"] = "br";
        }
        hit = { status: 200, headers: disk.headers, body: raw };
        cache.set(url, hit);
      }
    }
    if (!hit) {
      const body = req.method === "GET" || req.method === "HEAD" ? undefined : await new Promise((r) => { const parts = []; req.on("data", (d) => parts.push(d)); req.on("end", () => r(Buffer.concat(parts))); });
      const headers = {};
      for (const [k, v] of Object.entries(req.headers)) if (!k.startsWith(":") && k !== "host" && k !== "accept-encoding") headers[k] = v;
      const up = await fetch(`https://127.0.0.1:${upstream}${url}`, { method: req.method, headers, body, redirect: "manual" });
      const out = {};
      up.headers.forEach((v, k) => { if (!HOP.has(k)) out[k] = v; });
      let raw = Buffer.from(await up.arrayBuffer());
      // Brotli like the live site, so the throttled network counts the
      // bytes a phone really downloads.
      if (/javascript|css|html|json|svg|text|csv/.test(out["content-type"] ?? "") && raw.length > 1024) {
        raw = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } });
        out["content-encoding"] = "br";
      }
      hit = { status: up.status, headers: out, body: raw };
      if (req.method === "GET" && up.status === 200) cache.set(url, hit);
    }
    res.writeHead(hit.status, hit.headers);
    res.end(hit.body);
  } catch (e) {
    res.writeHead(502);
    res.end(String(e));
  }
});
server.listen(Number(listen), "127.0.0.1", () => console.log(`relay ${listen} -> ${upstream}`));
