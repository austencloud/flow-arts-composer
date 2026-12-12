/**
 * Whether a hand's shift is skewed, worked out from the hand's own path.
 *
 * A plain shift is a quarter of the way round: two of the grid's eight points.
 * A plus overshoots that end and a minus stops short of it, both measured
 * along the way the hand itself is travelling, never by the clock. A clockwise
 * plus and a counter-clockwise plus land on opposite sides of the plain end.
 * Canon: docs/reference/skew-notation.md section 2 and the guide pages beside
 * it. Double plus (two points past) is in the domain glossary under "skew".
 *
 * This is the only copy of the rule. The app, the scripts and the MCP renderer
 * all read it from here; do not trust a stored or tabled sign over it.
 */
import type { HandPath } from "../types.js";
import { RING_INDEX } from "./hand-path-motion.js";

export interface HandPathSkew {
  /** "+" goes past the plain end, "-" stops short, null is a plain motion. */
  readonly direction: "+" | "-" | null;
  /** How many 45 degree points past or short of the plain end. */
  readonly steps: number;
}

/** Points a plain shift covers. */
const PLAIN_SHIFT = 2;
/** The longest shift with a name: double plus, half way round. */
const LONGEST_NAMED_SHIFT = 4;

const UNSKEWED: HandPathSkew = { direction: null, steps: 0 };

/**
 * The skew of one hand's move. Only shifts skew, so a hand that dashes, hashes
 * or stays still comes back unskewed. Null means the move has no name in the
 * guide: a shift further than half way round, one that ends where it began, or
 * one that touches the center. Callers must not draw null as a plain shift.
 */
export function handSkew(
  startLocation: string,
  endLocation: string,
  travel: HandPath
): HandPathSkew | null {
  if (travel !== "cw" && travel !== "ccw") return UNSKEWED;

  const start = RING_INDEX[startLocation.toLowerCase()];
  const end = RING_INDEX[endLocation.toLowerCase()];
  if (start === undefined || end === undefined) return null;

  const clockwise = end - start;
  const points = ((travel === "cw" ? clockwise : -clockwise) + 8) % 8;
  if (points === 0 || points > LONGEST_NAMED_SHIFT) return null;
  if (points === PLAIN_SHIFT) return UNSKEWED;

  return {
    direction: points > PLAIN_SHIFT ? "+" : "-",
    steps: Math.abs(points - PLAIN_SHIFT),
  };
}
