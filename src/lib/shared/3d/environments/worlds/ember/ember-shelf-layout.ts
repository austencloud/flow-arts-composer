import { Vector3 } from "three";

import river from "./ember-basalt-shelf-river.json";

/**
 * The fixed facts of the Ember basalt shelf and the pure arithmetic that
 * places its parametric parts. The flank, the river's gorge and the summit are
 * authored in Blender (`scripts/build-ember-basalt-shelf.py`), which also
 * writes the river's centreline to `ember-basalt-shelf-river.json`; this module
 * reads that file so the lava, its light and the gorge agree.
 *
 * Coordinates are the world's own, relative to the shelf top: y = 0 is where
 * the performers' feet stand.
 */

export interface EmberRiverPoint {
  x: number;
  z: number;
  /** Lava surface height above the shelf top (negative: below it). */
  y: number;
}

/** The river, head (upslope, back right) to tail (down in the valley). */
export const EMBER_RIVER_POINTS: readonly EmberRiverPoint[] = Object.freeze(
  (river.points as [number, number, number][]).map(([x, z, y]) => ({ x, z, y }))
);
/** Half the molten channel's width, in metres. */
export const EMBER_RIVER_HALF_WIDTH: number = river.halfWidth;

/** The river point nearest the stage centre, where its light comes from. */
export const EMBER_RIVER_NEAREST: Readonly<EmberRiverPoint> = Object.freeze(
  EMBER_RIVER_POINTS.reduce((best, point) =>
    Math.hypot(point.x, point.z) < Math.hypot(best.x, best.z) ? point : best
  )
);

/**
 * How high above the horizon the lava's key light stands. The lava is below
 * the shelf, but light from below the shelf's lip could never reach its top;
 * the glow of the hot air over the river is what lights it, from just above
 * the rim. Nine degrees throws a long shadow across the columns.
 */
export const EMBER_LAVA_LIGHT_ELEVATION = (9 * Math.PI) / 180;

/**
 * Where the lava light comes from, as a unit vector from the stage towards it:
 * the bearing of the river's nearest reach, nine degrees up. Everything lit by
 * the lava reads this one vector: the shadow-casting key light, the warm rim on
 * the column edges, the bank light and the shimmer above the river.
 */
export const EMBER_LAVA_LIGHT_DIRECTION = Object.freeze(
  new Vector3(
    EMBER_RIVER_NEAREST.x,
    0,
    EMBER_RIVER_NEAREST.z
  )
    .normalize()
    .multiplyScalar(Math.cos(EMBER_LAVA_LIGHT_ELEVATION))
    .setY(Math.sin(EMBER_LAVA_LIGHT_ELEVATION))
    .normalize()
) as Readonly<Vector3>;

/**
 * The weak cool fill, the colour of moonlit ash, from the side away from the
 * lava and higher up.
 */
export const EMBER_ASH_FILL_DIRECTION = Object.freeze(
  new Vector3(
    -EMBER_LAVA_LIGHT_DIRECTION.x * 0.8,
    0.62,
    -EMBER_LAVA_LIGHT_DIRECTION.z * 0.8 - 0.35
  ).normalize()
) as Readonly<Vector3>;

/** The one wind every plume, smoke column and spark leans with (towards). */
export const EMBER_WIND_DIRECTION = Object.freeze(
  new Vector3(0.82, 0, 0.57).normalize()
) as Readonly<Vector3>;

/** The summit crater, as authored (x, z) and its rim height above the shelf. */
export const EMBER_SUMMIT = Object.freeze({ x: 480, z: 1316, rimHeight: 262 });

// ---------------------------------------------------------------- the shelf

/** Corner-to-centre radius of a column top, metres. Never scales. */
export const EMBER_COLUMN_RADIUS = 0.36;
/** The hex grid's turn about Y, so its rows never line up with the camera. */
export const EMBER_COLUMN_GRID_ANGLE = (17 * Math.PI) / 180;
/** Depth of every column below the shelf top: deep enough to meet the bench. */
export const EMBER_COLUMN_DEPTH = 1.6;
/** The intact shelf reaches this far beyond the performers' stage radius. */
export const EMBER_RIM_MARGIN = 1.2;
/** Width of the ragged band where the columns break and step down. */
export const EMBER_RIM_BAND = 1.5;
/** The rubble bench the column field stands on stops here (authored). */
export const EMBER_BENCH_RADIUS = 18.6;
/** Broken columns continue past the rim to this radius at most. */
export const EMBER_FIELD_OUTER_RADIUS = 18.2;
/** Tall broken columns stand this far outside the rim. */
export const EMBER_POST_OFFSET = 0.65;

/**
 * The tall columns left standing at the rim: bearing (radians from the opening
 * view's forward, +Z, towards its right, -X) and height above the shelf top. All stand in
 * the back half, so none crowds the opening view, and none straight behind the
 * performer, where the trails need a clear background.
 */
const POSTS: readonly { bearing: number; height: number; lean: number }[] = [
  { bearing: (57 * Math.PI) / 180, height: 1.55, lean: -0.04 },
  { bearing: (-36 * Math.PI) / 180, height: 0.8, lean: 0.08 },
  { bearing: (-83 * Math.PI) / 180, height: 2.05, lean: -0.03 },
];

/** Radius of the intact shelf for a stage of the given radius. */
export function emberShelfRimRadius(stageRadius: number): number {
  return stageRadius + EMBER_RIM_MARGIN;
}

export interface EmberPostPlacement {
  x: number;
  z: number;
  height: number;
  lean: number;
  bearing: number;
}

/** The tall rim posts, each at its own fixed distance outside the rim. */
export function emberPostPlacements(rimRadius: number): EmberPostPlacement[] {
  const radius = rimRadius + EMBER_POST_OFFSET;
  return POSTS.map(({ bearing, height, lean }) => ({
    x: -Math.sin(bearing) * radius,
    z: Math.cos(bearing) * radius,
    height,
    lean,
    bearing,
  }));
}

export interface EmberPostColumn {
  x: number;
  z: number;
  /** Top height above the shelf top; the top is snapped at an angle. */
  height: number;
  tilt: number;
  tiltAxis: number;
  tone: number;
}

/**
 * Each tall post is a small cluster of columns that did not break away: the
 * tallest at the post's place, its neighbours lower, every top snapped at its
 * own angle. Neighbours stand only on the outer side, so none crosses the rim.
 */
export function emberPostClusters(rimRadius: number): EmberPostColumn[][] {
  const spacing = EMBER_COLUMN_RADIUS * Math.sqrt(3);
  return emberPostPlacements(rimRadius).map((post, postIndex) => {
    const outward = { x: post.x / Math.hypot(post.x, post.z), z: post.z / Math.hypot(post.x, post.z) };
    const members: EmberPostColumn[] = [
      {
        x: post.x,
        z: post.z,
        height: post.height,
        tilt: 0.16 + emberCellRandom(postIndex, 0, 21) * 0.14,
        tiltAxis: emberCellRandom(postIndex, 0, 22) * Math.PI * 2,
        tone: 0.25,
      },
    ];
    for (let k = 0; k < 6; k += 1) {
      const angle = EMBER_COLUMN_GRID_ANGLE + (k * Math.PI) / 3;
      const dx = Math.cos(angle) * spacing;
      const dz = Math.sin(angle) * spacing;
      if ((dx * outward.x + dz * outward.z) / spacing < -0.2) continue;
      const roll = emberCellRandom(postIndex, k + 1, 23);
      if (roll < 0.2) continue;
      members.push({
        x: post.x + dx,
        z: post.z + dz,
        height: post.height * (0.3 + roll * 0.55),
        tilt: 0.12 + emberCellRandom(postIndex, k + 1, 24) * 0.22,
        tiltAxis: emberCellRandom(postIndex, k + 1, 25) * Math.PI * 2,
        tone: 0.15 + emberCellRandom(postIndex, k + 1, 26) * 0.45,
      });
    }
    // A lower outer step: two or three stubs beyond the first ring, so each post
    // reads as a broken stair of columns, not one block.
    for (let k = 0; k < 3; k += 1) {
      const angle = Math.atan2(outward.z, outward.x) + (k - 1) * 0.55;
      const reach = spacing * (1.9 + emberCellRandom(postIndex, k + 9, 27) * 0.25);
      if (emberCellRandom(postIndex, k + 9, 28) < 0.15) continue;
      members.push({
        x: post.x + Math.cos(angle) * reach,
        z: post.z + Math.sin(angle) * reach,
        height: post.height * (0.15 + emberCellRandom(postIndex, k + 9, 29) * 0.3),
        tilt: 0.18 + emberCellRandom(postIndex, k + 9, 30) * 0.2,
        tiltAxis: emberCellRandom(postIndex, k + 9, 31) * Math.PI * 2,
        tone: 0.1 + emberCellRandom(postIndex, k + 9, 32) * 0.5,
      });
    }
    return members;
  });
}

export type EmberColumnKind = "stage" | "rim" | "broken";

export interface EmberColumnPlacement {
  x: number;
  z: number;
  /** Top height relative to the shelf top. */
  top: number;
  /** Small tilt of the top, radians, about a horizontal axis at `tiltAxis`. */
  tilt: number;
  tiltAxis: number;
  /** Footprint scale; under 1 opens a dark joint against its neighbours. */
  scale: number;
  /** 0 dark basalt to 1 ashy. */
  tone: number;
  kind: EmberColumnKind;
}

/** A stable per-cell random in [0, 1): a column keeps its look as the stage grows. */
export function emberCellRandom(q: number, r: number, salt: number): number {
  let h = Math.imul(q | 0, 374761393) ^ Math.imul(r | 0, 668265263) ^ Math.imul(salt | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const SQRT3 = Math.sqrt(3);

/** Smooth value noise in [0, 1] over the shelf, about 2.5 m across. */
export function emberTerraceNoise(x: number, z: number): number {
  const u = x / 2.5;
  const v = z / 2.5;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fu = u - i;
  const fv = v - j;
  const su = fu * fu * (3 - 2 * fu);
  const sv = fv * fv * (3 - 2 * fv);
  const a = emberCellRandom(i, j, 9);
  const b = emberCellRandom(i + 1, j, 9);
  const c = emberCellRandom(i, j + 1, 9);
  const e = emberCellRandom(i + 1, j + 1, 9);
  return (a * (1 - su) + b * su) * (1 - sv) + (c * (1 - su) + e * su) * sv;
}

/** Centre of hex cell (q, r) in the world's xz plane. */
export function emberCellCentre(q: number, r: number): { x: number; z: number } {
  // Pointy-top axial layout, then the grid's own turn.
  const a = EMBER_COLUMN_RADIUS;
  const gx = a * SQRT3 * (q + r / 2);
  const gz = a * 1.5 * r;
  const c = Math.cos(EMBER_COLUMN_GRID_ANGLE);
  const s = Math.sin(EMBER_COLUMN_GRID_ANGLE);
  return { x: gx * c - gz * s, z: gx * s + gz * c };
}

/**
 * Every column of the field for a rim of the given radius: intact inside the
 * rim, breaking and stepping down across the rim band, broken and low beyond
 * it out to `outerRadius`. Column size never changes; a bigger stage is more
 * columns.
 */
export function planEmberColumnField(
  rimRadius: number,
  outerRadius: number = EMBER_FIELD_OUTER_RADIUS
): EmberColumnPlacement[] {
  const a = EMBER_COLUMN_RADIUS;
  // The broken apron stops at the bench edge, but the rim band always fits,
  // so the edge keeps its shape on the largest stage too.
  const outer = Math.max(
    Math.min(EMBER_FIELD_OUTER_RADIUS, outerRadius),
    rimRadius + EMBER_RIM_BAND
  );
  const span = Math.ceil(outer / (a * 1.5)) + 2;
  const placements: EmberColumnPlacement[] = [];
  for (let r = -span; r <= span; r += 1) {
    for (let q = -span * 2; q <= span * 2; q += 1) {
      const { x, z } = emberCellCentre(q, r);
      const d = Math.hypot(x, z);
      if (d - a > outer) continue;
      const n1 = emberCellRandom(q, r, 1);
      const n2 = emberCellRandom(q, r, 2);
      const n3 = emberCellRandom(q, r, 3);
      const n4 = emberCellRandom(q, r, 4);
      const tiltAxis = n4 * Math.PI * 2;
      if (d + a * 0.5 <= rimRadius) {
        placements.push({
          x,
          z,
          // A few millimetres either way, so the light catches each edge apart.
          top: (n1 - 0.5) * 0.008,
          tilt: (n2 - 0.5) * 0.04,
          tiltAxis,
          scale: 0.955 + n3 * 0.04,
          tone: 0.05 + n2 * 0.55,
          kind: "stage",
        });
        continue;
      }
      const t = (d - rimRadius) / EMBER_RIM_BAND;
      if (t <= 1) {
        // The rim breaks raggedly: some columns stand on, some are gone.
        if (n3 < 0.1) continue;
        const keeps = n3 > 0.82 && t < 0.7;
        placements.push({
          x,
          z,
          top: keeps ? -0.01 - n1 * 0.03 : -(0.06 + 0.42 * t + n1 * 0.16),
          tilt: (n2 - 0.5) * (keeps ? 0.05 : 0.11),
          tiltAxis,
          scale: 0.93 + n3 * 0.05,
          tone: 0.25 + n2 * 0.35,
          kind: "rim",
        });
        continue;
      }
      // Beyond the band the columns carry on as a lower pavement, fitted and
      // stepping down in terraces towards the bench edge, so the shelf reads
      // as one column field breaking away rather than as scattered blocks.
      if (n3 < 0.07) continue;
      const beyond = d - rimRadius - EMBER_RIM_BAND;
      const terrace = Math.round(emberTerraceNoise(x, z) * 3) / 3;
      placements.push({
        x,
        z,
        top: Math.max(-0.74, -(0.34 + terrace * 0.2 + beyond * 0.025) + (n1 - 0.5) * 0.03),
        tilt: (n2 - 0.5) * 0.05,
        tiltAxis,
        scale: 0.93 + n3 * 0.045,
        tone: 0.3 + n2 * 0.4,
        kind: "broken",
      });
    }
  }
  return placements;
}

// ---------------------------------------------------------------- the fixed world

/** Distance from the stage centre to the river's near (molten) edge. */
export function emberRiverNearBankDistance(): number {
  return EMBER_RIVER_POINTS.reduce(
    (nearest, point) =>
      Math.min(nearest, Math.hypot(point.x, point.z) - EMBER_RIVER_HALF_WIDTH),
    Infinity
  );
}

/** River points within `radius` of the stage centre (sparks, shimmer, smoke). */
export function emberRiverPointsWithin(radius: number): EmberRiverPoint[] {
  return EMBER_RIVER_POINTS.filter(
    (point) => Math.hypot(point.x, point.z) <= radius
  );
}

/** The river point nearest a place on the flank. */
function riverPointNear(x: number, z: number): EmberRiverPoint {
  return EMBER_RIVER_POINTS.reduce((best, point) =>
    Math.hypot(point.x - x, point.z - z) < Math.hypot(best.x - x, best.z - z) ? point : best
  );
}

/** Thin smoke columns: two off the river, one off a cooling flow on the flank. */
export const EMBER_SMOKE_SOURCES: readonly { x: number; y: number; z: number; height: number }[] =
  Object.freeze([
    { ...pick(riverPointNear(-30, 80)), height: 34 },
    { ...pick(riverPointNear(-56, -38)), height: 42 },
    { x: 46, y: 3, z: 70, height: 28 },
  ]);

function pick(point: EmberRiverPoint): { x: number; y: number; z: number } {
  return { x: point.x, y: point.y, z: point.z };
}
