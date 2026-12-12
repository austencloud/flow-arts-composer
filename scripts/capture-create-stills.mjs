// Captures the stills Create's board shows on a first visit
// (docs/superpowers/specs/2026-12-09-create-stills-design.md). For each board
// with stills (Assemble on the top card, as on a first visit, and Construct
// there, for someone who used it last) and each reference window: a fresh visit to /create on a served build, with motion
// reduced so no turn starts, and once every scene has drawn its finished
// picture, each card's preview box on a transparent page. A box whose picture
// holds a word (Generate's labelled button) is captured once per language.
// Writes static/images/create-stills/*.webp and the manifest beside the
// scenes, with the look the board drew and a hash of the scene sources.
// Run on d2 against a served build (scripts/create-stills-d2.ps1 serves one):
//   node scripts/capture-create-stills.mjs https://127.0.0.1:4200
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const SCENES_DIR = "src/lib/features/create/shared/components/method-previews";
export const MANIFEST_PATH = `${SCENES_DIR}/method-preview-stills.json`;
export const STILLS_DIR = "static/images/create-stills";

/**
 * The scene sources the stills are captured from: every file beside the
 * scenes except the stills' own. Line endings do not count, so a checkout's
 * conversion never reads as a change.
 */
export function stillsSourceHash(root = ROOT) {
  const dir = join(root, SCENES_DIR);
  const files = readdirSync(dir)
    .filter((name) => !name.startsWith("method-preview-stills."))
    .sort();
  const hash = createHash("sha256");
  for (const name of files) {
    hash.update(`${name}\n`);
    hash.update(readFileSync(join(dir, name), "utf8").replace(/\r\n/g, "\n"));
    hash.update("\n");
  }
  return hash.digest("hex").slice(0, 16);
}

/** The top cards whose boards get stills: the first visit's, and Construct's. */
const TOPS = ["assemble", "construct"];
/** What the app saves once a method has been used (navigation-state.svelte.ts). */
const usedLast = (method) => ({ "tka-current-create-mode": method, "tka-module-last-tabs": JSON.stringify({ create: method }) });
/** Phone windows (CSS px) the stills cover: common widths, heights in steps. */
const PHONE_WIDTHS = [360, 375, 393, 412, 430];
const PHONE_HEIGHTS = [620, 680, 740, 800, 860, 920];
const DESKTOP = [
  [1280, 720],
  [1366, 768],
  [1440, 900],
  [1536, 864],
  [1920, 1080],
];
/** Languages with a picture of their own where a box holds a word. Arabic reads right to left and gets no stills. */
const LOCALES = ["en", "de", "es", "fr", "it", "ja", "ko", "pt", "ru", "zh", "zh-Hant"];

function references() {
  const list = [];
  for (const width of PHONE_WIDTHS) {
    for (const height of PHONE_HEIGHTS) list.push({ width, height, mobile: true });
  }
  // Thin lines draw dimmer on a screen with one device pixel per CSS pixel
  // than a double-density picture shrunk onto it, so desktops get both.
  for (const [width, height] of DESKTOP) {
    for (const dpr of [1, 2]) list.push({ width, height, mobile: false, dpr });
  }
  if (process.env.REFS) {
    const only = new Set(process.env.REFS.split(","));
    return list.filter((ref) => only.has(`${ref.width}x${ref.height}`));
  }
  return list;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PHONE_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 7a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Only the scenes stay visible: no cards, words, opening screen or background. */
export const ONLY_SCENES_CSS = `
  body, body *:not(.method-preview, .method-preview *) { visibility: hidden !important; }
  .method-preview { visibility: visible !important; }
`;

/** The same with nothing behind them, so a picture is only the scene. */
const TRANSPARENT_CSS = `
  html, body { background: transparent !important; }
  ${ONLY_SCENES_CSS}
  .method-card, .method-card *:not(.method-preview *) { overflow: visible !important; }
`;

const ANSWER_LIMIT_MS = 90000;

export async function openChrome(port) {
  const chrome = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
  const dir = mkdtempSync(join(tmpdir(), "create-stills-"));
  const proc = spawn(chrome, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, "--no-first-run", "--disable-extensions", "--ignore-certificate-errors", "--hide-scrollbars", "about:blank"], { stdio: "ignore", windowsHide: true });
  let ws;
  for (let i = 0; i < 50 && !ws; i++) {
    try {
      const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      ws = new WebSocket(v.webSocketDebuggerUrl);
    } catch {
      await sleep(200);
    }
  }
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 1;
  const pending = new Map();
  const listeners = new Set();
  ws.addEventListener("message", (m) => {
    const msg = JSON.parse(m.data);
    if (msg.method) for (const listener of listeners) listener(msg);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((res, rej) => {
      const i = id++;
      // A browser that stops answering must not hold the whole run.
      const timer = setTimeout(() => {
        pending.delete(i);
        rej(new Error(`the browser did not answer ${method}`));
      }, ANSWER_LIMIT_MS);
      const settle = (done) => (value) => {
        clearTimeout(timer);
        done(value);
      };
      pending.set(i, { resolve: settle(res), reject: settle(rej) });
      ws.send(JSON.stringify({ id: i, method, params, sessionId }));
    });
  const close = () => {
    ws.close();
    proc.kill();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {}
  };
  const on = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return { send, close, on };
}

/** The page's console warnings and errors, and its uncaught exceptions. */
export function recordConsole(on, sid) {
  const lines = [];
  const off = on((msg) => {
    if (msg.sessionId !== sid) return;
    if (msg.method === "Runtime.consoleAPICalled" && ["error", "warning", "assert"].includes(msg.params.type)) {
      lines.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)}`);
    }
    if (msg.method === "Runtime.exceptionThrown") {
      lines.push(`exception: ${(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text).slice(0, 300)}`);
    }
  });
  return { lines, off };
}

/** A fresh page at this window, motion reduced, in this language, for someone who last used `lastMethod` (nobody yet by default). */
export async function openBoard(send, site, ref, locale, { reduceMotion = true, cpu = 1, on = null, lastMethod = null } = {}) {
  const { browserContextId } = await send("Target.createBrowserContext", { disposeOnDetach: true });
  const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId: sid } = await send("Target.attachToTarget", { targetId, flatten: true });
  const consoleRecord = on ? recordConsole(on, sid) : null;
  await send("Page.enable", {}, sid);
  await send("Runtime.enable", {}, sid);
  await send("Network.enable", {}, sid);
  await send("Network.setCookie", { name: "tka_agent_browser", value: "1", domain: new URL(site).hostname, path: "/", secure: site.startsWith("https") }, sid);
  await send("Emulation.setDeviceMetricsOverride", { width: ref.width, height: ref.height, deviceScaleFactor: ref.dpr ?? (ref.mobile ? 3 : 2), mobile: ref.mobile }, sid);
  await send("Emulation.setUserAgentOverride", { userAgent: ref.mobile ? PHONE_UA : DESKTOP_UA, acceptLanguage: locale, platform: ref.mobile ? "Android" : "Windows" }, sid);
  await send("Emulation.setLocaleOverride", { locale }, sid).catch(() => {});
  if (reduceMotion) await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }, sid);
  if (cpu > 1) await send("Emulation.setCPUThrottlingRate", { rate: cpu }, sid);
  if (lastMethod) {
    const source = `for (const [key, value] of Object.entries(${JSON.stringify(usedLast(lastMethod))})) localStorage.getItem(key) ?? localStorage.setItem(key, value)`;
    await send("Page.addScriptToEvaluateOnNewDocument", { source }, sid);
  }
  await send("Page.navigate", { url: `${site}/create` }, sid);
  const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sid)).result.value;
  return {
    sid,
    evaluate,
    console: consoleRecord?.lines ?? [],
    close: () => {
      consoleRecord?.off();
      return send("Target.closeTarget", { targetId }).catch(() => {});
    },
  };
}

/** Waits until the opening screen has gone and every card's scene has drawn. */
export async function waitForScenes(evaluate, limitMs = 60000) {
  const started = Date.now();
  while (Date.now() - started < limitMs) {
    const state = await evaluate(`(() => {
      const ids = [...document.querySelectorAll(".method-card[data-method-id]")]
        .filter((card) => card.querySelector(".method-preview"))
        .map((card) => card.dataset.methodId);
      const ready = ids.filter((id) => performance.getEntriesByName("create:preview:" + id + ":ready").length);
      const screen = document.getElementById("app-loading");
      const gone = !screen || screen.classList.contains("loaded") || screen.style.display === "none";
      return { ids, ready: ready.length, gone };
    })()`).catch(() => null);
    if (state && state.gone && state.ids.length > 0 && state.ready === state.ids.length) return state.ids;
    await sleep(250);
  }
  throw new Error("the scenes did not all draw in time");
}

/** Each scene card's box: page position and floored size, CSS px. */
export async function readBoxes(evaluate) {
  return evaluate(`(() => Object.fromEntries([...document.querySelectorAll(".method-card[data-method-id]")]
    .filter((card) => card.querySelector(".method-preview"))
    .map((card) => {
      const r = card.querySelector(".method-stage").getBoundingClientRect();
      return [card.dataset.methodId, { x: r.x, y: r.y, width: Math.floor(r.width), height: Math.floor(r.height) }];
    })))()`);
}

/** A PNG of one box, transparent where the scene draws nothing. */
export async function shootBox(send, sid, box) {
  const { data } = await send("Page.captureScreenshot", { format: "png", clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 1 } }, sid);
  return Buffer.from(data, "base64");
}

export async function makeTransparent(send, sid, evaluate) {
  await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } }, sid);
  await addStyle(evaluate, TRANSPARENT_CSS);
}

export async function addStyle(evaluate, css) {
  await evaluate(`(() => { const s = document.createElement("style"); s.textContent = ${JSON.stringify(css)}; document.head.append(s); return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))); })()`);
}

/**
 * Gives each scene's frame the whole-pixel size its still will have, at a
 * whole-pixel place on the page (real boxes sit at fractions of a pixel), so
 * the picture is exactly what the scene draws in a frame of that size.
 * Returns the frames' boxes.
 */
async function squareUp(evaluate) {
  return evaluate(`(async () => {
    const boxes = {};
    for (const card of document.querySelectorAll(".method-card[data-method-id]")) {
      const preview = card.querySelector(".method-preview");
      if (!preview) continue;
      const r = preview.getBoundingClientRect();
      const box = { x: Math.ceil(r.x), y: Math.ceil(r.y), width: Math.floor(r.width), height: Math.floor(r.height) };
      Object.assign(preview.querySelector(".frame").style, {
        inset: "auto",
        left: box.x - r.x + "px",
        top: box.y - r.y + "px",
        width: box.width + "px",
        height: box.height + "px",
      });
      boxes[card.dataset.methodId] = box;
    }
    await new Promise((r) => setTimeout(r, 400));
    return boxes;
  })()`);
}

/** Throws when anything outside the scenes' boxes still shows. */
async function assertOnlyScenes(send, sid, sharp, ref, boxes, label) {
  const png = await shootBox(send, sid, { x: 0, y: 0, width: ref.width, height: ref.height });
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const scale = info.width / ref.width;
  const inside = (x, y) => Object.values(boxes).some((b) => x >= b.x - 2 && x < b.x + b.width + 2 && y >= b.y - 2 && y < b.y + b.height + 2);
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] > 8 && !inside(x / scale, y / scale)) {
        writeFileSync(join(ROOT, "stills-leak.png"), png);
        throw new Error(`something outside the scenes shows at ${Math.round(x / scale)},${Math.round(y / scale)} in ${label}`);
      }
    }
  }
}

/** The scenes must be drawn the plain way, not inside an older still's frame. */
async function assertNoStills(evaluate) {
  if (await evaluate(`document.querySelector(".method-preview .frame.fitted") !== null`)) {
    throw new Error("this build already shows stills: capture from a build with an empty manifest (create-stills-d2.ps1 -Mode capture empties it)");
  }
}

async function main() {
  const site = process.argv[2];
  if (!site) throw new Error("usage: node scripts/capture-create-stills.mjs <site origin>");
  const { default: sharp } = await import("sharp");
  const outDir = join(ROOT, STILLS_DIR);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const port = Number(process.env.PORT ?? 9441);
  let chrome = await openChrome(port);
  // One board at a time; a board that fails is opened again in a new browser.
  const withBoard = async (label, ref, locale, options, shoot) => {
    for (let attempt = 1; ; attempt++) {
      const { send, on } = chrome;
      try {
        const board = await openBoard(send, site, ref, locale, { ...options, on });
        const result = await shoot(board, send);
        await board.close();
        return result;
      } catch (error) {
        if (attempt === 3) throw error;
        console.log(`AGAIN ${label} ${locale}: ${error.message}`);
        chrome.close();
        await sleep(3000);
        chrome = await openChrome(port);
      }
    }
  };
  const manifest = { sourceHash: stillsSourceHash(), looks: [], references: [] };
  const written = new Map();
  const save = async (name, png) => {
    if (!written.has(name)) {
      const webp = await sharp(png).webp({ nearLossless: true, quality: 40, effort: 6 }).toBuffer();
      writeFileSync(join(outDir, name), webp);
      written.set(name, webp.length);
    }
    return name;
  };
  try {
    for (const top of TOPS) {
      // Assemble is on top with no method used yet, as on a first visit.
      const lastMethod = top === "assemble" ? null : top;
      for (const ref of references()) {
        const label = `${top} ${ref.width}x${ref.height}${ref.dpr === 1 ? " at 1x" : ""}`;
        const density = ref.dpr === 1 ? "-1x" : "";
        const { entry, boxes, labelled } = await withBoard(label, ref, "en", { lastMethod }, async (board, send) => {
          const [first] = await waitForScenes(board.evaluate);
          if (first !== top) throw new Error(`${label} has ${first} on top`);
          await assertNoStills(board.evaluate);
          await sleep(1500);
          const labelled = await board.evaluate(`!!document.querySelector('.method-card[data-method-id="generate"] .method-preview .labelled')`);
          const look = await board.evaluate("window.__tkaCreatePreviewLook ?? null");
          if (!look) throw new Error("the board reported no look");
          if (!manifest.looks.includes(look)) {
            manifest.looks.push(look);
            console.log(`LOOK ${label} ${look}`);
          }
          for (const line of board.console) console.log(`CONSOLE ${label} ${line}`);
          await makeTransparent(send, board.sid, board.evaluate);
          const boxes = await squareUp(board.evaluate);
          await assertOnlyScenes(send, board.sid, sharp, ref, boxes, label);
          const entry = { top, viewport: { width: ref.width, height: ref.height }, density: ref.dpr ?? 3, look: manifest.looks.indexOf(look), boxes: {} };
          for (const [id, box] of Object.entries(boxes)) {
            if (id === "generate" && labelled) continue;
            entry.boxes[id] = { width: box.width, height: box.height, file: await save(`${id}-${box.width}x${box.height}${density}.webp`, await shootBox(send, board.sid, box)) };
          }
          return { entry, boxes, labelled };
        });
        manifest.references.push(entry);
        console.log(`REF ${label} ${Object.entries(boxes).map(([id, b]) => `${id}:${b.width}x${b.height}`).join(" ")}${labelled ? " generate-labelled" : ""}`);
        if (!labelled) continue;
        // The word on Generate's button: one picture per language.
        const locales = {};
        for (const locale of LOCALES) {
          await withBoard(label, ref, locale, { lastMethod }, async (board, send) => {
            await waitForScenes(board.evaluate);
            await sleep(1500);
            const measured = (await readBoxes(board.evaluate)).generate;
            if (measured.width !== boxes.generate.width || measured.height !== boxes.generate.height) {
              console.log(`SKIP ${label} ${locale}: generate box ${measured.width}x${measured.height} differs`);
              return;
            }
            for (const line of board.console) console.log(`CONSOLE ${label} ${locale} ${line}`);
            await makeTransparent(send, board.sid, board.evaluate);
            const box = (await squareUp(board.evaluate)).generate;
            locales[locale] = await save(`generate-${box.width}x${box.height}${density}-${locale}.webp`, await shootBox(send, board.sid, box));
          });
        }
        entry.boxes.generate = { width: boxes.generate.width, height: boxes.generate.height, locales };
      }
    }
  } finally {
    chrome.close();
  }
  writeFileSync(join(ROOT, MANIFEST_PATH), `${JSON.stringify(manifest, null, 2)}\n`);
  const total = [...written.values()].reduce((a, b) => a + b, 0);
  console.log(`STILLS ${written.size} pictures, ${Math.round(total / 1024)} KB in all`);
  for (const ref of manifest.references) {
    const kb = Object.values(ref.boxes).reduce((sum, box) => sum + (written.get(box.file ?? box.locales?.en) ?? 0), 0) / 1024;
    console.log(`BOARD ${ref.top} ${ref.viewport.width}x${ref.viewport.height} at ${ref.density}x ${Math.round(kb)} KB`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
