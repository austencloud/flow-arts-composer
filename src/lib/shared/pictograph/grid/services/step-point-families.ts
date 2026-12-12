/**
 * Which of the eight ring points a step's hands use, and the grid to draw
 * under it. The 2D animation and the 3D floor share this, so both views change
 * their grid on the same beat.
 */
import { GridLocation } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";

/** One family of four points, or all eight where the hands touch both. */
export type StepGrid = "diamond" | "box" | "skewed";

/** What a hand's step is asked about. */
export interface HandStepLocations {
  readonly startLocation: GridLocation;
  readonly endLocation: GridLocation;
  /** False marks the placeholder of a hand that is not there; it has no point. */
  readonly isVisible?: boolean;
}

export interface StepHands {
  readonly left?: HandStepLocations | null;
  readonly right?: HandStepLocations | null;
}

const CARDINALS: ReadonlySet<GridLocation> = new Set([
  GridLocation.NORTH,
  GridLocation.EAST,
  GridLocation.SOUTH,
  GridLocation.WEST,
]);
const INTERCARDINALS: ReadonlySet<GridLocation> = new Set([
  GridLocation.NORTHEAST,
  GridLocation.SOUTHEAST,
  GridLocation.SOUTHWEST,
  GridLocation.NORTHWEST,
]);

/**
 * Which point families one step's hands touch. Asks only which of the eight
 * ring points are used; it is not the skew rule (that lives in render-core).
 * Null when no location is a ring point, for example the centre.
 */
export function stepPointFamilies(hands: StepHands): StepGrid | null {
  let cardinal = false;
  let intercardinal = false;
  for (const hand of [hands.left, hands.right]) {
    if (!hand || hand.isVisible === false) continue;
    for (const location of [hand.startLocation, hand.endLocation]) {
      if (CARDINALS.has(location)) cardinal = true;
      else if (INTERCARDINALS.has(location)) intercardinal = true;
    }
  }
  if (cardinal && intercardinal) return "skewed";
  if (cardinal) return "diamond";
  if (intercardinal) return "box";
  return null;
}

/** True when any step of the sequence touches both families. */
export function sequenceHasSkewedStep(
  steps: readonly { readonly motions?: StepHands | null }[]
): boolean {
  return steps.some(
    (step) => step.motions && stepPointFamilies(step.motions) === "skewed"
  );
}

/**
 * The grid to draw for the current step. A sequence with no skewed step keeps
 * its stored grid on every beat, so Levels 1 to 3 are untouched; otherwise the
 * grid follows the step.
 */
export function floorGridForStep(
  currentStep: StepHands | null | undefined,
  sequenceSteps: readonly { readonly motions?: StepHands | null }[],
  storedGrid: "diamond" | "box"
): StepGrid {
  if (!sequenceHasSkewedStep(sequenceSteps)) return storedGrid;
  return (currentStep ? stepPointFamilies(currentStep) : null) ?? storedGrid;
}
