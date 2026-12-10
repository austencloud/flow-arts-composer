// One cold visit at phone speed: every request with when it started, finished
// and its size, plus the app's boot marks. Run on d2 (scripts/startup-measure.ps1).
//   node scripts/startup-waterfall.mjs <url> [android-mid|android-low|phone-fast] [port]
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const url = process.argv[2];
const prof = process.argv[3] ?? "android-mid";
const port = Number(process.argv[4] ?? 9421);
const CPU = { "android-mid": 4, "android-low": 6, "phone-fast": 1.5 }[prof];
const NET = { offline: false, latency: 150, downloadThroughput: 9_000_000 / 8, uploadThroughput: 1_500_000 / 8 };
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), "otis-wf-"));
const proc = spawn(chrome, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, "--no-first-run", "--disable-extensions", "--ignore-certificate-errors", "about:blank"], { stdio: "ignore", windowsHide: true });
let ws;
for (let i = 0; i < 50; i++) { try { const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); ws = new WebSocket(v.webSocketDebuggerUrl); break; } catch { await sleep(200); } }
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 1; const pending = new Map(); const reqs = new Map(); let t0 = 0;
ws.addEventListener("message", (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result); return; }
  const P = msg.params;
  if (msg.method === "Network.requestWillBeSent") { if (!t0) t0 = P.timestamp; reqs.set(P.requestId, { url: P.request.url, start: P.timestamp, type: P.type, initiator: P.initiator?.type }); }
  if (msg.method === "Network.loadingFinished") { const r = reqs.get(P.requestId); if (r) { r.end = P.timestamp; r.bytes = P.encodedDataLength; } }
  if (msg.method === "Network.loadingFailed") { const r = reqs.get(P.requestId); if (r) { r.end = P.timestamp; r.failed = P.errorText; } }
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const i = id++; pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const { browserContextId } = await send("Target.createBrowserContext", { disposeOnDetach: true });
const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
const { sessionId: sid } = await send("Target.attachToTarget", { targetId, flatten: true });
await send("Network.enable", {}, sid); await send("Page.enable", {}, sid);
await send("Network.setCookie", { name: "tka_agent_browser", value: "1", domain: new URL(url).hostname, path: "/", secure: url.startsWith("https") }, sid);
await send("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2.625, mobile: true }, sid);
await send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36", platform: "Android" }, sid);
await send("Emulation.setCPUThrottlingRate", { rate: CPU }, sid);
await send("Network.emulateNetworkConditions", NET, sid);
if (process.env.PROFILE_OUT) {
  // A processor profile of the whole visit (read with scripts/startup-profile-report.mjs).
  await send("Profiler.enable", {}, sid);
  await send("Profiler.setSamplingInterval", { interval: 500 }, sid);
  await send("Profiler.start", {}, sid);
}
await send("Page.navigate", { url }, sid);
const waitMs = Number(process.env.WAIT_MS ?? 30000);
// Chrome can stop answering under heavy throttling; never let a visit hang the job.
const timeLimit = (p, ms) => Promise.race([p, sleep(ms).then(() => { throw new Error("timeout"); })]);
setTimeout(() => { console.log("WATCHDOG: visit did not finish"); proc.kill(); process.exit(2); }, waitMs + 60000).unref();
if (process.env.SHOTS_DIR) {
  // A picture every SHOTS_MS (default 500 ms): what the visitor sees.
  const { writeFileSync, mkdirSync } = await import("node:fs");
  mkdirSync(process.env.SHOTS_DIR, { recursive: true });
  const every = Number(process.env.SHOTS_MS ?? 500);
  const t0 = Date.now();
  for (let k = 1; k * every <= waitMs; k++) {
    await sleep(Math.max(0, k * every - (Date.now() - t0)));
    try {
      const { data } = await timeLimit(send("Page.captureScreenshot", { format: "jpeg", quality: 60 }, sid), 4000);
      writeFileSync(join(process.env.SHOTS_DIR, `shot-${String(k * every).padStart(5, "0")}.jpg`), Buffer.from(data, "base64"));
    } catch {}
  }
} else {
  await sleep(waitMs);
}
if (process.env.PROFILE_OUT) {
  const { writeFileSync } = await import("node:fs");
  const { profile } = await timeLimit(send("Profiler.stop", {}, sid), 30000);
  writeFileSync(process.env.PROFILE_OUT, JSON.stringify(profile));
}
const st = await timeLimit(send("Runtime.evaluate", { returnByValue: true, expression: `JSON.stringify({marks: performance.getEntriesByType("mark").map(m => [m.name, Math.round(m.startTime)]), longtasks: 0})` }, sid), 20000);
const out = [...reqs.values()].filter((r) => r.end).map((r) => ({ s: +((r.start - t0)).toFixed(2), e: +((r.end - t0)).toFixed(2), kb: Math.round((r.bytes ?? 0) / 1024), type: r.type, u: r.url.replace(/^https?:\/\/[^/]+/, "").slice(0, 90), f: r.failed }));
out.sort((a, b) => a.e - b.e);
for (const r of out) console.log(`${r.s.toFixed(2).padStart(6)} ${r.e.toFixed(2).padStart(6)} ${String(r.kb).padStart(5)}KB ${(r.type ?? "").padEnd(10)} ${r.u}${r.f ? " FAIL " + r.f : ""}`);
console.log("MARKS", JSON.stringify(JSON.parse(st.result.value).marks));
// The boot bar's own fill over time (app.html's __tkaBootBar probe): ms, % shown.
const bar = await timeLimit(send("Runtime.evaluate", { returnByValue: true, expression: `JSON.stringify((window.__tkaBootBar?.samples ?? []).map(s => [s.t, s.pct]))` }, sid), 20000).catch(() => null);
if (bar?.result?.value) console.log("BAR", bar.result.value);
ws.close(); proc.kill();
