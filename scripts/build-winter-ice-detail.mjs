/**
 * Paint the pond ice's tiling detail map: one 1024 px WebP covering 9 m of
 * ice, so the pattern keeps its size as the pond grows.
 *   R: skate scratches, long shallow arcs
 *   G: hairline cracks, long and branching
 *   B: trapped bubbles and frost grain
 * Deterministic; no inputs, no downloads.
 *
 *   node scripts/build-winter-ice-detail.mjs
 */
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const N = 1024;
const out = path.join(root, "static/textures/winter/pond-ice-detail.webp");
const r = new Float32Array(N * N);
const g = new Float32Array(N * N);
const b = new Float32Array(N * N);

let seed = 20261202;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const wrap = (d) => d - N * Math.round(d / N);

/** Stamp a thin anti-aliased polyline into a channel on the torus. */
function stroke(channel, points, width, strength) {
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[i + 1];
    const minX = Math.floor(Math.min(ax, bx) - width - 2);
    const maxX = Math.ceil(Math.max(ax, bx) + width + 2);
    const minY = Math.floor(Math.min(ay, by) - width - 2);
    const maxY = Math.ceil(Math.max(ay, by) + width + 2);
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
        const d = Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
        const v = Math.max(0, 1 - d / width) * strength;
        if (v <= 0) continue;
        const px = ((x % N) + N) % N, py = ((y % N) + N) % N;
        const k = py * N + px;
        channel[k] = Math.max(channel[k], v);
      }
    }
  }
}

// Skate scratches: arcs of 2 to 9 m radius (114 px per metre), in sweeps.
for (let sweep = 0; sweep < 26; sweep++) {
  const cx = rand() * N, cy = rand() * N;
  const radius = 230 + rand() * 800;
  const start = rand() * Math.PI * 2;
  const span = 0.25 + rand() * 0.6;
  const lines = 2 + Math.floor(rand() * 5);
  for (let l = 0; l < lines; l++) {
    const rr = radius + (rand() - 0.5) * 40;
    const a0 = start + (rand() - 0.5) * 0.1;
    const pts = [];
    for (let s = 0; s <= 40; s++) {
      const a = a0 + (span * s) / 40;
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
    stroke(r, pts, 0.9 + rand() * 0.8, 0.35 + rand() * 0.55);
  }
}

// Hairline cracks: random walks with gentle turns and a few branches.
function crack(x, y, angle, length, depth) {
  const pts = [[x, y]];
  for (let s = 0; s < length; s++) {
    angle += (rand() - 0.5) * 0.35;
    x += Math.cos(angle) * 9;
    y += Math.sin(angle) * 9;
    pts.push([x, y]);
    if (depth < 2 && rand() < 0.035) crack(x, y, angle + (rand() < 0.5 ? 1 : -1) * (0.5 + rand() * 0.6), length * 0.35, depth + 1);
  }
  stroke(g, pts, depth === 0 ? 1.3 : 0.9, depth === 0 ? 1 : 0.7);
}
for (let c = 0; c < 9; c++) crack(rand() * N, rand() * N, rand() * Math.PI * 2, 70 + rand() * 60, 0);

// Bubbles: small clusters of round pale dots with a bright rim.
for (let c = 0; c < 22; c++) {
  const cx = rand() * N, cy = rand() * N;
  const count = 3 + Math.floor(rand() * 10);
  for (let i = 0; i < count; i++) {
    const bx = cx + (rand() - 0.5) * 60, by = cy + (rand() - 0.5) * 60;
    const rad = 1.5 + rand() * 4.5;
    for (let y = Math.floor(by - rad - 1); y <= by + rad + 1; y++) {
      for (let x = Math.floor(bx - rad - 1); x <= bx + rad + 1; x++) {
        const d = Math.hypot(x - bx, y - by) / rad;
        if (d > 1.1) continue;
        const v = d < 1 ? 0.45 + 0.55 * Math.pow(d, 4) : Math.max(0, (1.1 - d) * 10);
        const k = (((y % N) + N) % N) * N + (((x % N) + N) % N);
        b[k] = Math.max(b[k], v);
      }
    }
  }
}

// Frost grain under everything in blue, kept faint.
const lattice = new Float32Array(64 * 64).map(() => rand());
const smooth = (t) => t * t * (3 - 2 * t);
function value(x, y, cells) {
  const fx = (x / N) * cells, fy = (y / N) * cells;
  const ix = Math.floor(fx), iy = Math.floor(fy);
  const tx = smooth(fx - ix), ty = smooth(fy - iy);
  const at = (i, j) => lattice[((j % cells) * 64 + (i % cells)) % 4096];
  const a = at(ix, iy), c = at(ix + 1, iy), d = at(ix, iy + 1), e = at(ix + 1, iy + 1);
  return a + (c - a) * tx + (d - a) * ty + (a - c - d + e) * tx * ty;
}
for (let y = 0; y < N; y++)
  for (let x = 0; x < N; x++) {
    const k = y * N + x;
    const grain = value(x, y, 32) * 0.6 + value(x, y, 8) * 0.4;
    b[k] = Math.max(b[k], Math.max(0, grain - 0.55) * 0.5);
  }

const data = Buffer.alloc(N * N * 3);
for (let k = 0; k < N * N; k++) {
  data[k * 3] = Math.round(Math.min(1, r[k]) * 255);
  data[k * 3 + 1] = Math.round(Math.min(1, g[k]) * 255);
  data[k * 3 + 2] = Math.round(Math.min(1, b[k]) * 255);
}
const info = await sharp(data, { raw: { width: N, height: N, channels: 3 } })
  .webp({ quality: 82 })
  .toFile(out);
console.log(JSON.stringify({ out, bytes: info.size }));
