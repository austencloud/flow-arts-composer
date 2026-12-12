/**
 * Whether a beat uses the skewed grid (Level 5), worked out from where its
 * hands are, never from a stored grid label.
 *
 * Canon: the Level 5 terms in packages/domain/src/curriculum/level-constraints.ts.
 * A beat is skewed when it mixes the four diamond points with the four box
 * points: a hand that crosses from one to the other, or two hands held on
 * different ones (zeta and eta). A double plus ends on the family it began on,
 * so only the hand's own path gives it away; `handSkew` is that rule.
 *
 * Wider than the app's `isSkewedFrameBeat`, which asks only whether the two
 * hands stand in zeta or eta. Both hands can cross together and never do.
 */
import { deriveShiftHandPath, RING_INDEX } from "./hand-path-motion.js";
import { handSkew } from "./hand-skew.js";

export interface BeatHand {
  readonly motionType?: string | null;
  readonly startLocation?: string | null;
  readonly endLocation?: string | null;
  /** The way the hand travels, when the motion says so. */
  readonly handPath?: string | null;
}

type MaybeHand = BeatHand | null | undefined;

const SHIFT_TYPES = new Set(["pro", "anti", "float", "shift"]);

/** Pass only the hands that are really there. */
export function beatUsesSkewedGrid(left: MaybeHand, right: MaybeHand): boolean {
  const hands = [left, right].filter((hand) => hand != null);

  const families = new Set<number>();
  for (const hand of hands) {
    for (const location of [hand.startLocation, hand.endLocation]) {
      const point = location ? RING_INDEX[location.toLowerCase()] : undefined;
      if (point !== undefined) families.add(point % 2);
    }
  }

  return families.size === 2 || hands.some(isSkewedShift);
}

/** Whether either hand starts or ends on the center point. */
export function beatTouchesCenter(left: MaybeHand, right: MaybeHand): boolean {
  return [left, right].some(
    (hand) =>
      hand?.startLocation?.toLowerCase() === "c" ||
      hand?.endLocation?.toLowerCase() === "c"
  );
}

function isSkewedShift(hand: BeatHand): boolean {
  const { startLocation, endLocation, motionType, handPath } = hand;
  if (!startLocation || !endLocation) return false;
  if (!motionType || !SHIFT_TYPES.has(motionType)) return false;

  const travel =
    handPath === "cw" || handPath === "ccw"
      ? handPath
      : deriveShiftHandPath(startLocation, endLocation);
  if (!travel) return false;

  // Null has no name in the guide, so it is not called a skew here either.
  return handSkew(startLocation, endLocation, travel)?.direction != null;
}
