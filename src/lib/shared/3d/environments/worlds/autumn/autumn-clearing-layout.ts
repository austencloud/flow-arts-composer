import layout from "../../../../../../../scripts/autumn-clearing-layout.json";

/**
 * Where everything in the Autumn clearing stands, shared with the Blender
 * build (`scripts/build-autumn-clearing.py` reads the same JSON).
 *
 * The clearing has two kinds of things. Fixed things (the great tree and its
 * roots, the pond, the cabin, the near trees) stand clear of a 16 m stage
 * radius, so the largest cast never dances into them. Edge things (the log,
 * the stump and its owl, the fairy ring, the lantern string, the leaf drifts)
 * keep their own distance from the floor's rim and move out with it, so a
 * solo floor and an eight-person floor both sit in a furnished clearing.
 *
 * Coordinates are Three.js ground coordinates in metres. Angles are measured
 * from +z (toward the default camera) toward +x, from the stage centre.
 */

export type AutumnEdgeId = keyof typeof layout.edge;

export interface AutumnEdgeItem {
  angle: number;
  rimOffset: number;
  yaw?: number;
}

export interface AutumnGroundPlacement {
  x: number;
  z: number;
  /** Rotation about Y: the item's local +z points away from the stage. */
  yaw: number;
}

export const AUTUMN_CLEARING_LAYOUT = layout;
export const AUTUMN_FIXED_CLEARANCE = layout.fixedClearance;
export const AUTUMN_FLAT_GROUND_RADIUS = layout.flatGroundRadius;

/** The edge items the Blender model carries as movable nodes, by node name. */
export const AUTUMN_EDGE_NODES: Readonly<Record<Exclude<AutumnEdgeId, "lanterns">, string>> = {
  logA: "Autumn_Edge_LogA",
  logB: "Autumn_Edge_LogB",
  stump: "Autumn_Edge_Stump",
  fairyRing: "Autumn_Edge_FairyRing",
};

const DEG = Math.PI / 180;

/** Where an edge item stands for a floor of the given radius. */
export function autumnEdgePlacement(
  item: AutumnEdgeItem,
  rimRadius: number
): AutumnGroundPlacement {
  const angle = item.angle * DEG;
  const distance = rimRadius + item.rimOffset;
  return {
    x: Math.sin(angle) * distance,
    z: Math.cos(angle) * distance,
    yaw: angle + (item.yaw ?? 0) * DEG,
  };
}

/**
 * A point given in an edge item's own frame (x along the rim, z away from the
 * stage) in ground coordinates.
 */
export function autumnEdgeLocalToGround(
  item: AutumnEdgeItem,
  rimRadius: number,
  local: readonly [number, number]
): [number, number] {
  const placement = autumnEdgePlacement(item, rimRadius);
  const cos = Math.cos(placement.yaw);
  const sin = Math.sin(placement.yaw);
  return [
    placement.x + local[0] * cos + local[1] * sin,
    placement.z - local[0] * sin + local[1] * cos,
  ];
}

/**
 * The lantern string: two posts a fixed span apart, straddling the item's
 * angle at its distance from the rim. The string keeps its length; the posts
 * close in on the angle as the floor grows, so its sag and lantern spacing
 * never change.
 */
export function autumnLanternPosts(rimRadius: number): {
  start: [number, number];
  end: [number, number];
  centre: AutumnGroundPlacement;
} {
  const item = layout.edge.lanterns;
  const radius = rimRadius + item.rimOffset;
  const half = Math.asin(Math.min(0.95, item.span / 2 / radius));
  const angle = item.angle * DEG;
  const at = (a: number): [number, number] => [
    Math.sin(a) * radius,
    Math.cos(a) * radius,
  ];
  const start = at(angle - half);
  const end = at(angle + half);
  return {
    start,
    end,
    centre: {
      x: (start[0] + end[0]) / 2,
      z: (start[1] + end[1]) / 2,
      yaw: angle,
    },
  };
}

export interface AutumnHabitatSpot {
  id: string;
  radius: number;
  color: string;
  /** Ground position for a floor of the given radius. */
  at(rimRadius: number): [number, number];
}

const habitatSources = [layout.mushrooms.fairyRing, ...layout.mushrooms.drifts];

/** The glowing mushroom patches; the ones on edge items move with them. */
export const AUTUMN_HABITAT_SPOTS: readonly AutumnHabitatSpot[] =
  habitatSources.map((source) => {
    const centre = [source.center[0]!, source.center[1]!] as const;
    const edge = source.edge as AutumnEdgeId | null;
    return {
      id: source.id,
      radius: source.auraRadius,
      color: source.auraColor,
      at: (rimRadius: number) =>
        edge
          ? autumnEdgeLocalToGround(layout.edge[edge], rimRadius, centre)
          : [centre[0], centre[1]],
    };
  });

export interface AutumnFireflyZone {
  at(rimRadius: number): [number, number];
  spread: number;
}

export const AUTUMN_FIREFLY_ZONES: readonly AutumnFireflyZone[] =
  layout.life.fireflyZones.map((zone) => ({
    spread: zone.spread,
    at: (rimRadius: number): [number, number] => {
      if (zone.edge) {
        const placement = autumnEdgePlacement(
          { angle: zone.angle!, rimOffset: zone.rimOffset! },
          rimRadius
        );
        return [placement.x, placement.z];
      }
      return [zone.x!, zone.z!];
    },
  }));

/** How close each fixed item comes to the stage centre, by name. */
export function autumnFixedItemReach(): { name: string; distance: number }[] {
  const { fixed } = layout;
  const reach: { name: string; distance: number }[] = [];
  const tree = fixed.greatTree;
  const treeDistance = Math.hypot(tree.x, tree.z);
  reach.push({ name: "great tree", distance: treeDistance - tree.trunkRadius });
  reach.push({ name: "great tree roots", distance: autumnRootTipClearance() });
  const pond = fixed.pond;
  let pondNearest = Infinity;
  for (let step = 0; step < 360; step += 1) {
    const a = step * DEG;
    pondNearest = Math.min(
      pondNearest,
      Math.hypot(pond.x + Math.cos(a) * pond.radiusX, pond.z + Math.sin(a) * pond.radiusZ)
    );
  }
  reach.push({ name: "pond", distance: pondNearest });
  const cabin = fixed.cabin;
  reach.push({ name: "cabin", distance: Math.hypot(cabin.x, cabin.z) - cabin.padRadius });
  fixed.nearTrees.forEach((nearTree, index) => {
    reach.push({ name: `near tree ${index}`, distance: nearTree.radius - 0.8 });
  });
  for (const source of layout.mushrooms.drifts) {
    if (source.edge) continue;
    reach.push({
      name: `mushrooms ${source.id}`,
      distance:
        Math.hypot(source.center[0]!, source.center[1]!) -
        Math.max(source.spread[0]!, source.spread[1]!),
    });
  }
  return reach;
}

/**
 * The Blender build shortens any root that would reach toward the stage
 * further than this, so the roots end where the clearing begins.
 */
export function autumnRootTipClearance(): number {
  return layout.fixedClearance + 0.4;
}
