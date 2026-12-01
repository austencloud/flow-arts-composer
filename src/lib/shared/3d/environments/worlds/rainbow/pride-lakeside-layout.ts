import { Vector3 } from "three";
import { resolveCircularStageRadius } from "../../domain/performer-stage-bounds";

/**
 * The fixed facts of the Pride lakeside stage and the pure arithmetic that
 * places its parts for any size of cast. The authored model
 * (`scripts/build-pride-lakeside.py`) uses the same numbers, written in Three
 * axes: x right, y up, z towards the opening camera. Everything is relative
 * to the stage group, whose origin sits on the still water level under the
 * performer.
 *
 * Three kinds of thing (Austen, 2026-11-25: the stage grows with the cast):
 * - The deck follows the stage radius; its planks keep their width.
 * - Edge things keep their own distance from the rim and move out with it:
 *   steps, landing, lantern posts, benches, bunting, the reed beds in the
 *   shallows, key lamps, rim posts, floating lanterns, and the ring of masts
 *   and sails, which also widens so it still closes behind the cast.
 * - Fixed things (the bank, its reeds, the far shore) stand clear of a 16 m
 *   deck.
 */

/** Authored (solo) deck radius in metres. */
export const PRIDE_DECK_RADIUS = 4.2;
/** Height of the deck's top above the water. */
export const PRIDE_DECK_TOP = 0.45;
/** No fixed part stands inside this radius. */
export const PRIDE_FIXED_CLEARANCE = 16;

/** The deck radius for a stage: it always holds the cast and never shrinks
 * below the authored deck. */
export function getPrideDeckRadius(
  stageRadius: number,
  minimumRadius = PRIDE_DECK_RADIUS,
  stageRadiusGrowth = 0
): number {
  return resolveCircularStageRadius(
    stageRadius,
    Math.max(PRIDE_DECK_RADIUS, minimumRadius),
    undefined,
    stageRadiusGrowth
  );
}

/** How far the rim, and every edge thing with it, has moved out. */
export function getPridePushDistance(deckRadius: number): number {
  return Math.max(0, deckRadius - PRIDE_DECK_RADIUS);
}

/** The six sails, left to right from the opening view. */
export const PRIDE_SAIL_COLORS = [
  "#ff1f3a",
  "#ff7a14",
  "#ffd21f",
  "#20c25a",
  "#2a62ff",
  "#9a3cff",
] as const;
/** Sail azimuths in degrees, measured from straight behind the performer (-z). */
export const PRIDE_SAIL_AZIMUTHS = [-40, -24, -8, 8, 24, 40] as const;
export const PRIDE_MAST_RADIUS = 14;
export const PRIDE_MAST_HEIGHT = 8.6;
/** Where the festoon strings hang from each mast, before canopy scaling. */
export const PRIDE_FESTOON_MAST_HEIGHT = 4.9;
/** Height of a rim post's bulb hook above the deck top. */
export const PRIDE_RIM_POST_HEIGHT = 1.05;

export interface PrideCanopyScale {
  /** Across the ground, about the stage centre. */
  horizontal: number;
  /** Upwards from the water. */
  vertical: number;
}

/**
 * The masts and sails scale about the stage centre: across by the ratio of
 * the mast ring's radius, so each mast keeps its distance from the rim and the
 * sails stay as wide as the gaps between them; and up by a little over half
 * as much, so a large canopy is taller without towering.
 */
export function getPrideCanopyScale(deckRadius: number): PrideCanopyScale {
  const horizontal =
    (PRIDE_MAST_RADIUS + getPridePushDistance(deckRadius)) / PRIDE_MAST_RADIUS;
  return { horizontal, vertical: 1 + 0.55 * (horizontal - 1) };
}

/** Unit vector along the ground from the stage centre at an azimuth from -z. */
export function prideAzimuthDirection(azimuthDegrees: number): Vector3 {
  const radians = (azimuthDegrees * Math.PI) / 180;
  return new Vector3(Math.sin(radians), 0, -Math.cos(radians));
}

export interface PrideSailCorners {
  /** High corner, tied to the mast. */
  mast: Vector3;
  /** Low corner reaching towards the deck. */
  tip: Vector3;
  left: Vector3;
  right: Vector3;
  /** Where the sail's up-light is brightest on the cloth. */
  glowCentre: Vector3;
  /** The up-light fixture on the mast crib. */
  upLight: Vector3;
}

/** The corners `build-pride-lakeside.py` authors, scaled for the deck. */
export function getPrideSailCorners(
  index: number,
  deckRadius = PRIDE_DECK_RADIUS
): PrideSailCorners {
  const azimuth = PRIDE_SAIL_AZIMUTHS[index] ?? 0;
  const { horizontal, vertical } = getPrideCanopyScale(deckRadius);
  const at = (degrees: number, radius: number, height: number) =>
    prideAzimuthDirection(degrees)
      .multiplyScalar(radius * horizontal)
      .setY(height * vertical);
  const mast = at(azimuth, PRIDE_MAST_RADIUS - 0.25, 8.0);
  const tip = at(azimuth, 7.4, 4.0);
  const high = index % 2 === 0;
  const left = at(azimuth - 7.5, 11.0, high ? 5.8 : 5.0);
  const right = at(azimuth + 7.5, 11.0, high ? 5.0 : 5.8);
  const centroid = mast
    .clone()
    .add(tip)
    .add(left)
    .add(right)
    .multiplyScalar(0.25);
  return {
    mast,
    tip,
    left,
    right,
    glowCentre: centroid.lerp(mast, 0.18),
    upLight: at(azimuth, PRIDE_MAST_RADIUS - 0.6, 0.62),
  };
}

/** A mast's foot on the water, scaled for the deck. */
export function getPrideMastBase(index: number, deckRadius: number): Vector3 {
  const azimuth = PRIDE_SAIL_AZIMUTHS[index] ?? 0;
  return prideAzimuthDirection(azimuth).multiplyScalar(
    PRIDE_MAST_RADIUS * getPrideCanopyScale(deckRadius).horizontal
  );
}

/** A point at an azimuth (degrees from -z) a given distance outside the rim. */
export function prideRimPoint(
  azimuthDegrees: number,
  deckRadius: number,
  rimOffset: number
): Vector3 {
  return prideAzimuthDirection(azimuthDegrees).multiplyScalar(
    deckRadius + rimOffset
  );
}

/**
 * The two warm key lamps stand on the deck's edge at its front corners, just
 * inside the rim. The right-hand lamp is the scene's one shadow-casting light.
 */
export const PRIDE_KEY_LAMPS = [
  { azimuth: -122, rimOffset: -0.45 },
  { azimuth: 122, rimOffset: -0.45 },
] as const;
export const PRIDE_KEY_LAMP_HEAD_HEIGHT = 2.25;
/** Lamps aim at the performer's chest, above the deck top. */
export const PRIDE_KEY_TARGET_HEIGHT = 1.25;
export const PRIDE_SHADOW_LAMP_INDEX = 1;

/** Where a key lamp's stand meets the deck, in stage-group metres. */
export function getPrideKeyLampBase(index: number, deckRadius: number): Vector3 {
  const lamp = PRIDE_KEY_LAMPS[index] ?? PRIDE_KEY_LAMPS[0];
  return prideRimPoint(lamp.azimuth, deckRadius, lamp.rimOffset).setY(
    PRIDE_DECK_TOP
  );
}

/**
 * The key-light vector: unit vector from the performer's chest towards the
 * shadow-casting lamp's head. The lamp head, the spot light and the water's
 * highlight all read it.
 */
export function getPrideKeyDirection(deckRadius = PRIDE_DECK_RADIUS): Vector3 {
  const base = getPrideKeyLampBase(PRIDE_SHADOW_LAMP_INDEX, deckRadius);
  return new Vector3(
    base.x,
    PRIDE_KEY_LAMP_HEAD_HEIGHT - PRIDE_KEY_TARGET_HEIGHT,
    base.z
  ).normalize();
}

/**
 * Where the last of the sunset sits: low, behind the far shore and a little
 * left of the opening view. The sky's warm band, the hills' rim light and the
 * cool back light all read this vector.
 */
export const PRIDE_SUNSET_DIRECTION = Object.freeze(
  new Vector3(-0.28, 0.035, -1).normalize()
) as Readonly<Vector3>;

/** Rim posts carry the low festoon round the back half of the deck. */
export const PRIDE_RIM_POST_AZIMUTHS = [
  -112, -84, -56, -28, 0, 28, 56, 84, 112,
] as const;
/** Rim posts stand on the cap board, just inside the rim. */
export const PRIDE_RIM_POST_OFFSET = -0.1;

/** Floating lanterns drift in this band outside the rim. */
export const PRIDE_FLOATING_LANTERNS = 7;
export const PRIDE_FLOATING_LANTERN_OFFSETS = [1.1, 2.9] as const;

/**
 * The boardwalk runs from the landing at the deck end to the fixed bank,
 * along this azimuth measured from +z (the camera side) towards +x.
 */
export const PRIDE_BOARDWALK_AZIMUTH = 50;
/** The landing's near edge is this far outside the rim. */
export const PRIDE_LANDING_GAP = 0.78;
export const PRIDE_LANDING_LENGTH = 2.6;
/** The bank's nearest point to the stage centre, along the boardwalk. */
export const PRIDE_BANK_NEAREST = 21;

export function getPrideBoardwalkDirection(): Vector3 {
  const radians = (PRIDE_BOARDWALK_AZIMUTH * Math.PI) / 180;
  return new Vector3(Math.sin(radians), 0, Math.cos(radians));
}

/** Where the runtime boardwalk starts and ends, as distances from the centre. */
export function getPrideBoardwalkSpan(deckRadius: number): {
  start: number;
  end: number;
} {
  const start = deckRadius + PRIDE_LANDING_GAP + PRIDE_LANDING_LENGTH;
  // It runs a little way up onto the bank, so it never ends in open water.
  return { start, end: Math.max(start, PRIDE_BANK_NEAREST + 1.4) };
}

/**
 * Every edge item and its distance from the rim (negative: standing on the
 * deck's edge). Masts are listed by their foot. The test holds the world to
 * these, and the report quotes them.
 */
export const PRIDE_EDGE_GAPS = {
  keyLamps: PRIDE_KEY_LAMPS[0].rimOffset,
  rimPosts: PRIDE_RIM_POST_OFFSET,
  steps: 0,
  landing: PRIDE_LANDING_GAP,
  floatingLanterns: PRIDE_FLOATING_LANTERN_OFFSETS[0],
  masts: PRIDE_MAST_RADIUS - PRIDE_DECK_RADIUS,
} as const;

/** Far-shore camp lights: azimuth (degrees from -z), distance, height. */
export const PRIDE_CAMP_LIGHTS = [
  [-62, 96, 0.9],
  [-44, 101, 1.1],
  [-31, 93, 0.7],
  [-12, 104, 1.3],
  [-4, 98, 0.8],
  [9, 95, 1.0],
  [21, 108, 1.4],
  [33, 97, 0.8],
  [52, 102, 1.2],
  [71, 94, 0.9],
] as const;
