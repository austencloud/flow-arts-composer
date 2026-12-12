/**
 * Grid Mode Deriver
 *
 * Determines grid mode from motion data.
 *
 * CORRECTED LOGIC:
 * - Cardinal locations (N, E, S, W) in start/end positions = DIAMOND mode
 * - Box locations (NE, SE, SW, NW) in start/end positions = BOX mode
 */

import { GridLocation, GridMode } from "../domain/enums/grid-enums";
import type { GridData } from "../domain/models/grid-models";
import type { MotionData } from "../../shared/domain/models/motion-data";
import type { PictographData } from "../../shared/domain/models/pictograph-data";

const cardinalLocations: GridLocation[] = [
  GridLocation.NORTH,
  GridLocation.EAST,
  GridLocation.SOUTH,
  GridLocation.WEST,
];

const intercardinalLocations: GridLocation[] = [
  GridLocation.NORTHEAST,
  GridLocation.SOUTHEAST,
  GridLocation.SOUTHWEST,
  GridLocation.NORTHWEST,
];

export function usesDiamondLocations(motion: MotionData): boolean {
  return (
    cardinalLocations.includes(motion.startLocation) &&
    cardinalLocations.includes(motion.endLocation)
  );
}

export function usesBoxLocations(motion: MotionData): boolean {
  return (
    intercardinalLocations.includes(motion.startLocation) &&
    intercardinalLocations.includes(motion.endLocation)
  );
}

export function isSkewed(motion: MotionData): boolean {
  const startIsCardinal = cardinalLocations.includes(motion.startLocation);
  const endIsCardinal = cardinalLocations.includes(motion.endLocation);
  const startIsBox = intercardinalLocations.includes(motion.startLocation);
  const endIsBox = intercardinalLocations.includes(motion.endLocation);

  return (startIsCardinal && endIsBox) || (startIsBox && endIsCardinal);
}

/**
 * Determine grid mode from motion start/end locations.
 * CORRECTED: Cardinal locations = Diamond mode.
 */
export function deriveGridMode(leftMotion: MotionData, rightMotion: MotionData): GridMode {
  const leftIsDiamond = usesDiamondLocations(leftMotion);
  const rightIsDiamond = usesDiamondLocations(rightMotion);

  const leftIsBox = usesBoxLocations(leftMotion);
  const rightIsBox = usesBoxLocations(rightMotion);

  const leftIsSkewed = isSkewed(leftMotion);
  const rightIsSkewed = isSkewed(rightMotion);

  if (leftIsSkewed || rightIsSkewed) {
    return GridMode.SKEWED;
  }

  if ((leftIsDiamond && rightIsBox) || (leftIsBox && rightIsDiamond)) {
    return GridMode.SKEWED;
  }

  if (leftIsDiamond && rightIsDiamond) {
    return GridMode.DIAMOND;
  } else if (leftIsBox && rightIsBox) {
    return GridMode.BOX;
  } else {
    console.warn(
      "deriveGridMode: Unable to determine grid mode from motions. Defaulting to DIAMOND."
    );
    return GridMode.DIAMOND;
  }
}

/**
 * The grid one pictograph draws: the mode stamped on it, or else the one its
 * two hands' locations call for. A hand that is not there leaves the diamond.
 */
export function drawnGridMode(
  pictograph: Pick<PictographData, "gridMode" | "motions">
): GridMode {
  if (pictograph.gridMode) {
    const raw = pictograph.gridMode;
    const lower = raw.toLowerCase() as GridMode;
    const validModes: Set<string> = new Set(Object.values(GridMode));
    return validModes.has(lower) ? lower : raw;
  }

  const left = pictograph.motions?.left;
  const right = pictograph.motions?.right;
  if (!left || !right || left.isVisible === false || right.isVisible === false) {
    return GridMode.DIAMOND;
  }
  try {
    return deriveGridMode(left, right);
  } catch {
    return GridMode.DIAMOND;
  }
}

export function computeGridData(leftMotion: MotionData, rightMotion: MotionData): GridData {
  const gridMode = deriveGridMode(leftMotion, rightMotion);
  const gridData: GridData = { gridMode } as GridData;
  return gridData;
}
