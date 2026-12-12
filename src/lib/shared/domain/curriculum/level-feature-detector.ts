/**
 * Level Feature Detector
 *
 * Names the features that place a sequence above Level 3, for catalogs, which
 * only go that far. The level a sequence is given and shows on its badge comes
 * from `sequence-difficulty-calculator.ts`. Both read Levels 4 and 5 with the
 * same helpers; only this one also knows Levels 6 to 8.
 *
 * Features checked:
 *   L4 - interradial orientations (clockIn, clockOut, counterIn, counterOut)
 *        and quarter turns
 *   L5 - zeta/eta positions, skewed or 8point grid mode, a beat on the skewed
 *        grid by where its hands go
 *   L6 - center grid location ("c"), tau/terra positions, centric grid mode,
 *        hash motions (dash-)
 *   L7 - trigrid grid mode, or a grid join (`SequenceData.conjoined`): blue's
 *        hand on one grid and red's on a second grid beside it, or a dash+
 *   L8 - any motion/step carrying a `plane` field
 *
 * Levels 4 and 6 traded places in Aug 2026: interradials moved down to 4 and
 * the center point up to 6. See the `level-system` domain topic for why.
 *
 * Feature lists come from:
 *   - src/lib/shared/pictograph/grid/domain/enums/grid-enums.ts
 *   - src/lib/shared/pictograph/shared/domain/enums/pictograph-enums.ts
 *   - packages/domain/src/curriculum/knowledge-graph.ts
 */

import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import { sequenceGridJoin } from "#lib/shared/grid-join/sequence-grid-join.js";
import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import { isInterradial, isQuarterTurn } from "@tka/render-composition";
import { beatUsesSkewedGrid } from "@tka/render-core";

const CENTER_ORIENTATIONS = new Set([
  "centerN", "centerNE", "centerE", "centerSE",
  "centerS", "centerSW", "centerW", "centerNW",
]);

const HIGH_LEVEL_GRID_MODES = new Set([
  "centric", "skewed", "8point", "trigrid",
]);

const HASH_MOTION_TYPES = new Set(["hashIn", "hashOut"]);

export interface LevelFeatureReport {
  readonly beyondLevel3: boolean;
  readonly minLevel: number;
  readonly features: readonly string[];
}

interface MotionLike {
  startLocation?: string;
  endLocation?: string;
  startOrientation?: string;
  endOrientation?: string;
  motionType?: string;
  turns?: number | "fl";
  skewDir?: string | null;
  plane?: string;
  isVisible?: boolean;
}

interface StepLike {
  startPlacement?: string;
  endPlacement?: string;
  motions?: Record<string, MotionLike | undefined>;
  plane?: string;
}

export function detectLevelFeatures(sequence: SequenceData): LevelFeatureReport {
  const features: string[] = [];
  let minLevel = 1;

  const note = (level: number, feature: string) => {
    features.push(feature);
    if (level > minLevel) minLevel = level;
  };

  if (sequence.gridMode && HIGH_LEVEL_GRID_MODES.has(sequence.gridMode)) {
    const mode = sequence.gridMode;
    if (mode === "centric") note(6, `gridMode:${mode}`);
    else if (mode === "skewed" || mode === "8point") note(5, `gridMode:${mode}`);
    else if (mode === "trigrid") note(7, `gridMode:${mode}`);
  }

  // Only a well-formed join counts; a malformed stored value draws as one grid.
  const join = sequenceGridJoin(sequence);
  if (join) note(7, `conjoined:${join.toward}${join.steps}`);

  for (const step of sequence.steps as readonly StepData[]) {
    scanStep(step as unknown as StepLike, note);
  }

  return {
    beyondLevel3: minLevel >= 4,
    minLevel,
    features,
  };
}

function scanStep(step: StepLike, note: (level: number, feature: string) => void): void {
  if (step.plane) note(8, `step.plane:${step.plane}`);

  if (step.startPlacement) scanPosition(step.startPlacement, note);
  if (step.endPlacement) scanPosition(step.endPlacement, note);

  const motions = step.motions ?? {};
  const hands: MotionLike[] = [];
  for (const color of Object.keys(motions)) {
    const motion = motions[color];
    // invisible placeholder = hand not really there (both-required Step shape)
    if (!motion || motion.isVisible === false) continue;
    hands.push(motion);
    scanMotion(motion, color, note);
  }
  // Read from the hands' paths. A stored skew sign is never trusted for this.
  if (beatUsesSkewedGrid(hands[0], hands[1])) note(5, "step:skewedGrid");
}

function scanPosition(position: string, note: (level: number, feature: string) => void): void {
  if (position.startsWith("zeta")) note(5, `position:${position}`);
  else if (position.startsWith("eta")) note(5, `position:${position}`);
  else if (position.startsWith("tau")) note(6, `position:${position}`);
  else if (position.startsWith("terra")) note(6, `position:${position}`);
}

function scanMotion(
  motion: MotionLike,
  color: string,
  note: (level: number, feature: string) => void,
): void {
  if (motion.startLocation === "c") note(6, `${color}.startLocation:center`);
  if (motion.endLocation === "c") note(6, `${color}.endLocation:center`);

  if (motion.motionType && HASH_MOTION_TYPES.has(motion.motionType)) {
    note(6, `${color}.motionType:${motion.motionType}`);
  }

  for (const ori of [motion.startOrientation, motion.endOrientation]) {
    if (!ori) continue;
    if (isInterradial(ori)) note(4, `${color}.orientation:${ori}`);
    else if (CENTER_ORIENTATIONS.has(ori)) note(6, `${color}.orientation:${ori}`);
  }

  // Quarter turns are the defining L4 feature. Orientation alone almost always
  // catches them (a quarter turn lands interradial), but turns is the direct
  // signal and stays correct if a motion carries turns without orientations.
  if (isQuarterTurn(motion.turns)) {
    note(4, `${color}.turns:${motion.turns}`);
  }

  // A dash has no arc to measure, so here the stored sign is all there is.
  // Dash- is the hash, to or from the center (6). Dash+ and dash++ reach a
  // second grid (7). See "hand-path-modifier" in the domain glossary.
  if (motion.motionType === "dash") {
    if (motion.skewDir === "-") note(6, `${color}.dash-`);
    else if (motion.skewDir === "+") note(7, `${color}.dash+`);
  }

  if (motion.plane) note(8, `${color}.plane:${motion.plane}`);
}
