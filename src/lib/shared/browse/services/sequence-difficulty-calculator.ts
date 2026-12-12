/**
 * Sequence Difficulty Calculator
 *
 * Works out a sequence's level, 1 to 5, from its steps:
 * - Turn values (0, whole numbers, half values, floats, quarter turns)
 * - Orientation types (radial, non-radial, interradial)
 * - Where the hands go (a beat on the skewed grid)
 */

import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import { isVisibleMotion } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
import {
  analyzeDifficultyMotions,
  type DifficultyAnalysis,
  type DifficultyTrigger,
} from "@tka/render-composition";
import { beatUsesSkewedGrid, beatTouchesCenter } from "@tka/render-core";
import { HandSide } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";

export type { DifficultyAnalysis, DifficultyTrigger };

export function analyzeDifficulty(steps: StepData[]): DifficultyAnalysis {
  if (!steps || steps.length === 0) {
    return { level: 1, trigger: "none" };
  }

  const visibleMotions = [];
  let skewed = false;
  let center = false;
  for (const step of steps) {
    if (!step.motions) continue;

    // Invisible placeholders (blank beats / stripped hands after the
    // 2026-07-02 both-required flip) must not contribute — a decode-path
    // placeholder carrying a non-radial last-known orientation would
    // silently inflate the difficulty badge (Wave 0 straggler fix).
    const leftRaw = step.motions[HandSide.LEFT];
    const rightRaw = step.motions[HandSide.RIGHT];
    const leftMotion = isVisibleMotion(leftRaw) ? leftRaw : undefined;
    const rightMotion = isVisibleMotion(rightRaw) ? rightRaw : undefined;

    visibleMotions.push(leftMotion, rightMotion);
    skewed ||= beatUsesSkewedGrid(leftMotion, rightMotion);
    center ||= beatTouchesCenter(leftMotion, rightMotion);
  }
  return analyzeDifficultyMotions(visibleMotions, { skewed, center });
}

export function calculateDifficultyLevel(steps: StepData[]): number {
  return analyzeDifficulty(steps).level;
}
