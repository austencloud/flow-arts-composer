/**
 * Reflection across the vertical axis, and what it does to a motion. Flip's
 * effect on an orientation lives here too, so both reflections share one rule
 * for it.
 *
 * This is one geometric fact that had been written down in six places -
 * loop-labeler's transformation maps, its reflection comparer, the
 * prop-tracking scorecard, the dash location maps, and the sequence engine's
 * position maps each carried their own copy of "e goes to w, ne goes to nw".
 * A seventh copy is not a feature. New callers import from here.
 *
 * TKA keeps two transformations separate, and they compose rather than imply
 * each other:
 *
 * - Mirrored reflects grid positions across the vertical axis. It says nothing
 *   about which hand is doing the work.
 * - Swapped exchanges the roles of the left and right hands. What the left
 *   hand did, the right hand now does.
 *
 * Transposing a movement to the other side of the body - the thing a performer
 * means by "now do it on the left" - is both at once. Callers that want that
 * compose it; this module owns only the reflection half, because the hand swap
 * is not a property of the geometry.
 */

/** Grid locations under reflection across the vertical axis. */
export const MIRROR_VERTICAL: Readonly<Record<string, string>> = Object.freeze({
  n: "n",
  s: "s",
  e: "w",
  w: "e",
  ne: "nw",
  nw: "ne",
  se: "sw",
  sw: "se",
});

/** The reflected location, or the location itself when it is not on the grid. */
export function mirrorLocation(location: string): string {
  return MIRROR_VERTICAL[location] ?? location;
}

/**
 * Reflection reverses the sense of rotation. A rotation that is neither
 * clockwise nor counter-clockwise - a static hand, a dash - has no sense to
 * reverse and passes through.
 */
export function mirrorRotationDirection(direction: string): string {
  if (direction === "cw") return "ccw";
  if (direction === "ccw") return "cw";
  return direction;
}

const CHIRAL_ORIENTATION_SWAP: Readonly<Record<string, string>> = {
  clock: "counter",
  counter: "clock",
  clockIn: "counterIn",
  counterIn: "clockIn",
  clockOut: "counterOut",
  counterOut: "clockOut",
};

/** Swap two compass letters in a centric orientation such as centerNE. */
function reflectCenter(orientation: string, a: string, b: string): string {
  if (!orientation.startsWith("center")) return orientation;
  const point = orientation.slice("center".length);
  const swapped = Array.from(point, (letter) =>
    letter === a ? b : letter === b ? a : letter
  ).join("");
  return `center${swapped}`;
}

/**
 * What either reflection does to an orientation. Reflection reverses the sense
 * of rotation, so the rotational orientations swap with their opposite: clock
 * and counter, and the interradials clockIn/counterIn and clockOut/counterOut.
 * In and out lie on the radial line and stay.
 */
function reflectChiral<T extends string>(orientation: T): T | undefined {
  return CHIRAL_ORIENTATION_SWAP[orientation] as T | undefined;
}

/**
 * What Mirror does to an orientation. The rotational pairs swap (see above). A
 * centric orientation names a compass point, so it reflects like a location:
 * east and west trade places.
 */
export function mirrorOrientation<T extends string>(orientation: T): T {
  return (reflectChiral(orientation) ??
    reflectCenter(orientation, "E", "W")) as T;
}

/**
 * What Flip does to an orientation, the up and down reflection. The rotational
 * pairs swap exactly as in Mirror. A centric orientation reflects like a
 * location across the horizontal axis: north and south trade places.
 */
export function flipOrientation<T extends string>(orientation: T): T {
  return (reflectChiral(orientation) ??
    reflectCenter(orientation, "N", "S")) as T;
}
