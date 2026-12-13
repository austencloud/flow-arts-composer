import type { GridLocation } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import {
  HandSide,
  type Orientation,
} from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
import type {
  AssembleBuildOrder,
  BuilderPhase,
  BuilderStartPose,
  BuilderStep,
} from "../state/assemble-state.svelte";

export interface BuilderControlVisibility {
  readonly orientation: boolean;
  readonly motionSettings: boolean;
}

export function getBuilderControlVisibility(
  phase: BuilderPhase
): BuilderControlVisibility {
  return {
    orientation: phase === "placing",
    motionSettings:
      phase === "placing" || phase === "building" || phase === "animating",
  };
}

/**
 * The grid-shape and build-order chips are set up before the first tap and
 * hide once it lands. Beat by beat hands that tap's turn to a hand with no
 * start yet, which is idle again, so the phase alone would bring them back.
 */
export function showsSetupChips(state: {
  readonly phase: BuilderPhase;
  readonly canChangeGridMode: boolean;
  readonly startPoses: Partial<Record<HandSide, BuilderStartPose>>;
}): boolean {
  return (
    state.phase === "idle" &&
    state.canChangeGridMode &&
    Object.keys(state.startPoses).length === 0
  );
}

export interface InactiveHandPose {
  readonly position: GridLocation;
  readonly orientation: Orientation;
}

/**
 * Where the dimmed copy of the hand that is not active stands, at the beat the
 * active hand is on (`activeStepsDone` steps made). It then moves through its
 * own step at that beat while the active hand moves.
 *
 * One hand first draws it only while it has a step at that beat. Beat by beat
 * always draws it once it has a start: it moves next, so while the active hand
 * leads it waits where it is, at its start or at its last step's end.
 */
export function inactiveHandPose(
  otherSteps: readonly BuilderStep[],
  otherStart: BuilderStartPose | undefined,
  activeStepsDone: number,
  buildOrder: AssembleBuildOrder
): InactiveHandPose | null {
  const waits = buildOrder === "beat-by-beat";
  const last = otherSteps[otherSteps.length - 1];
  if (!last) {
    return waits && otherStart
      ? { position: otherStart.location, orientation: otherStart.orientation }
      : null;
  }
  // Past the other hand's last step it has no beat here, so it is not drawn.
  // Use > not >= so it stays while both hands are at the same count.
  if (activeStepsDone > otherSteps.length) {
    return waits
      ? { position: last.endLocation, orientation: last.endOrientation }
      : null;
  }
  if (activeStepsDone === 0) {
    const first = otherSteps[0]!;
    return {
      position: first.startLocation,
      orientation: first.startOrientation,
    };
  }
  const reached = otherSteps[activeStepsDone - 1]!;
  return { position: reached.endLocation, orientation: reached.endOrientation };
}

/**
 * The grid's tap points glow in the active hand's colour until that hand has
 * made its first move: before its start is placed (idle) and while its first
 * motion is being chosen (placing). Once it is building, the glow stops so
 * the grid is quiet while the sequence grows.
 */
export function targetsGlow(phase: BuilderPhase): boolean {
  return phase === "idle" || phase === "placing";
}

/**
 * The line in Assemble's empty picture area before the first tap names the
 * hand whose dots are glowing, so it follows the hand switch.
 */
export function firstTapLineKey(
  hand: HandSide | null | undefined
): "create_ui_assemble_tap_left_start" | "create_ui_assemble_tap_right_start" {
  return hand === HandSide.RIGHT
    ? "create_ui_assemble_tap_right_start"
    : "create_ui_assemble_tap_left_start";
}
