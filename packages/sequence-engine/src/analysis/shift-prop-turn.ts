/**
 * How far a prop turns in space while its hand makes a shift.
 *
 * A pro prop is carried round with its hand and adds its own turns. An anti
 * prop turns against its hand, and its facing flips (in becomes out) however
 * long the arc is, so it counts one turn more: 180 x (turns + 1) degrees
 * against the hand, less the arc the hand travelled.
 *
 * On a plain quarter that is the hand's travel mirrored, which is how the app
 * used to write it. Mirroring is wrong on every other arc: a short skew needs
 * 135 degrees and a long one 45, not 45 and 135. The no-turn cases are drawn in
 * the skew guide (docs/reference/skew-notation/, pages 02 to 04). Half and whole
 * turns follow from the facing rule (`calculateEndOrientation`), which never
 * looks at the arc.
 *
 * This is the only copy. The 2D animation, 3D, poi, the mandalas and Assemble
 * all read it from here.
 */

/** Which way something turns on screen: 1 is clockwise, -1 counter-clockwise. */
export type TurnSign = 1 | -1;

const HALF_CIRCLE = Math.PI; // one turn

/**
 * @param handTravel The hand's own travel in radians, clockwise positive. Never
 *   more than half way round, which is the longest shift with a name.
 * @param turnSign The prop's own turning direction, for its turns.
 * @returns The prop's turn in radians, clockwise positive, whole circles kept.
 */
export function shiftPropTurn(
  motionType: "pro" | "anti",
  handTravel: number,
  turns: number,
  turnSign: TurnSign
): number {
  const ownTurns = turnSign * turns * HALF_CIRCLE;
  if (motionType === "pro") return handTravel + ownTurns;
  // The extra turn is read off the hand, so a no-turn anti still goes the right
  // way when its stored direction is missing.
  const extraTurn = -Math.sign(handTravel) * HALF_CIRCLE;
  return handTravel + extraTurn + ownTurns;
}
