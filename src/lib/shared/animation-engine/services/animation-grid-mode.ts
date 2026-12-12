/**
 * Which grid the 2D animation draws behind the beat being played.
 *
 * A sequence carries one grid mode, taken from its first step. That is right
 * while every hand stays on one grid. Once a beat is skewed the grid follows
 * the beat instead: four points on a plain beat, all eight on a skewed one, as
 * the card's pictures and the 3D floor already show it.
 */
import { GridMode } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import {
  floorGridForStep,
  sequenceHasSkewedStep,
} from "#lib/shared/pictograph/grid/services/step-point-families.js";
import type {
  HandStepLocations,
  StepHands,
} from "#lib/shared/pictograph/grid/services/step-point-families.js";

interface GridSequence {
  readonly conjoined?: unknown;
  readonly steps?: readonly { readonly motions?: StepHands | null }[] | null;
}

function startOf(hand: HandStepLocations | null | undefined) {
  return hand ? { ...hand, endLocation: hand.startLocation } : null;
}

/**
 * The hands at `currentStep`, on the animation's clock: beat N runs from N to
 * N + 1, and before 1 the hands stand where the first beat starts.
 */
function handsAt(
  steps: readonly { readonly motions?: StepHands | null }[],
  currentStep: number
): StepHands | null {
  if (currentStep >= 1) {
    const index = Math.min(Math.floor(currentStep), steps.length) - 1;
    return steps[index]?.motions ?? null;
  }
  const first = steps[0]?.motions;
  return first
    ? { left: startOf(first.left), right: startOf(first.right) }
    : null;
}

/** Every grid a sequence can switch between while it plays. */
export const BEAT_GRID_MODES = [
  GridMode.DIAMOND,
  GridMode.BOX,
  GridMode.SKEWED,
] as const;

/** True when the grid under this sequence changes while it plays. */
export function gridFollowsBeat(
  sequence: GridSequence | null | undefined
): boolean {
  // Joined grids keep their own rule (`resolveAnimationGridJoin`).
  return (
    !!sequence?.steps &&
    !sequence.conjoined &&
    sequenceHasSkewedStep(sequence.steps)
  );
}

/**
 * The grid mode to draw at `currentStep`. `gridMode` comes back untouched for
 * a sequence with no skewed beat, and for modes that already draw every point.
 */
export function resolveAnimationGridMode<
  Mode extends GridMode | null | undefined,
>(
  sequence: GridSequence | null | undefined,
  gridMode: Mode,
  currentStep: number
): Mode | GridMode {
  if (gridMode && gridMode !== GridMode.DIAMOND && gridMode !== GridMode.BOX) {
    return gridMode;
  }
  if (!sequence?.steps || !gridFollowsBeat(sequence)) return gridMode;
  return floorGridForStep(
    handsAt(sequence.steps, currentStep),
    sequence.steps,
    gridMode === GridMode.BOX ? GridMode.BOX : GridMode.DIAMOND
  );
}
