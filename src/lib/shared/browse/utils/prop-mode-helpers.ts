/**
 * Prop Mode Helpers
 *
 * Utility functions for determining prop configuration display modes.
 * Used throughout the thumbnail rendering pipeline.
 */

import type { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";

/**
 * Check if user is in cat-dog mode (different props for each hand)
 */
export function isCatDogMode(
  leftPropType: PropType | undefined,
  rightPropType: PropType | undefined,
  catDogModeEnabled: boolean | undefined
): boolean {
  if (!catDogModeEnabled) return false;
  if (!leftPropType || !rightPropType) return false;
  return leftPropType !== rightPropType;
}
