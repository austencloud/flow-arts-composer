import { Vector3 } from "three";

import layout from "../../../../../../../scripts/forest-clearing-layout.json";

/**
 * Where everything in the Forest clearing stands, shared with the Blender
 * build (`scripts/build-forest-clearing.py` reads the same JSON).
 *
 * Two kinds of thing (Austen, 2026-11-25: the stage grows with the cast):
 * - Fixed things (the great old trees, the three woodland depths behind them)
 *   stand clear of a 16 m stage radius, so the largest cast never dances into
 *   them.
 * - Edge things (the stone ring, the ferns and roots, the campfire with its
 *   rocks and benches, the lantern poles) keep their own distance from the
 *   floor's rim and move out with it, so a solo floor and a twelve-metre floor
 *   both sit in a furnished clearing.
 *
 * Coordinates are Three.js ground metres: x to the right of the opening view,
 * z toward the opening camera. Angles are degrees from +z toward +x, about the
 * stage centre. The viewer opens from +z looking toward -z
 * (`DEFAULT_VIEWER_FRONT_STAGE_CAMERA_Z_SIGN`), so 180 degrees is straight
 * behind the performer and -90 is the left of the frame.
 */
export const FOREST_CLEARING_LAYOUT = layout;
export const FOREST_FIXED_CLEARANCE = layout.fixedClearance;

const DEG = Math.PI / 180;

export type ForestEdgeId = keyof typeof layout.edge;

export interface ForestEdgeItem {
  angle: number;
  rimOffset: number;
}

export interface ForestGroundPlacement {
  x: number;
  z: number;
  /** Rotation about Y: the item's local +z points away from the stage. */
  yaw: number;
}

/** The movable models in the clearing GLB, by node name. */
export const FOREST_EDGE_NODES = {
  firePit: "ForestEdge_FirePit",
  benchA: "ForestEdge_BenchA",
  benchB: "ForestEdge_BenchB",
  lanternA: "ForestEdge_LanternA",
  lanternB: "ForestEdge_LanternB",
  lanternC: "ForestEdge_LanternC",
} as const;

export const FOREST_LANTERN_IDS = ["lanternA", "lanternB", "lanternC"] as const;

/**
 * The floor's radius for a stage of the given size: it holds the cast and
 * never shrinks below a small clearing.
 */
export function forestFloorRadius(width = 6, depth = 6): number {
  return Math.max(
    layout.floor.minimumRadius,
    Math.max(width, depth) / 2 + layout.floor.rimPadding
  );
}

/** Unit vector along the ground at an angle (degrees from +z toward +x). */
export function forestGroundDirection(angleDegrees: number): Vector3 {
  const angle = angleDegrees * DEG;
  return new Vector3(Math.sin(angle), 0, Math.cos(angle));
}

/** Where an edge item stands for a floor of the given radius. */
export function forestEdgePlacement(
  item: ForestEdgeItem,
  rimRadius: number,
  zOffset = 0
): ForestGroundPlacement {
  const angle = item.angle * DEG;
  const distance = rimRadius + item.rimOffset;
  return {
    x: Math.sin(angle) * distance,
    z: zOffset + Math.cos(angle) * distance,
    yaw: angle,
  };
}

/** A point in an edge item's frame (x along the rim, z away from the stage). */
export function forestEdgeLocalToGround(
  placement: ForestGroundPlacement,
  local: readonly [number, number]
): [number, number] {
  const cos = Math.cos(placement.yaw);
  const sin = Math.sin(placement.yaw);
  return [
    placement.x + local[0] * cos + local[1] * sin,
    placement.z - local[0] * sin + local[1] * cos,
  ];
}

/**
 * The fire owns one direction: from the stage centre toward the fire pit,
 * low and to the left of the opening view, so the performer's shadow runs
 * away from it across the floor toward the right and back.
 */
export const FOREST_FIRE_DIRECTION = Object.freeze(
  forestGroundDirection(layout.edge.firePit.angle)
) as Readonly<Vector3>;

/** The fire pit's centre for a floor of the given radius. */
export function forestFirePosition(
  rimRadius: number,
  zOffset = 0
): { x: number; z: number } {
  const distance = rimRadius + layout.edge.firePit.rimOffset;
  return {
    x: FOREST_FIRE_DIRECTION.x * distance,
    z: zOffset + FOREST_FIRE_DIRECTION.z * distance,
  };
}

/** Every edge item's placement for a floor of the given radius. */
export function forestEdgePlacements(
  rimRadius: number,
  zOffset = 0
): Record<keyof typeof FOREST_EDGE_NODES, ForestGroundPlacement> {
  const fire = forestEdgePlacement(layout.edge.firePit, rimRadius, zOffset);
  const bench = (spec: { local: number[]; yaw: number }) => {
    const [x, z] = forestEdgeLocalToGround(fire, [
      spec.local[0]!,
      spec.local[1]!,
    ]);
    return { x, z, yaw: fire.yaw + spec.yaw * DEG };
  };
  return {
    firePit: fire,
    benchA: bench(layout.camp.benchA),
    benchB: bench(layout.camp.benchB),
    lanternA: forestEdgePlacement(layout.edge.lanternA, rimRadius, zOffset),
    lanternB: forestEdgePlacement(layout.edge.lanternB, rimRadius, zOffset),
    lanternC: forestEdgePlacement(layout.edge.lanternC, rimRadius, zOffset),
  };
}

/** Each edge item's distance beyond the rim (measured from the stage centre). */
export function forestEdgeRimDistances(
  rimRadius: number,
  zOffset = 0
): { id: string; distance: number }[] {
  const placements = forestEdgePlacements(rimRadius, zOffset);
  return Object.entries(placements).map(([id, p]) => ({
    id,
    distance: Math.hypot(p.x, p.z - zOffset) - rimRadius,
  }));
}

/**
 * The moon owns one direction, from the scene toward it: behind the
 * performer and to the right of the opening view, high enough to clear the
 * far woodland, so the trails read against dark trunks rather than the disc.
 */
export function forestMoonDirection(
  azimuthDegrees = layout.moon.azimuth,
  elevationDegrees = layout.moon.elevation
): Vector3 {
  const azimuth = azimuthDegrees * DEG;
  const elevation = elevationDegrees * DEG;
  return new Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    Math.cos(azimuth) * Math.cos(elevation)
  ).normalize();
}

/**
 * The canopy gap toward the moon. A point on the ground at (x, z) is inside
 * it when it lies on the moon's side of the stage centre and within
 * `crown + along * tan(halfAngle)` of the moon's ray: a tree standing there
 * would put its crown over the disc. The Blender build keeps its trunks out
 * of the gap and the runtime clears the far woodland's trees from it, both
 * from the one moon direction.
 */
export function forestMoonGapContains(
  x: number,
  z: number,
  moonDirection: { x: number; z: number },
  centreZ = 0
): boolean {
  const length = Math.hypot(moonDirection.x, moonDirection.z);
  if (length < 1e-6) return false;
  const ux = moonDirection.x / length;
  const uz = moonDirection.z / length;
  const dz = z - centreZ;
  const along = x * ux + dz * uz;
  if (along <= 0) return false;
  const lateral = Math.abs(x * uz - dz * ux);
  return (
    lateral <
    layout.moonGap.crown + along * Math.tan(layout.moonGap.halfAngle * DEG)
  );
}

export interface ForestGreatTree {
  id: string;
  x: number;
  z: number;
  height: number;
  girth: number;
  yaw: number;
  variant: string;
}

export const FOREST_GREAT_TREES: readonly ForestGreatTree[] =
  layout.greatTrees.map((tree) => ({
    id: tree.id,
    x: Math.sin(tree.angle * DEG) * tree.distance,
    z: Math.cos(tree.angle * DEG) * tree.distance,
    height: tree.height,
    girth: tree.girth,
    yaw: tree.yaw,
    variant: tree.variant,
  }));

/**
 * How far a great tree's root flare reaches from its centre. The Blender
 * build flares each trunk to this radius at the ground and no further.
 */
export function forestRootFlareRadius(girth: number): number {
  return girth * 1.9;
}

/** How close each fixed item comes to the stage centre, by name. */
export function forestFixedItemReach(): { name: string; distance: number }[] {
  const reach = FOREST_GREAT_TREES.map((tree) => ({
    name: `great tree ${tree.id}`,
    distance: Math.hypot(tree.x, tree.z) - forestRootFlareRadius(tree.girth),
  }));
  for (const ring of layout.depthRings) {
    reach.push({ name: `woodland ${ring.id}`, distance: ring.radius[0]! - 1 });
  }
  return reach;
}

export interface ForestFireflyHabitat {
  id: string;
  position: [number, number];
  area: { width: number; height: number; depth: number };
  countScale: number;
}

/** Firefly habitats: in the dark between trunks, away from the fire side. */
export const FOREST_FIREFLY_HABITATS: readonly ForestFireflyHabitat[] =
  layout.fireflies.map((field) => ({
    id: field.id,
    position: [
      Math.sin(field.angle * DEG) * field.distance,
      Math.cos(field.angle * DEG) * field.distance,
    ],
    area: {
      width: field.area[0]!,
      height: field.area[1]!,
      depth: field.area[2]!,
    },
    countScale: field.countScale,
  }));
