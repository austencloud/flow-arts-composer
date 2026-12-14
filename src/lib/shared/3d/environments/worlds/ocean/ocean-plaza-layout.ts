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

/**
 * What stands round the rim. Clusters are rock with coral growing on it,
 * up to about chest height; drums and the fallen column are the plaza's own
 * broken stone; patches are low rock, rubble, sea grass and small coral on
 * the sand between the plaza and the fixed reef.
 */
export type OceanEdgeKind = "cluster" | "drum" | "fallen" | "patch";

export interface OceanEdgeItem {
  id: string;
  kind: OceanEdgeKind;
  /** Template node in ocean-reef-near.glb. */
  template: string;
  /** Degrees from +Z towards +X. */
  bearing: number;
  /** Fixed distance outside the plaza's rim, metres. */
  rimOffset: number;
  /** Extra turn about Y, degrees. */
  yaw: number;
  scale: number;
  /**
   * Degrees the item is tipped over about its own X axis before the turn:
   * 90 lays a standing drum on its side. With it, `lift` raises the item
   * (metres) so it rests in the sand rather than half under it.
   */
  tilt?: number;
  lift?: number;
}

/** Kinds that stay low enough to sit straight behind the performer. */
export const OCEAN_LOW_EDGE_KINDS: ReadonlySet<OceanEdgeKind> = new Set(["patch", "fallen"]);

/**
 * Groups with gaps between them, not an even ring, so the performer is
 * seen through the gaps from every side. The band straight behind the
 * performer in the default view (bearings 155 to 205) holds only low
 * patches, so the prop trails read against the water; the front stays low.
 */
export const OCEAN_EDGE_ITEMS: readonly OceanEdgeItem[] = Object.freeze([
  // Coral clusters, biggest about chest height.
  { id: "cluster-a", kind: "cluster", template: "OR_TemplateClusterA", bearing: 98, rimOffset: 2.3, yaw: 0, scale: 1 },
  { id: "cluster-b", kind: "cluster", template: "OR_TemplateClusterB", bearing: 232, rimOffset: 2.3, yaw: 25, scale: 1 },
  { id: "cluster-c", kind: "cluster", template: "OR_TemplateClusterC", bearing: 136, rimOffset: 2.4, yaw: -20, scale: 1 },
  { id: "cluster-d", kind: "cluster", template: "OR_TemplateClusterD", bearing: 272, rimOffset: 2.0, yaw: 10, scale: 1.1 },
  { id: "cluster-e", kind: "cluster", template: "OR_TemplateClusterE", bearing: 38, rimOffset: 1.6, yaw: 0, scale: 1 },
  { id: "cluster-f", kind: "cluster", template: "OR_TemplateClusterF", bearing: 318, rimOffset: 2.5, yaw: -15, scale: 1 },
  // The plaza's broken stone: one drum still standing, one rolled onto its
  // side, one column down. Standing, drum A was seen from the default side
  // with its back to the sun and drew as a dark box; on its side its
  // rounded top takes the light from every side.
  { id: "drum-a", kind: "drum", template: "OR_TemplateDrumA", bearing: 64, rimOffset: 1.0, yaw: 20, scale: 1, tilt: 90, lift: 0.36 },
  { id: "drum-b", kind: "drum", template: "OR_TemplateDrumB", bearing: 210, rimOffset: 1.2, yaw: -40, scale: 1 },
  { id: "fallen-column", kind: "fallen", template: "OR_TemplateFallenColumn", bearing: 156, rimOffset: 2.5, yaw: 12, scale: 1 },
  // Low ground between the plaza and the reef: no empty plain.
  { id: "patch-1", kind: "patch", template: "OR_TemplatePatchRocks", bearing: 182, rimOffset: 4.6, yaw: 0, scale: 1 },
  { id: "patch-2", kind: "patch", template: "OR_TemplatePatchGrass", bearing: 166, rimOffset: 7.2, yaw: 40, scale: 1 },
  { id: "patch-3", kind: "patch", template: "OR_TemplatePatchHeads", bearing: 200, rimOffset: 6.2, yaw: 120, scale: 1 },
  { id: "patch-4", kind: "patch", template: "OR_TemplatePatchRubble", bearing: 118, rimOffset: 5.6, yaw: 200, scale: 1 },
  { id: "patch-5", kind: "patch", template: "OR_TemplatePatchGrass", bearing: 252, rimOffset: 5.0, yaw: 80, scale: 1.1 },
  { id: "patch-6", kind: "patch", template: "OR_TemplatePatchRocks", bearing: 300, rimOffset: 5.6, yaw: 150, scale: 0.9 },
  { id: "patch-7", kind: "patch", template: "OR_TemplatePatchHeads", bearing: 76, rimOffset: 6.4, yaw: 300, scale: 1.1 },
  { id: "patch-8", kind: "patch", template: "OR_TemplatePatchRubble", bearing: 18, rimOffset: 3.6, yaw: 30, scale: 0.9 },
  { id: "patch-9", kind: "patch", template: "OR_TemplatePatchGrass", bearing: 342, rimOffset: 4.0, yaw: 250, scale: 0.9 },
  { id: "patch-10", kind: "patch", template: "OR_TemplatePatchHeads", bearing: 216, rimOffset: 9.2, yaw: 10, scale: 1.2 },
  { id: "patch-11", kind: "patch", template: "OR_TemplatePatchRubble", bearing: 146, rimOffset: 9.4, yaw: 90, scale: 1.2 },
  { id: "patch-12", kind: "patch", template: "OR_TemplatePatchGrass", bearing: 100, rimOffset: 9.0, yaw: 170, scale: 1.2 },
  { id: "patch-13", kind: "patch", template: "OR_TemplatePatchRocks", bearing: 36, rimOffset: 8.8, yaw: 60, scale: 1.1 },
  { id: "patch-14", kind: "patch", template: "OR_TemplatePatchHeads", bearing: 286, rimOffset: 9.4, yaw: 220, scale: 1.1 },
  // More low life on the open sand, thickest near the rim: the camera's own
  // side (the widest view looks across it) and the left of the default view.
  { id: "patch-15", kind: "patch", template: "OR_TemplatePatchRubble", bearing: 352, rimOffset: 1.7, yaw: 0, scale: 0.8 },
  { id: "patch-16", kind: "patch", template: "OR_TemplatePatchGrass", bearing: 8, rimOffset: 6.2, yaw: 70, scale: 1.2 },
  { id: "patch-17", kind: "patch", template: "OR_TemplatePatchRocks", bearing: 328, rimOffset: 8.0, yaw: 130, scale: 1.1 },
  { id: "patch-18", kind: "patch", template: "OR_TemplatePatchHeads", bearing: 24, rimOffset: 10.4, yaw: 200, scale: 1.2 },
  { id: "patch-19", kind: "patch", template: "OR_TemplatePatchGrass", bearing: 336, rimOffset: 10.8, yaw: 280, scale: 1.3 },
  { id: "patch-20", kind: "patch", template: "OR_TemplatePatchRocks", bearing: 54, rimOffset: 5.2, yaw: 20, scale: 1 },
  { id: "patch-21", kind: "patch", template: "OR_TemplatePatchGrass", bearing: 312, rimOffset: 2.0, yaw: 160, scale: 0.8 },
  { id: "patch-22", kind: "patch", template: "OR_TemplatePatchRubble", bearing: 238, rimOffset: 7.6, yaw: 90, scale: 1.2 },
  { id: "patch-23", kind: "patch", template: "OR_TemplatePatchHeads", bearing: 262, rimOffset: 9.8, yaw: 310, scale: 1.2 },
  { id: "patch-24", kind: "patch", template: "OR_TemplatePatchGrass", bearing: 226, rimOffset: 3.2, yaw: 210, scale: 0.9 },
  { id: "patch-25", kind: "patch", template: "OR_TemplatePatchRocks", bearing: 128, rimOffset: 3.0, yaw: 45, scale: 0.9 },
  { id: "patch-26", kind: "patch", template: "OR_TemplatePatchGrass", bearing: 84, rimOffset: 10.6, yaw: 120, scale: 1.2 },
  { id: "patch-27", kind: "patch", template: "OR_TemplatePatchRubble", bearing: 192, rimOffset: 10.6, yaw: 15, scale: 1.1 },
  { id: "patch-28", kind: "patch", template: "OR_TemplatePatchHeads", bearing: 300, rimOffset: 2.4, yaw: 75, scale: 0.85 },
  { id: "patch-29", kind: "patch", template: "OR_TemplatePatchRubble", bearing: 64, rimOffset: 8.6, yaw: 240, scale: 1 },
]);

/**
 * Low patches on the open sand beyond every stage's reach (every piece of
 * them 16 to 25 m from the centre), fixed in place: the near reef's patch templates, so they cost
 * no draws of their own. Thickest on the camera's side, which the widest
 * view looks across.
 */
export interface OceanFieldPatch {
  template: string;
  /** Degrees from +Z towards +X. */
  bearing: number;
  /** From the plaza's centre, metres. */
  distance: number;
  /** Turn about Y, degrees. */
  yaw: number;
  scale: number;
}

export const OCEAN_FIELD_PATCHES: readonly OceanFieldPatch[] = Object.freeze([
  { template: "OR_TemplatePatchGrass", bearing: -42, distance: 18.6, yaw: 20, scale: 1.2 },
  { template: "OR_TemplatePatchRubble", bearing: -28, distance: 21.5, yaw: 140, scale: 1.3 },
  { template: "OR_TemplatePatchRocks", bearing: -14, distance: 18.2, yaw: 260, scale: 1.1 },
  { template: "OR_TemplatePatchGrass", bearing: -6, distance: 20.6, yaw: 80, scale: 1.4 },
  { template: "OR_TemplatePatchHeads", bearing: 6, distance: 18.6, yaw: 200, scale: 1.2 },
  { template: "OR_TemplatePatchRubble", bearing: 14, distance: 22.2, yaw: 310, scale: 1.2 },
  { template: "OR_TemplatePatchGrass", bearing: 26, distance: 18.4, yaw: 40, scale: 1.1 },
  { template: "OR_TemplatePatchRocks", bearing: 40, distance: 20.8, yaw: 170, scale: 1.3 },
  { template: "OR_TemplatePatchHeads", bearing: 56, distance: 17.8, yaw: 90, scale: 1.1 },
  { template: "OR_TemplatePatchGrass", bearing: 76, distance: 21.8, yaw: 230, scale: 1.2 },
  { template: "OR_TemplatePatchRubble", bearing: 96, distance: 18.6, yaw: 10, scale: 1.1 },
  { template: "OR_TemplatePatchRocks", bearing: 250, distance: 18.2, yaw: 300, scale: 1.1 },
  { template: "OR_TemplatePatchGrass", bearing: 268, distance: 22.0, yaw: 120, scale: 1.3 },
  { template: "OR_TemplatePatchRubble", bearing: 290, distance: 18.8, yaw: 60, scale: 1.2 },
  { template: "OR_TemplatePatchHeads", bearing: 306, distance: 22.4, yaw: 180, scale: 1.2 },
  { template: "OR_TemplatePatchGrass", bearing: 322, distance: 18.6, yaw: 280, scale: 1.2 },
]);

/** Bubbles rise from a crack in this cluster's rock. */
export const OCEAN_BUBBLE_SOURCE_ID = "cluster-c";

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
