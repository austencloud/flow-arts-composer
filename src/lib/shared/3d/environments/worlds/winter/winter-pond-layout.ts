import { Vector3 } from "three";
import layout from "../../../../../../../scripts/winter-pond-layout.json";

/**
 * Where everything at the blue-hour pond stands, shared with the Blender build
 * (`scripts/build-winter-pond.py` reads the same JSON).
 *
 * Two kinds of things. Fixed things (the lodge, the pines, the far end of the
 * trodden path) stand clear of a 16 m stage radius, so the largest cast never
 * dances into them. Edge things (the snowbank, the fire baskets, the lantern
 * posts, the benches) keep their own distance from the ice rim and move out
 * with it, so a solo pond and a twelve-metre pond both sit in a furnished
 * place.
 *
 * Coordinates are Three.js ground coordinates in metres. Angles are measured
 * from +z (toward the default camera) toward +x, from the stage centre.
 */

export const WINTER_POND_LAYOUT = layout;
export const WINTER_FIXED_CLEARANCE = layout.fixedClearance;
export const WINTER_ICE_MARGIN = layout.iceMargin;
/** The pond's ice top, relative to groundY. The performer stands on it. */
export const WINTER_ICE_TOP = 0;

const DEG = Math.PI / 180;

export interface WinterGroundPlacement {
  x: number;
  z: number;
  /** Rotation about Y: the item's local +z points away from the stage. */
  yaw: number;
}

export interface WinterEdgeItem {
  angle: number;
  rimOffset: number;
}

/** The ice rim for a stage of the given radius. */
export function winterIceRadius(stageRadius: number): number {
  return stageRadius + WINTER_ICE_MARGIN;
}

function unitFromAngles(azimuth: number, elevation: number): Vector3 {
  const a = azimuth * DEG;
  const e = elevation * DEG;
  return new Vector3(
    Math.sin(a) * Math.cos(e),
    Math.sin(e),
    Math.cos(a) * Math.cos(e)
  ).normalize();
}

/**
 * The warm key, as a unit vector from the pond toward the light: low, from the
 * lodge and fire-basket side. Everything lit by the warm light reads this one
 * vector: the shadow-casting light, the snow's sparkle and the ice's glints.
 */
export const WINTER_KEY_DIRECTION = Object.freeze(
  unitFromAngles(layout.keyLight.azimuth, layout.keyLight.elevation)
) as Readonly<Vector3>;

/** Where the sun went down: the sky's afterglow and the peaks' alpenglow. */
export const WINTER_SUNSET_DIRECTION = Object.freeze(
  unitFromAngles(layout.sunset.azimuth, layout.sunset.elevation)
) as Readonly<Vector3>;

/** Where an edge item stands for an ice rim of the given radius. */
export function winterEdgePlacement(
  item: WinterEdgeItem,
  rimRadius: number
): WinterGroundPlacement {
  const angle = item.angle * DEG;
  const distance = rimRadius + item.rimOffset;
  return {
    x: Math.sin(angle) * distance,
    z: Math.cos(angle) * distance,
    yaw: angle,
  };
}

export type WinterEdgeKind = "fireBasket" | "lantern" | "bench";

export interface WinterEdgeSpot extends WinterGroundPlacement {
  kind: WinterEdgeKind;
  rimOffset: number;
}

/** Every movable thing round the pond for an ice rim of the given radius. */
export function winterEdgeSpots(rimRadius: number): WinterEdgeSpot[] {
  const spots: WinterEdgeSpot[] = [];
  const add = (kind: WinterEdgeKind, items: readonly WinterEdgeItem[]) => {
    for (const item of items) {
      spots.push({
        kind,
        rimOffset: item.rimOffset,
        ...winterEdgePlacement(item, rimRadius),
      });
    }
  };
  add("fireBasket", layout.edge.fireBaskets);
  add("lantern", layout.edge.lanterns);
  add("bench", layout.edge.benches);
  return spots;
}

/** Rotate a source-Blender point about the lodge's facade centre into place. */
function lodgeToGround(source: readonly [number, number]): [number, number] {
  const { lodge } = layout;
  const angle = lodge.angle * DEG;
  const centreX = Math.sin(angle) * lodge.distance;
  const centreZ = Math.cos(angle) * lodge.distance;
  const theta = lodge.rotationDegrees * DEG;
  // Blender (x, y): offset from the source facade centre, then rotated.
  const dx = source[0] - lodge.sourceFacadeCentre[0]!;
  const dy = source[1] - lodge.sourceFacadeCentre[1]!;
  const bx = Math.cos(theta) * dx - Math.sin(theta) * dy;
  const by = Math.sin(theta) * dx + Math.cos(theta) * dy;
  // Blender y is Three -z.
  return [centreX + bx, centreZ - by];
}

/** The lodge's facade centre, on the ground. */
export function winterLodgeFacadeCentre(): [number, number] {
  return lodgeToGround(layout.lodge.sourceFacadeCentre as [number, number]);
}

/** Unit vector, on the ground, out of the lodge's glazed front. */
export function winterLodgeFacing(): [number, number] {
  const [x, z] = winterLodgeFacadeCentre();
  const length = Math.hypot(x, z);
  return [-x / length, -z / length];
}

/** The copper chimney's top: x, height above the ground, z. */
export function winterChimneyTop(): [number, number, number] {
  const [x, , height] = layout.lodge.sourceChimney;
  const [gx, gz] = lodgeToGround([x!, layout.lodge.sourceChimney[1]!]);
  return [gx, height!, gz];
}

/** The trodden path's fixed far end, just out from the lodge's middle door. */
export function winterPathStart(): [number, number] {
  const [x, z] = winterLodgeFacadeCentre();
  const [fx, fz] = winterLodgeFacing();
  const offset = layout.lodge.pathStartOffset;
  return [x + fx * offset, z + fz * offset];
}
