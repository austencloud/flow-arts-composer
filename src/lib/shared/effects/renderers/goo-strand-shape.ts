/**
 * How the Canvas2D goo draws the liquid the strand sim holds.
 *
 * The sim's radii are the physics: they decide when a rope stretches, pinches
 * and snaps. What the eye wants is a little different, so the drawing reads the
 * sim's shape and adjusts it: ropes a touch thicker, a neck drawn down to a
 * thread before it is cut, a freshly torn end drawn as a point, and drops that
 * fade out instead of vanishing. Nothing here feeds back into the sim.
 *
 * Pure functions on numbers and caller-owned arrays, so the renderer allocates
 * nothing per frame and tests can pin each curve.
 */

/** Drawn thickness of a rope against the liquid the sim holds. */
export const STRAND_THICKNESS = 2;
/** Drawn size of a drop against the sim's. */
export const DROP_THICKNESS = 1.2;
/** The blob where a rope leaves its tip, against the sim's nozzle size. */
export const ROOT_THICKNESS = 0.8;
/** How far the hanging bulb blends into the rope above it, as a share of the bulb. */
export const BULB_BLEND = 0.7;

/**
 * A neck is drawn thin once the rope is within reach of the sim's snap size
 * (`strand.pinch`). Below `NECK_FROM` times the pinch it is at its thinnest,
 * above `NECK_TO` times the pinch it is at full body, smoothly between.
 */
export const NECK_FROM = 0.95;
export const NECK_TO = 1.6;
/** Share of the sim's radius drawn at the thinnest, and at full body. */
export const NECK_THIN = 0.4;
export const NECK_FULL = 1.12;

/** A torn end starts this long (in nozzle sizes) and settles to `TORN_BASE`. */
export const TORN_LENGTH = 2.4;
export const TORN_BASE = 0.35;
/** Seconds for the torn point to round off. */
export const TORN_SETTLE = 0.07;
/** Share of the radius left at the very tip of the point. */
const TORN_TIP = 0.2;

/** A drop is fully drawn until this age, then fades, and is gone at `DROP_FADE_TO`. */
export const DROP_FADE_FROM = 0.5;
export const DROP_FADE_TO = 1.6;
/** Below this opacity a drop is not worth drawing. */
export const DROP_MIN_SHOWN = 0.02;

/**
 * The radius to draw for a rope of sim radius `radius` where the sim snaps at
 * `pinch`. The physics cuts a neck at the pinch, so drawing it down to a thread
 * as it nears that size shows the pinch instead of a blunt cut. Rises with the
 * radius and stays above zero for any positive radius.
 */
export function neckRadius(radius: number, pinch: number): number {
  const reach = Math.max(1e-6, pinch);
  const t = Math.min(1, Math.max(0, (radius / reach - NECK_FROM) / (NECK_TO - NECK_FROM)));
  return radius * (NECK_THIN + (NECK_FULL - NECK_THIN) * t * t * (3 - 2 * t));
}

/** How far down the rope, from a torn top end, the point reaches (sim units). */
export function tornTailLength(nozzle: number, age: number): number {
  return nozzle * (TORN_BASE + TORN_LENGTH * Math.exp(-age / TORN_SETTLE));
}

/** Share of the radius kept at `along` into a tail of `tail`: pointed, then full. */
export function tornTailShare(along: number, tail: number): number {
  if (!(along < tail)) return 1;
  return TORN_TIP + (1 - TORN_TIP) * Math.sqrt(Math.max(0, along / tail));
}

/**
 * A rope that has just let go of its tip is left with a pointed top end that
 * surface tension rounds off. Thins the first rings of `R` in place.
 */
export function taperTornEnd(
  X: Float32Array,
  Y: Float32Array,
  R: Float32Array,
  rings: number,
  nozzle: number,
  age: number
): void {
  if (rings <= 2) return;
  const tail = tornTailLength(nozzle, age);
  let along = 0;
  for (let ring = 0; ring < rings - 1 && along < tail; ring++) {
    if (ring) along += Math.hypot(X[ring]! - X[ring - 1]!, Y[ring]! - Y[ring - 1]!);
    if (along < tail) R[ring] = R[ring]! * tornTailShare(along, tail);
  }
}

/** Opacity of a drop of this age: 1 until `DROP_FADE_FROM`, 0 by `DROP_FADE_TO`. */
export function dropShown(age: number): number {
  const t = (age - DROP_FADE_FROM) / (DROP_FADE_TO - DROP_FADE_FROM);
  return 1 - Math.min(1, Math.max(0, t));
}
