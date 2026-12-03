import { Vector3 } from "three";
import facts from "../../../../../../../scripts/ocean-plaza-facts.json";

/**
 * The fixed facts of the sunken plaza and the pure arithmetic that places its
 * parametric parts round the floor as the stage grows. The authored set
 * (`scripts/build-ocean-plaza.py`) shares the numbers that matter through
 * `scripts/ocean-plaza-facts.json`; Blender (x, y, z) is Three (x, z, -y).
 *
 * Coordinates are Three ground coordinates in metres, relative to groundY.
 * Bearings are measured from +Z (towards the default camera) round to +X.
 */

/**
 * Where the sun is, as a unit vector from the plaza towards it, as seen from
 * under the water (already bent by the surface). High, a little behind the
 * performer and to the right in the default view. Everything sunlit reads
 * this one vector: the caustic light and its shadow, the drift of the
 * caustic net, the lean of the shafts and the sun's place in the surface.
 */
export const OCEAN_SUN_DIRECTION = Object.freeze(
  new Vector3(0.22, 0.93, -0.3).normalize()
) as Readonly<Vector3>;

/** The plaza lies twelve metres under the surface. */
export const OCEAN_SURFACE_HEIGHT = 12;

/** The plaza floor's top: the performers stand here (relative to groundY). */
export const OCEAN_PLAZA_TOP = 0;
/** The sand round the plaza, from the authored seabed. */
export const OCEAN_SAND_LEVEL = facts.sandLevel;
/** Nothing fixed comes nearer the centre than this. */
export const OCEAN_FIXED_CLEARANCE = facts.fixedClearance;
/** The authored sand is flat out to here, so the plaza may grow onto it. */
export const OCEAN_FLAT_SAND_RADIUS = facts.flatSandRadius;

/** The plaza reaches this far beyond the performers' stage radius. */
export const OCEAN_PLAZA_MARGIN = 2;
/** The mosaic at the centre keeps its size whatever the stage. */
export const OCEAN_MOSAIC_RADIUS = 1.6;
/** Every ring of slabs is this wide; a bigger plaza has more rings. */
export const OCEAN_SLAB_RING_WIDTH = 0.9;
/** Slabs are about this long along their ring. */
export const OCEAN_SLAB_LENGTH = 1.0;

/** Radius of the plaza floor for a stage of the given radius. */
export function oceanPlazaRadius(stageRadius: number): number {
  return stageRadius + OCEAN_PLAZA_MARGIN;
}

export interface OceanSlabRing {
  inner: number;
  outer: number;
  /** Slabs round this ring, so each is about OCEAN_SLAB_LENGTH long. */
  count: number;
}

/**
 * The rings of slabs between the mosaic and the rim. Ring width and slab
 * length stay the same as the plaza grows; only the number of rings and the
 * slabs per ring change. The last ring takes up the remainder so the rim
 * lands exactly on the plaza radius.
 */
export function oceanSlabRings(plazaRadius: number): OceanSlabRing[] {
  const rings: OceanSlabRing[] = [];
  let inner = OCEAN_MOSAIC_RADIUS;
  while (inner < plazaRadius - 1e-6) {
    // Standard rings, with the rim ring taking what is left: between half
    // and one and a half ring widths, so no sliver is ever laid.
    const outer =
      plazaRadius - inner < OCEAN_SLAB_RING_WIDTH * 1.5
        ? plazaRadius
        : inner + OCEAN_SLAB_RING_WIDTH;
    const middle = (inner + outer) / 2;
    rings.push({
      inner,
      outer,
      count: Math.max(6, Math.round((2 * Math.PI * middle) / OCEAN_SLAB_LENGTH)),
    });
    inner = outer;
  }
  return rings;
}

export type OceanEdgeKind = "column" | "coral" | "fan" | "clam" | "kelp";

export interface OceanEdgeItem {
  id: string;
  kind: OceanEdgeKind;
  /** Authored template node in ocean-plaza.glb. */
  template: string;
  /** Degrees from +Z towards +X. */
  bearing: number;
  /** Fixed distance outside the plaza's rim, metres. */
  rimOffset: number;
  /** Extra turn about Y, degrees. */
  yaw: number;
  scale: number;
}

/**
 * Everything standing round the rim. The space straight behind the performer
 * in the default view (bearings 160 to 200) is left to the blue of the reef,
 * so the prop trails read against it, and the front stays low.
 */
export const OCEAN_EDGE_ITEMS: readonly OceanEdgeItem[] = Object.freeze([
  // Broken column stumps of the old plaza, just outside the kerb.
  { id: "column-1", kind: "column", template: "OP_TemplateColumnA", bearing: 56, rimOffset: 1.3, yaw: 10, scale: 1 },
  { id: "column-2", kind: "column", template: "OP_TemplateColumnB", bearing: 116, rimOffset: 1.5, yaw: -30, scale: 1 },
  { id: "column-3", kind: "column", template: "OP_TemplateColumnA", bearing: 148, rimOffset: 1.4, yaw: 40, scale: 1.25 },
  { id: "column-4", kind: "column", template: "OP_TemplateColumnB", bearing: 238, rimOffset: 1.3, yaw: 70, scale: 1 },
  { id: "column-5", kind: "column", template: "OP_TemplateColumnA", bearing: 298, rimOffset: 1.4, yaw: -15, scale: 0.85 },
  // Low coral heads further out.
  { id: "coral-1", kind: "coral", template: "OP_TemplateCoralC", bearing: 28, rimOffset: 2.3, yaw: 0, scale: 0.9 },
  { id: "coral-2", kind: "coral", template: "OP_TemplateCoralA", bearing: 86, rimOffset: 2.2, yaw: 60, scale: 1.2 },
  { id: "coral-3", kind: "coral", template: "OP_TemplateCoralB", bearing: 136, rimOffset: 2.6, yaw: 120, scale: 1.1 },
  { id: "coral-4", kind: "coral", template: "OP_TemplateCoralC", bearing: 208, rimOffset: 2.4, yaw: 200, scale: 1.2 },
  { id: "coral-5", kind: "coral", template: "OP_TemplateCoralA", bearing: 262, rimOffset: 2.1, yaw: 30, scale: 1 },
  { id: "coral-6", kind: "coral", template: "OP_TemplateCoralB", bearing: 326, rimOffset: 2.5, yaw: 90, scale: 0.95 },
  // Sea fans behind the coral, turned broadside to the slow surge.
  { id: "fan-1", kind: "fan", template: "OP_TemplateSeaFanA", bearing: 100, rimOffset: 3.2, yaw: 0, scale: 1 },
  { id: "fan-2", kind: "fan", template: "OP_TemplateSeaFanB", bearing: 132, rimOffset: 3.6, yaw: 20, scale: 1.1 },
  { id: "fan-3", kind: "fan", template: "OP_TemplateSeaFanA", bearing: 214, rimOffset: 3.4, yaw: -10, scale: 1.15 },
  { id: "fan-4", kind: "fan", template: "OP_TemplateSeaFanB", bearing: 252, rimOffset: 3.1, yaw: 15, scale: 1 },
  // Giant clams half buried in the sand drift.
  { id: "clam-1", kind: "clam", template: "OP_TemplateClam", bearing: 322, rimOffset: 0.9, yaw: 30, scale: 1 },
  { id: "clam-2", kind: "clam", template: "OP_TemplateClam", bearing: 72, rimOffset: 1.0, yaw: -50, scale: 0.8 },
  { id: "clam-3", kind: "clam", template: "OP_TemplateClam", bearing: 192, rimOffset: 1.1, yaw: 10, scale: 0.9 },
  // Kelp, tallest and furthest out.
  { id: "kelp-1", kind: "kelp", template: "OP_TemplateKelp", bearing: 74, rimOffset: 4.4, yaw: 0, scale: 1 },
  { id: "kelp-2", kind: "kelp", template: "OP_TemplateKelp", bearing: 108, rimOffset: 4.8, yaw: 80, scale: 1.15 },
  { id: "kelp-3", kind: "kelp", template: "OP_TemplateKelp", bearing: 150, rimOffset: 5.2, yaw: 160, scale: 1.1 },
  { id: "kelp-4", kind: "kelp", template: "OP_TemplateKelp", bearing: 222, rimOffset: 5.0, yaw: 40, scale: 1.2 },
  { id: "kelp-5", kind: "kelp", template: "OP_TemplateKelp", bearing: 248, rimOffset: 4.6, yaw: 200, scale: 1 },
  { id: "kelp-6", kind: "kelp", template: "OP_TemplateKelp", bearing: 284, rimOffset: 4.4, yaw: 120, scale: 0.9 },
]);

/** The clam the bubble string rises from. */
export const OCEAN_BUBBLE_CLAM_ID = "clam-2";

export interface OceanGroundPlacement {
  x: number;
  z: number;
  /** Rotation about Y. */
  yaw: number;
}

const DEG = Math.PI / 180;

/** Where an edge item stands for a plaza of the given radius. */
export function oceanEdgePlacement(
  item: Pick<OceanEdgeItem, "bearing" | "rimOffset" | "yaw">,
  plazaRadius: number
): OceanGroundPlacement {
  const bearing = item.bearing * DEG;
  const distance = plazaRadius + item.rimOffset;
  return {
    x: Math.sin(bearing) * distance,
    z: Math.cos(bearing) * distance,
    yaw: bearing + item.yaw * DEG,
  };
}

/** The boat on the surface: off to the left, a little behind the plaza. */
export const OCEAN_BOAT_POSITION = Object.freeze({ x: -7, z: -9 });
/** The boat's heading about Y. */
export const OCEAN_BOAT_YAW = 0.5;
/** Hull length and beam, for the shadow it throws through the water. */
export const OCEAN_BOAT_LENGTH = 7.5;
export const OCEAN_BOAT_BEAM = 2.4;

/** The ray glides round this circle, far off, and this high. */
export const OCEAN_RAY_ORBIT_RADIUS = 23;
export const OCEAN_RAY_HEIGHT = 4.5;
/** Seconds for one lap. */
export const OCEAN_RAY_LAP_SECONDS = 95;

/**
 * Where the sunlight lands from a point on the surface: follow the sun's
 * vector down from (x, surface, z) to the floor. The boat's shadow and the
 * shaft under it sit here.
 */
export function oceanSunFootprint(
  x: number,
  z: number,
  fromHeight = OCEAN_SURFACE_HEIGHT,
  toHeight = OCEAN_PLAZA_TOP
): { x: number; z: number } {
  const drop = (fromHeight - toHeight) / OCEAN_SUN_DIRECTION.y;
  return {
    x: x - OCEAN_SUN_DIRECTION.x * drop,
    z: z - OCEAN_SUN_DIRECTION.z * drop,
  };
}

/** The ray's place at time `seconds`; it holds still with motion off. */
export function oceanRayPosition(
  seconds: number,
  motionScale: number
): { x: number; y: number; z: number; heading: number } {
  const t = motionScale <= 0 ? 0.62 : (seconds / OCEAN_RAY_LAP_SECONDS) % 1;
  const angle = Math.PI * 2 * t;
  const radius = OCEAN_RAY_ORBIT_RADIUS + Math.sin(angle * 3) * 2;
  return {
    x: Math.sin(angle) * radius,
    y: OCEAN_RAY_HEIGHT + Math.sin(angle * 2) * 0.8,
    z: Math.cos(angle) * radius,
    // Moving anticlockwise seen from above: the heading is the tangent.
    heading: angle + Math.PI / 2,
  };
}

/** Where the authored arch stands: centre distance from the build script. */
export const OCEAN_ARCH_CENTRE_DISTANCE = 27;

/**
 * Runtime reshaping of an authored set node. Each node's origin sits at its
 * own centre (the GLB is quantised), so scaling and turning happen in place;
 * `orbit` then swings the node about the plaza centre and sets its distance.
 */
export interface OceanSetReshape {
  /** Scale in place, per axis. */
  scale: readonly [number, number, number];
  /** Swing about the plaza centre: degrees added to the bearing, and new centre distance. */
  orbit?: { turnDeg: number; distance: number };
  /** Estimated nearest distance from the plaza centre after the reshape. */
  nearestAfter(authoredNearest: number): number;
}

/**
 * Seen from the default camera, nineteen metres in front of the centre, the
 * authored reef stood forty metres away and only two or three metres tall:
 * the water swallowed it. The runtime lifts the reef heads and swings a
 * slightly larger arch in to twenty-three metres, off to the performer's
 * right so the band behind the hands stays open water.
 */
const ARCH_GROW = 1.12;
const ARCH_ORBIT = { turnDeg: -22, distance: 23 };

export const OCEAN_SET_RESHAPE: Readonly<Record<string, OceanSetReshape>> = {
  OP_Arch: {
    scale: [ARCH_GROW, ARCH_GROW, ARCH_GROW],
    orbit: ARCH_ORBIT,
    // The arch's inner face keeps its depth below the centre, grown.
    nearestAfter: (nearest) =>
      ARCH_ORBIT.distance - ARCH_GROW * (OCEAN_ARCH_CENTRE_DISTANCE - nearest),
  },
  OP_Reef: { scale: [1, 1.8, 1], nearestAfter: (n) => n },
  OP_FarReef: { scale: [1, 1.6, 1], nearestAfter: (n) => n },
};
