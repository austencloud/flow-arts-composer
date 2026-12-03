/**
 * Raised areas as solid blocks: a flat top at the area's height and upright
 * faces down to the ground all round, so a platform reads as one block of
 * stone and each stair tread as its own step. The same triangles are what the
 * walker stands on and bumps into (`raisedCollider`), so what you see is what
 * stops you.
 *
 * The lawn's own heights, when the surroundings carry a grid of them, come
 * here too: the risen lawn as a mesh and a collider, and `drape`, which lays
 * the flat things on the ground (the lot, the guest area, the stage) over it.
 */

import { BufferGeometry, Float32BufferAttribute } from "three";
import { MeshBuilder, edgeOutward, ringArea, upright, type V3 } from "./site-walk-around-geometry";
import type { RaisedArea, SiteFloor } from "./site-walk-floor";
import type { Pt } from "./site-walk-plan";

/** How far the faces reach below the ground, so no gap shows where the ground dips. */
const SINK = 0.03;

/** The blocks' faces, every one facing out of its block; UVs in metres over `tile`. */
export function raisedGeometry(floor: SiteFloor, tile: number): BufferGeometry | null {
  const b = new MeshBuilder();
  for (const area of floor.raised) {
    const ring = area.points;
    if (ring.length < 3) continue;
    const top = area.height;
    b.cap(ring, top, true, tile);
    const sign = Math.sign(ringArea(ring)) || 1;
    let run = 0;
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!;
      const length = Math.hypot(q.x - p.x, q.z - p.z);
      if (length < 1e-6) return;
      const n = edgeOutward(p, q, sign);
      const below = (pt: typeof p) => Math.min(top, floor.groundAt(pt)) - SINK;
      const y0 = below(p);
      const y1 = below(q);
      b.face(
        [
          [p.x, y0, p.z],
          [q.x, y1, q.z],
          [q.x, top, q.z],
          [p.x, top, p.z],
        ],
        [n.x, 0, n.z],
        [
          [run / tile, y0 / tile],
          [(run + length) / tile, y1 / tile],
          [(run + length) / tile, top / tile],
          [run / tile, top / tile],
        ],
      );
      run += length;
    });
  }
  return b.build();
}

// ------------------------------------------------------------------ built stone

/** Sizes of the cut stone dressing a raised block, metres. */
export const STONE_SIZES = {
  /** The cap course along a platform's open edge: how tall, how far it runs in, how far it stands out. */
  capHeight: 0.1,
  capDepth: 0.3,
  capOut: 0.04,
  /** One cap stone's length, and the joint between two. */
  capLength: 0.9,
  joint: 0.006,
  /** A tread's nosing: how thick, how far it runs back over the tread, how far it stands out over the riser. */
  noseHeight: 0.045,
  noseDepth: 0.06,
  noseOut: 0.028,
  noseLength: 1.2,
  /** The dark line under a cap or a nosing, where the overhang throws its shade. */
  shadeLine: 0.02,
  /** A cut top stands this far above the block's own top, so the two never fight. */
  lift: 0.004,
} as const;

/** What an edge of a raised block is: an open edge with a cap, a step's front with a nosing, a step's side, or one against something as high or higher. */
export type EdgeKind = "cap" | "nosing" | "side" | "inner";

/** How far out from an edge the floor beyond it is read (m): past the cap's overhang. */
const BEYOND = 0.08;
/** Less of a drop than this is no edge at all (m). */
const DROP = 0.06;

/**
 * The kind of every edge of a raised area, in its ring's order. A step is an
 * area some edge of which meets a higher floor (the next step up, or the
 * platform); its front is the open edge across from that, and the open edges
 * the other way are its sides. A platform's open edge is capped, unless a
 * lower step meets it there: then it is the top step's front.
 */
export function edgeKinds(floor: SiteFloor, area: RaisedArea): EdgeKind[] {
  const ring = area.points;
  const sign = Math.sign(ringArea(ring)) || 1;
  const edges = ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(q.x - p.x, q.z - p.z);
    const n = edgeOutward(p, q, sign);
    const beyond = { x: (p.x + q.x) / 2 + n.x * BEYOND, z: (p.z + q.z) / 2 + n.z * BEYOND };
    const dir = length > 1e-9 ? { x: (q.x - p.x) / length, z: (q.z - p.z) / length } : { x: 0, z: 0 };
    return { length, dir, beyond, outside: floor.heightAt(beyond) };
  });
  const backs = edges.filter((e) => e.length > 1e-6 && e.outside > area.height + DROP / 2);
  const step = !area.guests && backs.length > 0;
  return edges.map((e) => {
    if (e.length < 1e-6 || area.height - e.outside < DROP) return "inner";
    if (step) return backs.some((b) => Math.abs(b.dir.x * e.dir.x + b.dir.z * e.dir.z) > 0.9) ? "nosing" : "side";
    const below = floor.raisedAt(e.beyond);
    return below && !below.guests && below.height < area.height - DROP / 2 ? "nosing" : "cap";
  });
}

export interface RaisedLook {
  /** The coursed stone of every block's faces, UVs in metres over the wall tile. */
  faces: BufferGeometry | null;
  /** The cut tops of platforms and steps, UVs in metres over the paving tile. */
  tops: BufferGeometry | null;
  /** Cap stones and nosings: cut stone standing proud of the edge. */
  trim: BufferGeometry | null;
  /** The thin dark line under each cap and nosing. */
  shade: BufferGeometry | null;
}

/** A slab of cut stone along an edge p-q: `inside` metres in over the block, `out` metres out past it, y0 to y1, UVs in metres over `tile`. */
function edgeSlab(b: MeshBuilder, p: Pt, q: Pt, n: Pt, y0: number, y1: number, inside: number, out: number, tile: number): void {
  const length = Math.hypot(q.x - p.x, q.z - p.z);
  if (length < 1e-6) return;
  const at = (pt: Pt, off: number, y: number): V3 => [pt.x + n.x * off, y, pt.z + n.z * off];
  const [a0, b0, c0, d0] = [at(p, -inside, y0), at(q, -inside, y0), at(q, out, y0), at(p, out, y0)];
  const [a1, b1, c1, d1] = [at(p, -inside, y1), at(q, -inside, y1), at(q, out, y1), at(p, out, y1)];
  const L = length / tile;
  const D = (inside + out) / tile;
  const H = (y1 - y0) / tile;
  b.face([a1, b1, c1, d1], [0, 1, 0], [[0, 0], [L, 0], [L, D], [0, D]]);
  b.face([d0, c0, c1, d1], [n.x, 0, n.z], [[0, 0], [L, 0], [L, H], [0, H]]);
  b.face([a0, b0, c0, d0], [0, -1, 0], [[0, 0], [L, 0], [L, D], [0, D]]);
  b.face([a0, d0, d1, a1], [p.x - q.x, 0, p.z - q.z], [[0, 0], [D, 0], [D, H], [0, H]]);
  b.face([b0, c0, c1, b1], [q.x - p.x, 0, q.z - p.z], [[0, 0], [D, 0], [D, H], [0, H]]);
}

/** An edge cut into stones about `piece` long with a joint between, each laid by `lay`. */
function inStones(p: Pt, q: Pt, piece: number, lay: (a: Pt, c: Pt) => void): void {
  const length = Math.hypot(q.x - p.x, q.z - p.z);
  if (length < 1e-6) return;
  const count = Math.max(1, Math.round(length / piece));
  const half = STONE_SIZES.joint / 2;
  const point = (t: number): Pt => ({ x: p.x + ((q.x - p.x) * t) / length, z: p.z + ((q.z - p.z) * t) / length });
  for (let k = 0; k < count; k++) {
    const t0 = (length * k) / count + (k > 0 ? half : 0);
    const t1 = (length * (k + 1)) / count - (k < count - 1 ? half : 0);
    lay(point(t0), point(t1));
  }
}

/**
 * The raised blocks as built stone: coursed faces, a cut top, a cap course
 * along a platform's open edges, and a nosing with its line of shade on every
 * step's front. What the walker stands on stays `raisedCollider`'s plain
 * block; none of this stands more than a few centimetres off it.
 */
export function raisedLook(floor: SiteFloor, wallTile: number, topTile: number): RaisedLook {
  const faces = new MeshBuilder();
  const tops = new MeshBuilder();
  const trim = new MeshBuilder();
  const shade = new MeshBuilder();
  const S = STONE_SIZES;
  for (const area of floor.raised) {
    const ring = area.points;
    if (ring.length < 3) continue;
    const top = area.height;
    tops.cap(ring, top, true, topTile);
    const sign = Math.sign(ringArea(ring)) || 1;
    const kinds = edgeKinds(floor, area);
    let run = 0;
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!;
      const length = Math.hypot(q.x - p.x, q.z - p.z);
      if (length < 1e-6) return;
      const n = edgeOutward(p, q, sign);
      const below = (pt: Pt) => Math.min(top, floor.groundAt(pt)) - SINK;
      const y0 = below(p);
      const y1 = below(q);
      faces.face(
        [
          [p.x, y0, p.z],
          [q.x, y1, q.z],
          [q.x, top, q.z],
          [p.x, top, p.z],
        ],
        [n.x, 0, n.z],
        [
          [run / wallTile, y0 / wallTile],
          [(run + length) / wallTile, y1 / wallTile],
          [(run + length) / wallTile, top / wallTile],
          [run / wallTile, top / wallTile],
        ],
      );
      run += length;
      const kind = kinds[i]!;
      if (kind !== "cap" && kind !== "nosing") return;
      const cap = kind === "cap";
      const lowest = Math.max(Math.max(y0, y1) + 0.02, top - (cap ? S.capHeight : S.noseHeight));
      inStones(p, q, cap ? S.capLength : S.noseLength, (a, c) =>
        edgeSlab(trim, a, c, n, lowest, top + S.lift, cap ? S.capDepth : S.noseDepth, cap ? S.capOut : S.noseOut, topTile),
      );
      const line = Math.min(S.shadeLine, lowest - Math.max(y0, y1));
      if (line > 0.002) shade.face(upright(p, q, lowest - line, lowest, n, 0.0015), [n.x, 0, n.z]);
    });
  }
  return { faces: faces.build(), tops: tops.build(), trim: trim.build(), shade: shade.build() };
}

/** Lifts every point of a geometry by the height `at` gives under it, in place. */
export function liftOnto(g: BufferGeometry, at: (p: Pt) => number): BufferGeometry {
  const position = g.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const by = at({ x: position.getX(i), z: position.getZ(i) });
    if (by !== 0) position.setY(i, position.getY(i) + by);
  }
  position.needsUpdate = true;
  return g;
}

/** The blocks as one triangle soup for the physics world, or null with none. */
export function raisedCollider(floor: SiteFloor): { vertices: Float32Array; indices: Uint32Array } | null {
  const g = raisedGeometry(floor, 1);
  if (!g) return null;
  const position = g.getAttribute("position");
  const vertices = new Float32Array(position.array as ArrayLike<number>);
  const indices = new Uint32Array(position.count);
  for (let i = 0; i < indices.length; i++) indices[i] = i;
  g.dispose();
  return { vertices, indices };
}

// ------------------------------------------------------------------ the lawn's heights

/** The grid's cells that rise off the flat ground, each as the four corner heights; empty with no grid. */
function risenCells(floor: SiteFloor): { x0: number; z0: number; s: number; h: [number, number, number, number] }[] {
  const grid = floor.grid;
  if (!grid) return [];
  const cells = [];
  const s = grid.spacing;
  for (let r = 0; r + 1 < grid.rows.length; r++) {
    for (let c = 0; c + 1 < grid.rows[0]!.length; c++) {
      const h: [number, number, number, number] = [grid.rows[r]![c]!, grid.rows[r]![c + 1]!, grid.rows[r + 1]![c + 1]!, grid.rows[r + 1]![c]!];
      if (Math.max(...h) <= RISE_MIN) continue;
      cells.push({ x0: grid.origin.x + c * s, z0: grid.origin.z + r * s, s, h });
    }
  }
  return cells;
}

/** Below this the grid counts as the flat ground, which the big ground plane and box already are (m). */
const RISE_MIN = 0.002;

/**
 * The lawn where it rises off the flat ground: the grid's cells at their own
 * heights, `y` above them, facing up, UVs in metres over `tile`. Null with no
 * grid or a flat one. It lies over the flat ground plane, which still runs out
 * to the horizon everywhere else.
 */
export function groundPatch(floor: SiteFloor, y: number, tile: number): BufferGeometry | null {
  const cells = risenCells(floor);
  if (!cells.length) return null;
  const b = new MeshBuilder();
  for (const { x0, z0, s, h } of cells) {
    const corners = [
      [x0, h[0] + y, z0],
      [x0 + s, h[1] + y, z0],
      [x0 + s, h[2] + y, z0 + s],
      [x0, h[3] + y, z0 + s],
    ] as [number, number, number][];
    b.face(corners, [0, 1, 0], corners.map(([x, , z]) => [x / tile, z / tile] as [number, number]));
  }
  return b.build();
}

/** The risen lawn as one triangle soup for the physics world, or null with no grid or a flat one. */
export function groundCollider(floor: SiteFloor): { vertices: Float32Array; indices: Uint32Array } | null {
  const g = groundPatch(floor, 0, 1);
  if (!g) return null;
  const position = g.getAttribute("position");
  const vertices = new Float32Array(position.array as ArrayLike<number>);
  const indices = new Uint32Array(position.count);
  for (let i = 0; i < indices.length; i++) indices[i] = i;
  g.dispose();
  return { vertices, indices };
}

/**
 * Lays a geometry over the lawn: every triangle wider than `step` across the
 * ground is split until none is, inside `bounds` only, then each point is lifted
 * by the height `at` gives under it. Returns a new, unindexed geometry with the
 * same attributes; the one passed in is disposed.
 */
export function drape(g: BufferGeometry, at: (p: Pt) => number, step: number, bounds: { minX: number; maxX: number; minZ: number; maxZ: number }): BufferGeometry {
  const source = g.index ? g.toNonIndexed() : g;
  const names = Object.keys(source.attributes);
  const sizes = names.map((n) => source.getAttribute(n).itemSize);
  const input = names.map((n) => source.getAttribute(n).array as ArrayLike<number>);
  const count = source.getAttribute("position").count;
  const out: number[][] = names.map(() => []);
  const position = names.indexOf("position");
  // A vertex is every attribute's values side by side.
  const vertex = (i: number) => names.map((_, a) => Array.from({ length: sizes[a]! }, (_, k) => input[a]![i * sizes[a]! + k]!));
  const mid = (p: number[][], q: number[][]) => p.map((values, a) => values.map((v, k) => (v + q[a]![k]!) / 2));
  const wide = (p: number[][], q: number[][]) => Math.hypot(p[position]![0]! - q[position]![0]!, p[position]![2]! - q[position]![2]!) > step;
  const overlaps = (t: number[][][]) => {
    const xs = t.map((v) => v[position]![0]!);
    const zs = t.map((v) => v[position]![2]!);
    return Math.max(...xs) >= bounds.minX && Math.min(...xs) <= bounds.maxX && Math.max(...zs) >= bounds.minZ && Math.min(...zs) <= bounds.maxZ;
  };
  const emit = (t: number[][][]) => {
    for (const v of t) v.forEach((values, a) => out[a]!.push(...values));
  };
  const split = (t: number[][][], depth: number) => {
    const [p, q, r] = t as [number[][], number[][], number[][]];
    if (depth >= 12 || !overlaps(t) || !(wide(p, q) || wide(q, r) || wide(r, p))) return emit(t);
    const pq = mid(p, q);
    const qr = mid(q, r);
    const rp = mid(r, p);
    split([p, pq, rp], depth + 1);
    split([pq, q, qr], depth + 1);
    split([rp, qr, r], depth + 1);
    split([pq, qr, rp], depth + 1);
  };
  for (let i = 0; i + 2 < count; i += 3) split([vertex(i), vertex(i + 1), vertex(i + 2)], 0);
  const result = new BufferGeometry();
  names.forEach((n, a) => result.setAttribute(n, new Float32BufferAttribute(out[a]!, sizes[a]!)));
  if (source !== g) source.dispose();
  g.dispose();
  return liftOnto(result, at);
}

/** Where the grid rises off the flat ground, metres; null with no grid or a flat one. */
export function risenBounds(floor: SiteFloor): { minX: number; maxX: number; minZ: number; maxZ: number } | null {
  const cells = risenCells(floor);
  if (!cells.length) return null;
  return {
    minX: Math.min(...cells.map((c) => c.x0)),
    maxX: Math.max(...cells.map((c) => c.x0 + c.s)),
    minZ: Math.min(...cells.map((c) => c.z0)),
    maxZ: Math.max(...cells.map((c) => c.z0 + c.s)),
  };
}
