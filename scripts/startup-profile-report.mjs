// Reads a processor profile from scripts/startup-waterfall.mjs (PROFILE_OUT)
// and says where the time went, by source file, using the hidden source maps
// of a TKA_PROFILE_SOURCEMAP=1 build. Times are throttled processor time.
//   node scripts/startup-profile-report.mjs <profile.cpuprofile> <build dir> [first ms]
// "first ms" keeps only samples taken in the first N ms of the profile.
import { readFileSync, existsSync } from "node:fs";
import { SourceMap } from "node:module";
import { join } from "node:path";

const [file, buildDir, firstArg] = process.argv.slice(2);
const firstMs = firstArg ? Number(firstArg) : Infinity;
const profile = JSON.parse(readFileSync(file, "utf8"));

const maps = new Map();
function mapFor(url) {
  if (maps.has(url)) return maps.get(url);
  let map = null;
  try {
    const path = join(buildDir, new URL(url).pathname);
    if (existsSync(path + ".map")) map = new SourceMap(JSON.parse(readFileSync(path + ".map", "utf8")));
  } catch {}
  maps.set(url, map);
  return map;
}

const tidy = (s) =>
  s.replaceAll("\\", "/")
    .replace(/^.*?node_modules\/(\.pnpm\/[^/]+\/node_modules\/)?/, "npm:")
    .replace(/^.*?\/src\//, "src/")
    .replace(/^(\.\.\/)+/, "");

const byId = new Map();
const parent = new Map();
for (const n of profile.nodes) {
  byId.set(n.id, n);
  for (const c of n.children ?? []) parent.set(c, n.id);
}

// Each node gets a source file and a function label.
const fileOf = new Map();
const fnOf = new Map();
for (const n of profile.nodes) {
  const cf = n.callFrame;
  if (!cf.url) {
    fileOf.set(n.id, cf.functionName || "(native)");
    fnOf.set(n.id, cf.functionName || "(native)");
    continue;
  }
  const map = cf.url.startsWith("http") ? mapFor(cf.url) : null;
  const entry = map?.findEntry(cf.lineNumber, cf.columnNumber);
  if (entry?.originalSource) {
    const src = tidy(entry.originalSource);
    fileOf.set(n.id, src);
    fnOf.set(n.id, `${entry.name || cf.functionName || "(anon)"} ${src}:${entry.originalLine + 1}`);
  } else {
    const short = cf.url.replace(/^https?:\/\/[^/]+/, "");
    fileOf.set(n.id, short);
    fnOf.set(n.id, `${cf.functionName || "(anon)"} ${short}:${cf.lineNumber + 1}`);
  }
}

const selfFile = new Map();
const totalFile = new Map();
const totalFn = new Map();
let all = 0;
let busy = 0;
let t = 0;
const perSecond = [];
const add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v);
for (let i = 0; i < profile.samples.length; i++) {
  const dt = (profile.timeDeltas[i] ?? 0) / 1000;
  t += dt;
  if (t > firstMs) break;
  const id = profile.samples[i];
  all += dt;
  const label = fileOf.get(id);
  if (label === "(idle)") continue;
  busy += dt;
  add(selfFile, label, dt);
  const sec = Math.floor(t / 1000);
  const b = (perSecond[sec] ??= { busy: 0, files: new Map() });
  b.busy += dt;
  // The nearest app file on the stack: the app code that asked for the work.
  let owner = label;
  for (let cur = id; cur != null; cur = parent.get(cur)) {
    const f = fileOf.get(cur);
    if (f?.startsWith("src/")) { owner = f; break; }
  }
  add(b.files, owner, dt);
  const seenFile = new Set();
  const seenFn = new Set();
  for (let cur = id; cur != null; cur = parent.get(cur)) {
    const f = fileOf.get(cur);
    const fn = fnOf.get(cur);
    if (f && !seenFile.has(f)) { seenFile.add(f); add(totalFile, f, dt); }
    if (fn && !seenFn.has(fn)) { seenFn.add(fn); add(totalFn, fn, dt); }
  }
}

const top = (m, n) =>
  [...m].filter(([k]) => k !== "(root)").sort((a, b) => b[1] - a[1]).slice(0, n)
    .map(([k, v]) => `${Math.round(v).toString().padStart(7)} ms  ${k}`).join("\n");

console.log(`PROFILE ${Math.round(all)} ms sampled, ${Math.round(busy)} ms busy (not idle)`);
console.log("\n== Each second: busy ms, then the app files that started the work");
perSecond.forEach((b, s) => {
  if (!b) return;
  const lead = [...b.files].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, v]) => `${k} ${Math.round(v)}`).join(" | ");
  console.log(`${String(s).padStart(3)}s ${String(Math.round(b.busy)).padStart(5)}  ${lead}`);
});
// FOCUS=<text>: for samples with a frame whose file or function holds <text>,
// which app files and functions asked for that work (nearest src/ frames).
if (process.env.FOCUS) {
  const focus = process.env.FOCUS;
  const byOwner = new Map();
  const byFn = new Map();
  let focused = 0;
  let tt = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    tt += (profile.timeDeltas[i] ?? 0) / 1000;
    if (tt > firstMs) break;
    const dt = (profile.timeDeltas[i] ?? 0) / 1000;
    let hit = false;
    const owners = [];
    for (let cur = profile.samples[i]; cur != null; cur = parent.get(cur)) {
      const f = fileOf.get(cur) ?? "";
      if (!hit && (f.includes(focus) || (fnOf.get(cur) ?? "").includes(focus))) hit = true;
      else if (hit && f.startsWith("src/lib") && owners.length < 3) owners.push(fnOf.get(cur));
    }
    if (!hit) continue;
    focused += dt;
    add(byOwner, owners.map((o) => o.split(" ")[1]?.replace(/:\d+$/, "")).join(" < ") || "(no app frame)", dt);
    add(byFn, owners[0] ?? "(no app frame)", dt);
  }
  console.log(`\n== FOCUS "${focus}": ${Math.round(focused)} ms, by the app files that asked\n${top(byOwner, 25)}`);
  console.log(`\n== FOCUS "${focus}", nearest app function\n${top(byFn, 25)}`);
}

console.log(`\n== Self time by source file\n${top(selfFile, 45)}`);
console.log(`\n== Total time (with callees) by source file\n${top(totalFile, 45)}`);
console.log(`\n== Total time by function\n${top(totalFn, 60)}`);
