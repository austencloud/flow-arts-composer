import { Vector3 } from "three";

/**
 * The fixed facts of the Celestial sky terrace and the pure arithmetic that
 * places its parametric parts round the rim as the stage grows. The authored
 * model (`scripts/build-celestial-sky-terrace.py`) uses the same floor height
 * and palace position.
 *
 * Angles round the terrace are measured in the ground plane from +Z (toward
 * the default camera) toward +X, as the Moon's outpost layout does.
 */

/**
 * Where the sun is, as a unit vector from the scene towards it: 10 degrees up,
 * 36 degrees right of straight ahead from the opening view, so it sits low
 * over the cloud to the right of the palace and a little behind the
 * performer. Shadows run long toward the camera's left. Everything sunlit
 * reads this one vector: the light, the sky's glow, the cloud tops, the
 * glints on brass, the reflection on the floor, the shadow.
 */
export const CELESTIAL_SUN_DIRECTION = Object.freeze(
  new Vector3(
    Math.sin((36 * Math.PI) / 180) * Math.cos((10 * Math.PI) / 180),
    Math.sin((10 * Math.PI) / 180),
    -Math.cos((36 * Math.PI) / 180) * Math.cos((10 * Math.PI) / 180)
  ).normalize()
) as Readonly<Vector3>;

/** Height of the terrace floor's top in the world's local frame. */
export const TERRACE_FLOOR_TOP = 0.225;

/** The terrace reaches this far beyond the performers' stage radius. */
export const TERRACE_MARGIN = 2.2;

/** Smallest stage the terrace is laid out for (a solo performer). */
export const TERRACE_MIN_STAGE_RADIUS = 3;

/** Width of one floor ring between joints, and of each darker band. */
export const FLOOR_RING_WIDTH = 1.6;
export const FLOOR_BAND_WIDTH = 0.32;
/** Slab length along a ring, in metres; constant as the floor grows. */
export const FLOOR_SLAB_LENGTH = 1.15;
/** The brass compass's outer ring; the first floor ring starts here. */
export const COMPASS_RADIUS = 1.75;

/** Balustrade runs: their length, how far inside the rim they stand, and the
 * gap aimed for between them. */
export const BALUSTRADE_RUN = 2.2;
export const BALUSTRADE_INSET = 0.25;
export const BALUSTRADE_GAP = 0.85;

/** Brazier posts stand in the balustrade's gaps, about this far apart. */
export const BRAZIER_SPACING = 7.5;
export const BRAZIER_MIN_COUNT = 4;
/** Height of a brazier's flame above the floor. */
export const BRAZIER_FLAME_HEIGHT = 1.24;

/** The armillary's bastion: its centre stands this far outside the rim. */
export const ARMILLARY_OFFSET = 2.4;
/** Its direction: to the left of and behind the performer. */
export const ARMILLARY_ANGLE = -0.66 * Math.PI;
/** Half the angle round the rim the bastion's neck keeps clear of runs. */
export const ARMILLARY_CLEAR_ARC = 1.6;

/** Fixed pieces (palace, spires) stand clear of this stage radius. */
export const FIXED_CLEAR_STAGE_RADIUS = 16;
/**
 * Half the arc left open at the front of the terrace, toward the opening
 * view. The viewer's camera stands about at the rim, so a run there would sit
 * against the lens; the open front reads as the terrace's entrance instead.
 */
export const FRONT_OPEN_HALF_ANGLE = (65 * Math.PI) / 180;

/**
 * Half the arc at the back of the terrace, behind the performer from the
 * opening view, where the runs drop to a knee-high parapet. The camera's eye
 * is about level with a full balustrade's top rail, so full runs there would
 * hide the sea of cloud the terrace looks out over.
 */
export const REAR_LOW_HALF_ANGLE = (78 * Math.PI) / 180;

/** The cloud deck's mean top, below the floor. */
export const CLOUD_DECK_Y = -8;

export interface GroundPlacement {
  x: number;
  z: number;
  /** Rotation about Y that turns a template's +Z toward the stage centre. */
  yaw: number;
  /** Direction round the terrace, from +Z toward +X. */
  angle: number;
  /** A balustrade run at the back of the terrace: knee-high, not full. */
  low?: boolean;
}

/** Whether a direction round the terrace lies in its low back arc. */
export function isRearArc(angle: number): boolean {
  return Math.abs(angleBetween(angle, Math.PI)) <= REAR_LOW_HALF_ANGLE;
}

/** The terrace rim for a stage of the given radius. */
export function terraceRadius(stageRadius: number): number {
  return Math.max(stageRadius, TERRACE_MIN_STAGE_RADIUS) + TERRACE_MARGIN;
}

function facingCentre(angle: number, radius: number): GroundPlacement {
  const x = Math.sin(angle) * radius;
  const z = Math.cos(angle) * radius;
  return { x, z, yaw: Math.atan2(-x, -z), angle };
}

/** Smallest signed difference between two angles. */
function angleBetween(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** How many run-and-gap slots fit round a rim of this radius. */
export function balustradeSlotCount(rim: number): number {
  const circle = Math.PI * 2 * (rim - BALUSTRADE_INSET);
  return Math.max(8, Math.round(circle / (BALUSTRADE_RUN + BALUSTRADE_GAP)));
}

/** The armillary bastion's centre, outside the rim. */
export function armillaryPlacement(rim: number): GroundPlacement {
  return facingCentre(ARMILLARY_ANGLE, rim + ARMILLARY_OFFSET);
}

/**
 * Straight balustrade runs set round the rim as chords, with a gap between
 * each pair. Slots whose run would cross the bastion's neck stay open, and
 * runs in the back arc are marked low.
 */
export function balustradePlacements(rim: number): GroundPlacement[] {
  const count = balustradeSlotCount(rim);
  const radius = rim - BALUSTRADE_INSET;
  const clearArc = ARMILLARY_CLEAR_ARC / radius + Math.PI / count;
  const placements: GroundPlacement[] = [];
  for (let index = 0; index < count; index += 1) {
    const angle = ((index + 0.5) / count) * Math.PI * 2;
    if (Math.abs(angleBetween(angle, ARMILLARY_ANGLE)) < clearArc) continue;
    if (Math.abs(angleBetween(angle, 0)) < FRONT_OPEN_HALF_ANGLE + Math.PI / count) continue;
    // The chord's midpoint sits just inside the circle its ends touch.
    const half = BALUSTRADE_RUN / 2;
    const mid = Math.sqrt(Math.max(radius * radius - half * half, 0));
    placements.push({ ...facingCentre(angle, mid), low: isRearArc(angle) });
  }
  return placements;
}

/** The gaps between runs, where brazier posts can stand. */
function gapAngles(rim: number): number[] {
  const count = balustradeSlotCount(rim);
  return Array.from({ length: count }, (_, index) => (index / count) * Math.PI * 2);
}

/**
 * Brazier posts in some of the gaps, about BRAZIER_SPACING apart round the
 * closed part of the rim, never beside the bastion. The first and last flank
 * the open front, so the nearest flames give the performer their fill.
 */
export function brazierPlacements(rim: number): GroundPlacement[] {
  const radius = rim - BALUSTRADE_INSET;
  const gaps = gapAngles(rim);
  const from = FRONT_OPEN_HALF_ANGLE;
  const to = Math.PI * 2 - FRONT_OPEN_HALF_ANGLE;
  const wanted = Math.max(
    BRAZIER_MIN_COUNT,
    Math.round(((to - from) * radius) / BRAZIER_SPACING) + 1
  );
  const placements: GroundPlacement[] = [];
  const taken = new Set<number>();
  for (let index = 0; index < wanted; index += 1) {
    const target = from + ((to - from) * index) / (wanted - 1);
    let best = -1;
    let bestDistance = Infinity;
    gaps.forEach((angle, gap) => {
      if (taken.has(gap)) return;
      // Stay on the closed rim: the flanking posts stand at the opening's edge.
      if (Math.abs(angleBetween(angle, 0)) < FRONT_OPEN_HALF_ANGLE - 1e-6) return;
      const distance = Math.abs(angleBetween(angle, target));
      if (distance < bestDistance) {
        best = gap;
        bestDistance = distance;
      }
    });
    if (best < 0) break;
    const angle = gaps[best]!;
    if (
      Math.abs(angleBetween(angle, ARMILLARY_ANGLE)) <
      ARMILLARY_CLEAR_ARC / radius + 0.05
    )
      continue;
    taken.add(best);
    placements.push(facingCentre(angle, radius));
  }
  return placements;
}

/**
 * The two braziers whose flames light the performer: the pair nearest the
 * front of the terrace on the side away from the sun.
 */
export function fillBrazierIndices(placements: readonly GroundPlacement[]): number[] {
  const away = new Vector3(-CELESTIAL_SUN_DIRECTION.x, 0, -CELESTIAL_SUN_DIRECTION.z)
    .add(new Vector3(0, 0, 1))
    .normalize();
  return placements
    .map((placement, index) => ({
      index,
      score: (placement.x * away.x + placement.z * away.z) / Math.hypot(placement.x, placement.z),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map(({ index }) => index);
}

/**
 * Brightness of a brazier's flame at a time: a restless flicker made of a few
 * unrelated waves. With motion off every flame holds a steady glow.
 */
export function flameLevel(index: number, seconds: number, motionScale: number): number {
  if (motionScale <= 0) return 1;
  const t = seconds + index * 1.73;
  return (
    0.86 +
    Math.sin(t * 7.3) * 0.06 +
    Math.sin(t * 13.1 + 1.2) * 0.04 +
    Math.sin(t * 2.1 + 0.4) * 0.05
  );
}

/** Floor ring index and darker band membership at a radius. */
export function floorRingAt(radius: number): { ring: number; band: boolean } {
  if (radius < COMPASS_RADIUS) return { ring: -1, band: false };
  const offset = radius - COMPASS_RADIUS;
  const ring = Math.floor(offset / FLOOR_RING_WIDTH);
  return { ring, band: offset - ring * FLOOR_RING_WIDTH > FLOOR_RING_WIDTH - FLOOR_BAND_WIDTH };
}

/** Slabs in a floor ring: as many as keep each about FLOOR_SLAB_LENGTH long. */
export function floorSlabsInRing(ring: number): number {
  const mid = COMPASS_RADIUS + (ring + 0.5) * FLOOR_RING_WIDTH;
  return Math.max(6, Math.round((Math.PI * 2 * mid) / FLOOR_SLAB_LENGTH));
}
