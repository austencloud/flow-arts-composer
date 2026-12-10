import { Vector3 } from "three";

import layout from "./blossom-garden-layout.json";

/**
 * The fixed facts of the lifted Blossom garden (Jace's brief, 2026-12-02) and
 * the pure arithmetic that places its parts for any size of cast.
 *
 * Axes are the viewer's: x is screen-left in the opening view, y up, z away
 * from the opening camera, which stands at -z looking towards +z (see
 * `getBlossomOpeningCamera`). Heights are relative to the scene's groundY.
 * Azimuths are degrees measured from +z (straight behind the performer, away
 * from the camera) towards +x; the camera side is 180.
 *
 * Three kinds of thing (Austen, 2026-11-25: the stage grows with the cast):
 * - The terrace follows the stage radius; its stones keep their size.
 * - Edge things keep their own distance from the rim and move out with it:
 *   the moss and gravel band, stone lanterns, low benches, shaped rocks,
 *   petal drifts and the near ends of the stepping-stone paths.
 * - Fixed things (every tree, the pond, the bridge, the far rocks, shrubs and
 *   stepping stones) stand clear of a 16 m stage. The model
 *   (`scripts/build-blossom-garden-r2.py`) reads the same JSON.
 */

export const BLOSSOM_GARDEN_LAYOUT = layout;

/** Top of the terrace stone above groundY (the performer's anchor). */
export const BLOSSOM_TERRACE_TOP = layout.terraceTop;
/** The garden floor the terrace stands on, flat out to `flatRadius`. */
export const BLOSSOM_GARDEN_FLOOR = layout.gardenFloor;
export const BLOSSOM_FLAT_RADIUS = layout.flatRadius;
/** No fixed part stands inside this radius. */
export const BLOSSOM_FIXED_CLEARANCE = layout.fixedClearance;

/** The solo terrace radius, and its margin round a larger cast's stage. */
export const BLOSSOM_TERRACE_SOLO_RADIUS = 5.4;
export const BLOSSOM_TERRACE_CAST_MARGIN = 0.6;

/** The terrace radius for a stage: it holds the cast and never shrinks below
 * the solo terrace. */
export function getBlossomTerraceRadius(
  stageRadius: number,
  stageRadiusGrowth = 0
): number {
  return Math.max(
    BLOSSOM_TERRACE_SOLO_RADIUS + stageRadiusGrowth,
    stageRadius + BLOSSOM_TERRACE_CAST_MARGIN
  );
}

/** The band round the terrace: moss next to the kerb, then raked gravel. */
export const BLOSSOM_MOSS_WIDTH = 0.45;
export const BLOSSOM_GRAVEL_WIDTH = 1.3;
export const BLOSSOM_BAND_WIDTH = BLOSSOM_MOSS_WIDTH + BLOSSOM_GRAVEL_WIDTH;

export function blossomAzimuthDirection(azimuthDegrees: number): Vector3 {
  const radians = (azimuthDegrees * Math.PI) / 180;
  return new Vector3(Math.sin(radians), 0, Math.cos(radians));
}

export interface BlossomPlacement {
  x: number;
  z: number;
  /** Rotation about y that turns the template's +z towards the centre. */
  yaw: number;
}

/** A point at an azimuth a given distance outside the rim, facing the centre. */
export function blossomRimPlacement(
  azimuthDegrees: number,
  terraceRadius: number,
  rimOffset: number
): BlossomPlacement {
  const direction = blossomAzimuthDirection(azimuthDegrees);
  const distance = terraceRadius + rimOffset;
  const x = direction.x * distance;
  const z = direction.z * distance;
  return { x, z, yaw: Math.atan2(-x, -z) };
}

/**
 * Stone lanterns stand in the gravel. The front pair (camera side) are tall
 * ones; the right-hand front lantern, nearest the performer from the opening
 * view, carries the scene's one shadow-casting light. No lantern stands
 * straight behind the performer: that part of the frame stays dark sky and
 * unlit canopy so the prop trails read.
 */
export const BLOSSOM_STONE_LANTERNS = [
  { azimuth: -140, rimOffset: 0.95, scale: 1.65 },
  { azimuth: 140, rimOffset: 0.95, scale: 1.65 },
  { azimuth: -92, rimOffset: 0.95, scale: 1 },
  { azimuth: 92, rimOffset: 0.95, scale: 1 },
  { azimuth: -52, rimOffset: 0.95, scale: 1 },
  { azimuth: 52, rimOffset: 0.95, scale: 1 },
] as const;
export const BLOSSOM_KEY_LANTERN_INDEX = 0;
/** Height of the fire box's centre in the lantern template. */
export const BLOSSOM_LANTERN_FIRE_HEIGHT = 0.9;
/** The key light aims at the performer's chest above the terrace. */
export const BLOSSOM_KEY_TARGET_HEIGHT = 1.25;

export function getBlossomLanternPlacement(
  index: number,
  terraceRadius: number
): BlossomPlacement & { scale: number; fireY: number } {
  const lantern = BLOSSOM_STONE_LANTERNS[index] ?? BLOSSOM_STONE_LANTERNS[0];
  return {
    ...blossomRimPlacement(lantern.azimuth, terraceRadius, lantern.rimOffset),
    scale: lantern.scale,
    fireY: BLOSSOM_GARDEN_FLOOR + BLOSSOM_LANTERN_FIRE_HEIGHT * lantern.scale,
  };
}

/** Where the key light sits: in the key lantern's fire box. */
export function getBlossomKeyLightPosition(terraceRadius: number): Vector3 {
  const lantern = getBlossomLanternPlacement(
    BLOSSOM_KEY_LANTERN_INDEX,
    terraceRadius
  );
  return new Vector3(lantern.x, lantern.fireY, lantern.z);
}

/** Unit vector from the performer's chest to the key light. */
export function getBlossomKeyDirection(terraceRadius: number): Vector3 {
  return getBlossomKeyLightPosition(terraceRadius)
    .sub(new Vector3(0, BLOSSOM_TERRACE_TOP + BLOSSOM_KEY_TARGET_HEIGHT, 0))
    .normalize();
}

/** Low stone benches sit beyond the gravel, facing the performers. */
export const BLOSSOM_BENCHES = [
  { azimuth: 74, rimOffset: 2.45 },
  { azimuth: -74, rimOffset: 2.45 },
] as const;

/** Shaped rocks in small groups by the lanterns and benches. */
export const BLOSSOM_RIM_ROCKS = [
  { azimuth: -118, rimOffset: 2.0, template: 0, scale: 0.85, turn: 0.4 },
  { azimuth: 14, rimOffset: 2.7, template: 2, scale: 0.7, turn: 1.1 },
  { azimuth: 118, rimOffset: 2.2, template: 1, scale: 0.8, turn: 2.0 },
  { azimuth: 104, rimOffset: 2.9, template: 2, scale: 0.85, turn: 0.2 },
  { azimuth: -104, rimOffset: 2.6, template: 0, scale: 0.65, turn: 2.6 },
  { azimuth: 34, rimOffset: 2.7, template: 1, scale: 0.95, turn: 1.4 },
  { azimuth: -30, rimOffset: 3.0, template: 2, scale: 0.9, turn: 0.9 },
  { azimuth: -64, rimOffset: 2.2, template: 0, scale: 0.55, turn: 1.9 },
] as const;

/**
 * The arc of the rim that faces the opening camera stays clear of rocks and
 * benches at every stage size, so nothing stands between the camera and the
 * cast; the front lanterns stand at its ends.
 */
export const BLOSSOM_CAMERA_CLEAR_ARC = 125;

/** Stepping stones start just past the gravel and run to the flat floor's
 * edge, where the model's fixed stones carry each path on. */
export const BLOSSOM_PATH_START_OFFSET = BLOSSOM_BAND_WIDTH + 0.35;
export const BLOSSOM_STEPPING_PITCH = 0.78;

export function getBlossomSteppingStones(
  terraceRadius: number
): (BlossomPlacement & { scale: number })[] {
  const stones: (BlossomPlacement & { scale: number })[] = [];
  layout.paths.forEach((path, pathIndex) => {
    const direction = blossomAzimuthDirection(path.azimuth);
    let r = terraceRadius + BLOSSOM_PATH_START_OFFSET;
    let k = 0;
    while (r < BLOSSOM_FLAT_RADIUS - 0.1) {
      const wobble = 0.2 * Math.sin(k * 1.9 + path.azimuth + pathIndex);
      const x = direction.x * r + direction.z * wobble;
      const z = direction.z * r - direction.x * wobble;
      stones.push({
        x,
        z,
        yaw: (k * 2.39 + pathIndex) % (Math.PI * 2),
        scale: 0.85 + 0.25 * ((k * 0.618 + pathIndex * 0.31) % 1),
      });
      r += BLOSSOM_STEPPING_PITCH;
      k += 1;
    }
  });
  return stones;
}

/** Low path lanterns beside the stepping stones, every fourth stone, from
 * the third on: edge items, so they move out with the rim. */
export const BLOSSOM_PATH_LANTERN_SCALE = 0.48;
export const BLOSSOM_PATH_LANTERN_SIDE = 0.75;

export function getBlossomPathLanterns(
  terraceRadius: number
): (BlossomPlacement & { fireY: number })[] {
  const lanterns: (BlossomPlacement & { fireY: number })[] = [];
  layout.paths.forEach((path, pathIndex) => {
    const direction = blossomAzimuthDirection(path.azimuth);
    let r = terraceRadius + BLOSSOM_PATH_START_OFFSET + BLOSSOM_STEPPING_PITCH * 2;
    let side = pathIndex % 2 === 0 ? 1 : -1;
    while (r < BLOSSOM_FLAT_RADIUS - 0.2) {
      const x = direction.x * r + direction.z * BLOSSOM_PATH_LANTERN_SIDE * side;
      const z = direction.z * r - direction.x * BLOSSOM_PATH_LANTERN_SIDE * side;
      lanterns.push({
        x,
        z,
        yaw: Math.atan2(-x, -z),
        fireY: BLOSSOM_GARDEN_FLOOR + BLOSSOM_LANTERN_FIRE_HEIGHT * BLOSSOM_PATH_LANTERN_SCALE,
      });
      r += BLOSSOM_STEPPING_PITCH * 4;
      side = -side;
    }
  });
  return lanterns;
}

/** Petal drifts lie against the kerb and in the band, and thinly on the
 * stone away from the centre. */
export const BLOSSOM_DRIFT_INNER = -0.9;
export const BLOSSOM_DRIFT_OUTER = 1.5;
/** Petals thin out across the lawn to this far beyond the rim. */
export const BLOSSOM_LAWN_PETALS_TO = 7;
export const BLOSSOM_STONE_PETALS_FROM = 0.55;

/**
 * Every edge item and its distance from the rim. The test holds the world to
 * these, and the report quotes them.
 */
export const BLOSSOM_EDGE_GAPS = {
  moss: 0,
  gravel: BLOSSOM_MOSS_WIDTH,
  stoneLanterns: BLOSSOM_STONE_LANTERNS[0].rimOffset,
  benches: BLOSSOM_BENCHES[0].rimOffset,
  rocks: Math.min(...BLOSSOM_RIM_ROCKS.map((rock) => rock.rimOffset)),
  petalDrifts: BLOSSOM_DRIFT_INNER,
  lawnPetalsTo: BLOSSOM_LAWN_PETALS_TO,
  steppingStones: BLOSSOM_PATH_START_OFFSET,
} as const;

/**
 * Where the moon is, as a unit vector from the scene towards it: high in the
 * gap between the near crowns, a little left of the opening view and well
 * above the performer. The sky's disc, the moonlight, the pond's glade and
 * the canopy's moonlit tint all read this one vector.
 */
export const BLOSSOM_MOON_DIRECTION = Object.freeze(
  new Vector3(0.3, 0.17, 0.94).normalize()
) as Readonly<Vector3>;

/** The pond: still water in three lobes cut into the slope behind the stage. */
export const BLOSSOM_POND = layout.pond;
export const BLOSSOM_BRIDGE = layout.bridge;

/** Normalised distance to the pond's edge: below 1 is water. */
export function blossomPondDistance(x: number, z: number): number {
  return Math.min(
    ...layout.pond.lobes.map((lobe) =>
      Math.hypot((x - lobe.x) / lobe.rx, (z - lobe.z) / lobe.rz)
    )
  );
}

/** The pond's nearest water to the stage centre (for the 16 m rule). */
export function getBlossomPondNearestRadius(): number {
  return Math.min(
    ...layout.pond.lobes.map((lobe) => {
      // Nearest point of an axis-aligned ellipse to the origin, by sampling.
      let best = Infinity;
      for (let i = 0; i < 360; i += 1) {
        const a = (i * Math.PI) / 180;
        best = Math.min(
          best,
          Math.hypot(lobe.x + Math.cos(a) * lobe.rx, lobe.z + Math.sin(a) * lobe.rz)
        );
      }
      return best;
    })
  );
}

/**
 * Paper lanterns hung under the near crowns, all beyond 16 m: cord tops at
 * the crown's underside. The first `lit` of them carry point lights (by
 * quality tier); every one glows.
 */
export const BLOSSOM_HUNG_LANTERNS = [
  { x: -16.2, z: 9.8, top: 5.6 },
  { x: 17.0, z: -1.0, top: 3.7 },
  { x: -17.0, z: 0.0, top: 3.8 },
  { x: -14.4, z: 10.8, top: 6.6 },
  { x: 6.2, z: 26.2, top: 6.8 },
  { x: 9.0, z: 29.0, top: 6.8 },
  { x: -13.8, z: 13.6, top: 6.2 },
] as const;
/** The body's centre hangs this far below the cord top. */
export const BLOSSOM_HUNG_LANTERN_DROP = 1.05;

/** Fixed things the 16 m rule checks: tree roots and the bridge. */
export function getBlossomFixedPoints(): { name: string; x: number; z: number }[] {
  return [
    ...layout.treeRoots.map(([x, z], index) => ({ name: `tree-${index}`, x: x!, z: z! })),
    { name: "bridge", x: layout.bridge.x, z: layout.bridge.z },
    ...BLOSSOM_HUNG_LANTERNS.map((lantern, index) => ({
      name: `hung-lantern-${index}`,
      x: lantern.x,
      z: lantern.z,
    })),
  ];
}
