// Checks Create's first-visit stills against the scenes that replace them
// (docs/superpowers/specs/2026-12-09-create-stills-design.md). At each window:
//   - a fresh visit at 4x processor slowdown with motion reduced (so no turn
//     moves a scene): every card's box as the stills come in (its still) and
//     again once its scene has drawn (its finished picture), with their
//     pixel difference, written side by side;
//   - a second visit, motion as usual, recording every frame from the lift
//     until the scenes are in: a strip of the frames around each card's swap,
//     and the largest change between two frames there;
//   - a visit with a changed prop, and one with Fuse used last, which must
//     keep the scenes-only board.
// Each visit's console record is printed. Run through scripts/create-stills-d2.ps1 -Mode swap.
//   node scripts/create-stills-swap-check.mjs <site origin> <out dir>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addStyle, ONLY_SCENES_CSS, openBoard, openChrome, readBoxes, shootBox } from "./capture-create-stills.mjs";

const site = process.argv[2];
const out = process.argv[3] ?? "stills-out";
const { default: sharp } = await import("sharp");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WINDOWS = [
  { width: 360, height: 800, mobile: true, dpr: 3 },
  { width: 390, height: 844, mobile: true, dpr: 3 },
  { width: 412, height: 915, mobile: true, dpr: 2.625 },
  { width: 1440, height: 900, mobile: false, dpr: 1 },
  // The other board with stills: someone who used Construct last.
  { width: 412, height: 915, mobile: true, dpr: 2.625, lastMethod: "construct" },
  { width: 1440, height: 900, mobile: false, dpr: 1, lastMethod: "construct" },
];
mkdirSync(out, { recursive: true });
const { send, close, on } = await openChrome(9451);

async function waitFor(evaluate, expression, limitMs = 60000, everyMs = 50) {
  const started = Date.now();
  while (Date.now() - started < limitMs) {
    const value = await evaluate(expression).catch(() => null);
    if (value) return value;
    await sleep(everyMs);
  }
  return null;
}

const SCREEN_GONE = `(() => { const s = document.getElementById("app-loading"); return !s || s.classList.contains("loaded") || s.style.display === "none"; })()`;
const ALL_READY = `(() => { const ids = [...document.querySelectorAll(".method-card[data-method-id]")].filter((c) => c.querySelector(".method-preview")).map((c) => c.dataset.methodId); return ids.length > 0 && ids.every((id) => performance.getEntriesByName("create:preview:" + id + ":ready").length) ? ids : null; })()`;
const MARKS = `Object.fromEntries(performance.getEntriesByType("mark").filter((m) => /^create:|^boot:hold:create-previews|^boot:splash:(composed|dismiss-start)/.test(m.name)).map((m) => [m.name, Math.round(m.startTime)]))`;

/** Raw RGBA of a PNG. */
async function raw(png) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Every card's box out of one screenshot, so no scene can arrive between two cards' shots. */
async function shootBoxes(send, sid, win, boxes) {
  const height = Math.ceil(Math.max(win.height, ...Object.values(boxes).map((b) => b.y + b.height)));
  const png = await shootBox(send, sid, { x: 0, y: 0, width: win.width, height });
  const { width } = await sharp(png).metadata();
  const scale = width / win.width;
  const shots = {};
  for (const [id, b] of Object.entries(boxes)) {
    shots[id] = await sharp(png).extract({ left: Math.round(b.x * scale), top: Math.round(b.y * scale), width: Math.floor(b.width * scale), height: Math.floor(b.height * scale) }).png().toBuffer();
  }
  return shots;
}

/** Per-pixel difference: mean (0-255), share of pixels off by more than 24, the largest, and a heat picture. */
async function difference(a, b) {
  const A = await raw(a);
  const B = await raw(b);
  if (A.width !== B.width || A.height !== B.height) return { mismatch: `${A.width}x${A.height} vs ${B.width}x${B.height}` };
  const heat = Buffer.alloc(A.width * A.height * 4);
  let sum = 0;
  let off = 0;
  let max = 0;
  const n = A.width * A.height;
  for (let i = 0; i < n; i++) {
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(A.data[i * 4 + c] - B.data[i * 4 + c]));
    sum += d;
    if (d > 24) off++;
    if (d > max) max = d;
    heat[i * 4] = Math.min(255, d * 4);
    heat[i * 4 + 1] = 0;
    heat[i * 4 + 2] = 0;
    heat[i * 4 + 3] = 255;
  }
  const heatPng = await sharp(heat, { raw: { width: A.width, height: A.height, channels: 4 } }).png().toBuffer();
  return { mean: +(sum / n).toFixed(2), offPct: +((100 * off) / n).toFixed(2), max, heatPng };
}

async function sideBySide(images, file) {
  const metas = await Promise.all(images.map((img) => sharp(img).metadata()));
  const gap = 8;
  const width = metas.reduce((s, m) => s + m.width, 0) + gap * (images.length - 1);
  const height = Math.max(...metas.map((m) => m.height));
  let left = 0;
  const layers = images.map((input, i) => {
    const layer = { input, left, top: 0 };
    left += metas[i].width + gap;
    return layer;
  });
  await sharp({ create: { width, height, channels: 4, background: { r: 128, g: 128, b: 128, alpha: 1 } } }).composite(layers).png().toFile(file);
}

const summary = [];
try {
  for (const win of WINDOWS) {
    const label = `${win.width}x${win.height}${win.lastMethod ? `-last-${win.lastMethod}` : ""}`;
    const lastMethod = win.lastMethod ?? null;
    const ref = { width: win.width, height: win.height, mobile: win.mobile, dpr: win.dpr };
    // 1. Still against finished picture.
    const board = await openBoard(send, site, ref, "en", { on, cpu: 4, lastMethod });
    try {
      // The stills are in and the screen is about to lift; no scene may load
      // before it has, so this shot holds stills only.
      const stillsMode = Boolean(await waitFor(board.evaluate, `performance.getEntriesByName("create:stills:ready").length > 0`, 60000, 10));
      if (!stillsMode) throw new Error(`no stills at ${label}`);
      // The fading screen and the moving stars are not part of a card.
      await addStyle(board.evaluate, `html { background: #0b0b12 !important; } ${ONLY_SCENES_CSS}`);
      const boxes = await readBoxes(board.evaluate);
      const stillShots = await shootBoxes(send, board.sid, win, boxes);
      const readyAtShot = await board.evaluate(`Object.keys(${JSON.stringify(boxes)}).filter((id) => performance.getEntriesByName("create:preview:" + id + ":ready").length)`);
      await waitFor(board.evaluate, ALL_READY, 60000, 200);
      await sleep(1500);
      const marks = await board.evaluate(MARKS);
      const after = await readBoxes(board.evaluate);
      console.log(`=== ${label} stills=${stillsMode} readyBeforeStillShot=[${readyAtShot.join(",")}]`);
      console.log(`MARKS ${label} ${JSON.stringify(marks)}`);
      const sceneShots = await shootBoxes(send, board.sid, win, after);
      for (const [id, box] of Object.entries(after)) {
        const sceneShot = sceneShots[id];
        const diff = await difference(stillShots[id], sceneShot);
        const moved = boxes[id].x !== box.x || boxes[id].y !== box.y || boxes[id].width !== box.width || boxes[id].height !== box.height;
        if (diff.heatPng) await sideBySide([stillShots[id], sceneShot, diff.heatPng], join(out, `${label}-${id}.png`));
        const line = `DIFF ${label} ${id} box ${box.width}x${box.height}${moved ? " (box moved)" : ""} ${diff.mismatch ?? `mean ${diff.mean} off>24 ${diff.offPct}% max ${diff.max}`}${readyAtShot.includes(id) ? " (scene was already in at the first shot)" : ""}`;
        console.log(line);
        summary.push(line);
      }
      for (const line of board.console) console.log(`CONSOLE ${label} diff-visit ${line}`);
    } finally {
      await board.close();
    }

    // 2. Every frame of the swap, motion as usual.
    if (win.width !== 412 || lastMethod) continue;
    const film = await openBoard(send, site, ref, "en", { on, cpu: 4, reduceMotion: false });
    const frames = [];
    const off = on((msg) => {
      if (msg.sessionId !== film.sid || msg.method !== "Page.screencastFrame") return;
      frames.push({ at: msg.params.metadata.timestamp * 1000, data: Buffer.from(msg.params.data, "base64") });
      send("Page.screencastFrameAck", { sessionId: msg.params.sessionId }, film.sid).catch(() => {});
    });
    try {
      await waitFor(film.evaluate, `performance.getEntriesByName("create:stills:ready").length > 0`, 60000, 20);
      await send("Page.startScreencast", { format: "png", everyNthFrame: 1 }, film.sid);
      await waitFor(film.evaluate, ALL_READY, 60000, 200);
      await sleep(500);
      await send("Page.stopScreencast", {}, film.sid);
      const origin = await film.evaluate("performance.timeOrigin");
      const marks = await film.evaluate(MARKS);
      const boxes = await readBoxes(film.evaluate);
      const scale = frames.length ? (await sharp(frames[0].data).metadata()).width / win.width : 1;
      console.log(`FILM ${label} ${frames.length} frames`);
      for (const [id, box] of Object.entries(boxes)) {
        const readyAt = origin + (marks[`create:preview:${id}:ready`] ?? NaN);
        const index = frames.findIndex((f) => f.at >= readyAt);
        if (index < 0) {
          console.log(`STRIP ${label} ${id}: no frame after the scene's ready mark`);
          continue;
        }
        const pick = frames.slice(Math.max(0, index - 3), index + 5);
        const crop = { left: Math.round(box.x * scale), top: Math.round(box.y * scale), width: Math.round(box.width * scale), height: Math.round(box.height * scale) };
        const crops = await Promise.all(pick.map((f) => sharp(f.data).extract(crop).png().toBuffer()));
        let largest = 0;
        for (let i = 1; i < crops.length; i++) {
          const d = await difference(crops[i - 1], crops[i]);
          largest = Math.max(largest, d.offPct ?? 0);
        }
        await sideBySide(crops, join(out, `swap-${label}-${id}.png`));
        const line = `STRIP ${label} ${id} ${crops.length} frames around the swap; largest frame-to-frame change ${largest}% of pixels off>24`;
        console.log(line);
        summary.push(line);
      }
      for (const line of film.console) console.log(`CONSOLE ${label} film-visit ${line}`);
    } finally {
      off();
      await film.close();
    }
  }

  // 3. A visitor with a changed prop keeps the scenes-only board.
  const ref = { width: 412, height: 915, mobile: true };
  const changed = await openBoard(send, site, ref, "en", { on, cpu: 4 });
  try {
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("tka-modern-web-settings", JSON.stringify({ propType: "club", leftPropType: "club", rightPropType: "club" }))` }, changed.sid);
    await send("Page.navigate", { url: `${site}/create` }, changed.sid);
    await waitFor(changed.evaluate, SCREEN_GONE, 60000, 50);
    await waitFor(changed.evaluate, ALL_READY, 60000, 200);
    const marks = await changed.evaluate(MARKS);
    const stills = await changed.evaluate(`performance.getEntriesByName("create:stills:ready").length > 0`);
    const line = `CHANGED-PROP stills=${stills} ${JSON.stringify(marks)}`;
    console.log(line);
    summary.push(line);
    for (const lineText of changed.console) console.log(`CONSOLE changed-prop ${lineText}`);
  } finally {
    await changed.close();
  }

  // 4. Someone who used another method last keeps the scenes-only board too.
  const other = await openBoard(send, site, ref, "en", { on, cpu: 4, lastMethod: "fuse" });
  try {
    await waitFor(other.evaluate, SCREEN_GONE, 60000, 50);
    const ids = await waitFor(other.evaluate, ALL_READY, 60000, 200);
    const stills = await other.evaluate(`performance.getEntriesByName("create:stills:ready").length > 0`);
    const line = `LAST-FUSE stills=${stills} order=${ids?.join(",")}`;
    console.log(line);
    summary.push(line);
    for (const lineText of other.console) console.log(`CONSOLE last-fuse ${lineText}`);
  } finally {
    await other.close();
  }
} finally {
  close();
}
writeFileSync(join(out, "summary.txt"), `${summary.join("\n")}\n`);
