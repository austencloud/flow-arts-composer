/**
 * Arrows on a skewed step, drawn the way Austen's skew guide draws them
 * (docs/reference/skew-notation/, master "Skews.ai").
 *
 * A plain shift goes a quarter of the way round and its arrow is placed by the
 * layer-2 anchors and the placement files. A skewed shift goes 45 or 135
 * degrees, so it needs its own arc, and the middle of that arc falls between
 * the eight points those anchors know about. The guide is the source instead:
 * its curves are the `_arc45` and `_arc135` files, and the numbers here are
 * where it puts them, measured from the grid's center.
 *
 * The guide draws zero-turn pro and anti shifts that start radial. A skewed
 * shift with turns, or one that starts nonradial, borrows the same arc and the
 * turn number says the rest, until arrows are drawn for those (Austen,
 * 2026-12-10). Anything else comes back null and keeps the ordinary arrow path.
 */
import type { HandPath } from "../types.js";
import { RING_INDEX } from "./hand-path-motion.js";
import { handSkew } from "./hand-skew.js";

export interface GuideArrowMotion {
  motionType: string;
  rotationDirection: string;
  startLocation: string;
  endLocation: string;
  startOrientation?: string | null;
  turns?: number | "fl" | null;
  hand?: string;
}

export type SkewArc = "arc45" | "arc135";

export interface GuideArrowPlacement {
  x: number;
  y: number;
  rotation: number;
}

type Offset = readonly [x: number, y: number];
type Shift = "pro" | "anti";
/** Motion type plus how many of the grid's eight points the hand travels. */
type ArcKey = `${Shift}${1 | 2 | 3}`;

interface GuideArc {
  readonly key: ArcKey;
  readonly points: 1 | 2 | 3;
  readonly start: number;
  readonly travel: "cw" | "ccw";
}

const GRID_CENTER = 475;
const FULL_RING = 8;
const DEGREES_PER_POINT = 45;

/** Center of each arrow when the hand leaves north going clockwise. */
const ARC_CENTER: Readonly<Record<ArcKey, Offset>> = {
  pro1: [107, -250],
  pro2: [166, -159],
  pro3: [157, -70],
  anti1: [90, -213],
  anti2: [160, -160],
  anti3: [135, -99],
};

/**
 * Where the guide slides an arrow to clear the other hand's arrow. Keys read
 * `this|other|points from this start to the other start|same or opposite
 * travel`, turned so this hand leaves north going clockwise; the offset is in
 * that frame too. Pairs the guide leaves within half a dot of ARC_CENTER are
 * not listed.
 */
const PAIR_SPACING: Readonly<
  Record<string, Offset | Readonly<Record<"left" | "right", Offset>>>
> = {
  "anti1|anti1|0|same": { left: [20, -76], right: [-14, 0] },
  "anti1|anti1|2|opp": [-12, -4],
  "anti1|anti3|0|opp": [6, -13],
  "anti1|anti3|0|same": [20, -4],
  "anti1|anti3|2|opp": [-8, 12],
  "anti1|anti3|2|same": [-2, -1],
  "anti1|anti3|4|opp": [-9, -12],
  "anti1|anti3|4|same": [7, -13],
  "anti1|anti3|6|opp": [-1, 1],
  "anti1|anti3|6|same": [2, -28],
  "anti1|pro1|0|same": [-20, 0],
  "anti1|pro1|2|opp": [-12, -4],
  "anti1|pro1|2|same": [-2, 4],
  "anti1|pro1|6|same": [-8, 6],
  "anti1|pro3|0|opp": [6, -13],
  "anti1|pro3|0|same": [10, -4],
  "anti1|pro3|2|opp": [-14, 26],
  "anti1|pro3|4|opp": [-9, -12],
  "anti1|pro3|4|same": [7, -13],
  "anti1|pro3|6|opp": [0, -2],
  "anti1|pro3|6|same": [-54, 32],
  "anti2|anti3|0|same": [17, 10],
  "anti2|anti3|2|opp": [0, -22],
  "anti2|anti3|2|same": [2, 7],
  "anti2|anti3|4|opp": [5, 22],
  "anti2|anti3|6|opp": [-18, 11],
  "anti2|anti3|6|same": [-11, 5],
  "anti2|pro3|0|same": [-31, 14],
  "anti2|pro3|4|opp": [-25, 20],
  "anti2|pro3|6|opp": [-18, 10],
  "anti2|pro3|6|same": [-17, 7],
  "anti3|anti1|0|opp": [-4, 0],
  "anti3|anti1|0|same": [-28, 10],
  "anti3|anti1|2|opp": [-18, 14],
  "anti3|anti1|2|same": [-17, -20],
  "anti3|anti1|4|opp": [-4, 0],
  "anti3|anti1|4|same": [0, 0],
  "anti3|anti1|6|opp": [-2, 19],
  "anti3|anti1|6|same": [8, 22],
  "anti3|anti2|0|same": [-16, 10],
  "anti3|anti2|2|opp": [-18, 14],
  "anti3|anti2|2|same": [8, 55],
  "anti3|anti2|4|opp": [7, 52],
  "anti3|anti2|6|opp": [-2, 19],
  "anti3|anti2|6|same": [8, 22],
  "anti3|anti3|0|same": { left: [-6, -8], right: [60, -18] },
  "anti3|anti3|2|opp": [-18, 14],
  "anti3|anti3|2|same": [-9, 36],
  "anti3|anti3|4|opp": [-8, 22],
  "anti3|anti3|6|same": [-25, 14],
  "anti3|pro1|0|opp": [-13, 0],
  "anti3|pro1|0|same": [-16, 20],
  "anti3|pro1|2|opp": [-18, 10],
  "anti3|pro1|2|same": [-9, -2],
  "anti3|pro1|4|opp": [3, 8],
  "anti3|pro1|6|opp": [0, 19],
  "anti3|pro1|6|same": [-21, 10],
  "anti3|pro2|0|opp": [-13, 0],
  "anti3|pro2|0|same": [0, 39],
  "anti3|pro2|2|opp": [-18, 10],
  "anti3|pro2|2|same": [0, 14],
  "anti3|pro2|4|opp": [-20, 22],
  "anti3|pro2|6|opp": [0, 19],
  "anti3|pro2|6|same": [8, 14],
  "anti3|pro3|0|same": [-22, -8],
  "anti3|pro3|2|opp": [-24, 6],
  "anti3|pro3|2|same": [0, 36],
  "anti3|pro3|4|opp": [-8, 22],
  "anti3|pro3|6|same": [8, 14],
  "pro1|anti1|0|same": [-5, -15],
  "pro1|anti1|2|opp": [-2, -15],
  "pro1|anti1|2|same": [-7, 12],
  "pro1|anti1|6|same": [-22, 30],
  "pro1|anti3|0|opp": [-6, 6],
  "pro1|anti3|0|same": [-1, 9],
  "pro1|anti3|2|opp": [-7, 15],
  "pro1|anti3|2|same": [-6, 8],
  "pro1|anti3|4|opp": [-11, -5],
  "pro1|anti3|6|opp": [-6, 6],
  "pro1|anti3|6|same": [-7, -10],
  "pro1|pro1|0|same": { left: [17, -52], right: [-13, -7] },
  "pro1|pro1|2|same": [-7, 16],
  "pro1|pro1|6|same": [-7, 16],
  "pro1|pro3|0|same": [-6, 6],
  "pro1|pro3|2|opp": [10, -15],
  "pro1|pro3|4|opp": [-11, -5],
  "pro1|pro3|6|same": [17, -19],
  "pro2|anti3|0|opp": [-4, -2],
  "pro2|anti3|0|same": [18, -2],
  "pro2|anti3|2|opp": [26, -21],
  "pro2|anti3|2|same": [-2, -4],
  "pro2|anti3|4|opp": [-4, -2],
  "pro2|anti3|6|opp": [9, 6],
  "pro2|anti3|6|same": [6, -6],
  "pro2|pro3|0|same": [-39, 16],
  "pro2|pro3|2|opp": [-13, 0],
  "pro2|pro3|2|same": [14, -4],
  "pro2|pro3|4|opp": [10, -2],
  "pro2|pro3|6|same": [8, -38],
  "pro3|anti1|0|opp": [2, 0],
  "pro3|anti1|0|same": [0, -20],
  "pro3|anti1|2|opp": [-5, -12],
  "pro3|anti1|2|same": [0, -24],
  "pro3|anti1|4|opp": [-6, -6],
  "pro3|anti1|4|same": [-6, 0],
  "pro3|anti1|6|opp": [-14, -1],
  "pro3|anti2|0|same": [0, -4],
  "pro3|anti2|2|same": [-7, -8],
  "pro3|anti2|4|opp": [13, 26],
  "pro3|anti2|6|opp": [-14, -1],
  "pro3|anti3|0|same": [24, -21],
  "pro3|anti3|2|opp": [-10, -15],
  "pro3|anti3|2|same": [-12, 1],
  "pro3|anti3|4|opp": [2, -2],
  "pro3|anti3|6|same": [-10, 2],
  "pro3|pro1|0|same": [0, -27],
  "pro3|pro1|2|opp": [-16, 4],
  "pro3|pro1|2|same": [-6, -18],
  "pro3|pro1|4|opp": [-6, -6],
  "pro3|pro2|0|same": [12, -8],
  "pro3|pro2|2|opp": [-10, -26],
  "pro3|pro2|2|same": [-6, -3],
  "pro3|pro2|4|opp": [-29, 0],
  "pro3|pro2|6|same": [-6, -3],
  "pro3|pro3|0|same": { left: [-16, -22], right: [58, -40] },
  "pro3|pro3|2|opp": [-10, -7],
  "pro3|pro3|2|same": [-6, -26],
  "pro3|pro3|4|opp": [6, -19],
  "pro3|pro3|6|opp": [-3, -16],
  "pro3|pro3|6|same": [-6, -26],
};

/** The guide's anti 135 sits lower when the other hand makes no shift. */
const BESIDE_STILL_HAND: Partial<Record<ArcKey, Offset>> = {
  anti3: [-16, 22],
};

function handTravel(
  motionType: Shift,
  rotationDirection: string
): HandPath | null {
  const spin = rotationDirection.toLowerCase();
  const clockwise = spin === "cw" || spin === "clockwise";
  if (!clockwise && spin !== "ccw" && spin !== "counter_clockwise") return null;
  // A pro prop turns with the hand, an anti prop against it.
  return clockwise === (motionType === "pro") ? "cw" : "ccw";
}

function isShift(motionType: string): motionType is Shift {
  return motionType === "pro" || motionType === "anti";
}

/** True for the shifts the guide itself draws: no turns, starting in or out. */
function isGuideDrawn(motion: GuideArrowMotion): boolean {
  const orientation = (motion.startOrientation ?? "in").toLowerCase();
  return (
    (motion.turns ?? 0) === 0 && (orientation === "in" || orientation === "out")
  );
}

/** The guide's arc for this motion, plain or skewed, or null. */
function guideArc(motion: GuideArrowMotion): GuideArc | null {
  const motionType = motion.motionType.toLowerCase();
  if (!isShift(motionType) || motion.turns === "fl") return null;

  const travel = handTravel(motionType, motion.rotationDirection);
  if (travel !== "cw" && travel !== "ccw") return null;
  const skew = handSkew(motion.startLocation, motion.endLocation, travel);
  if (!skew || skew.steps > 1) return null;

  const points = skew.direction === "+" ? 3 : skew.direction === "-" ? 1 : 2;
  // A plain shift with turns has an arrow of its own already.
  if (points === 2 && !isGuideDrawn(motion)) return null;
  return {
    key: `${motionType}${points}`,
    points,
    start: RING_INDEX[motion.startLocation.toLowerCase()]!,
    travel,
  };
}

/** Which of the guide's skew arcs this motion's arrow is, or null. */
export function skewArrowArc(motion: GuideArrowMotion): SkewArc | null {
  const arc = guideArc(motion);
  if (!arc || arc.points === 2) return null;
  return arc.points === 1 ? "arc45" : "arc135";
}

function spacingFor(
  arc: GuideArc,
  motion: GuideArrowMotion,
  other: GuideArrowMotion | undefined
): Offset {
  if (!other) return [0, 0];
  const otherArc = guideArc(other);
  if (!otherArc) {
    const still = !isShift(other.motionType.toLowerCase());
    return (still && BESIDE_STILL_HAND[arc.key]) || [0, 0];
  }
  const gap = otherArc.start - arc.start;
  const ahead = ((arc.travel === "cw" ? gap : -gap) + FULL_RING) % FULL_RING;
  const way = otherArc.travel === arc.travel ? "same" : "opp";
  const spacing = PAIR_SPACING[`${arc.key}|${otherArc.key}|${ahead}|${way}`];
  if (!spacing) return [0, 0];
  if ("left" in spacing) {
    return motion.hand === "left" ? spacing.left : spacing.right;
  }
  return spacing;
}

/**
 * Where the guide puts this arrow on the 950 scene, or null when the step is
 * not one the guide draws. A plain arrow is only answered for when the other
 * hand is skewed, so every unskewed step keeps its own placement.
 */
export function placeGuideArrow(
  motion: GuideArrowMotion,
  other?: GuideArrowMotion
): GuideArrowPlacement | null {
  const arc = guideArc(motion);
  if (!arc) return null;
  if (arc.points === 2 && !(other && skewArrowArc(other))) return null;

  const [centerX, centerY] = ARC_CENTER[arc.key];
  const [slideX, slideY] = spacingFor(arc, motion, other);
  const x = (centerX + slideX) * (arc.travel === "cw" ? 1 : -1);
  const y = centerY + slideY;
  const rotation = arc.start * DEGREES_PER_POINT;
  const radians = (rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    x: GRID_CENTER + x * cos - y * sin,
    y: GRID_CENTER + x * sin + y * cos,
    rotation,
  };
}
