/**
 * When a made LOOP's panel may ask the layout for a short tool panel.
 *
 * On a phone the made LOOP in the step grid is the picture that matters, so
 * while its panel shows, the tool panel shrinks to the height the bar and that
 * panel fill and the grid takes the rest. The ask stands down whenever
 * something else needs the tool panel's usual room.
 */

export interface MadeLoopFitInput {
  /** The made panel is what the workbench shows (not the film, all five, or the pickers). */
  showsMade: boolean;
  /** The stacked phone tier, where the made panel takes its compact form. */
  compact: boolean;
  /** Sequence Actions' drawer is open; it asks for its own height. */
  drawerOpen: boolean;
  /** A step is open in the editor, which takes the tool panel's place. */
  stepOpen: boolean;
  /** The height the made panel needs. Zero until it has been measured. */
  doneNeed: number;
  workbenchHeight: number;
  /** The part of the workbench under the bar. */
  stageHeight: number;
}

/**
 * The tool panel height to ask for, or zero for the usual split.
 *
 * A step opened from a made LOOP gets the editor's usual room: handed the made
 * panel's short height, the editor's speed row lay over Delete and Done, and
 * on the smallest phones Done could not be tapped.
 */
export function madeLoopPanelAsk({
  showsMade,
  compact,
  drawerOpen,
  stepOpen,
  doneNeed,
  workbenchHeight,
  stageHeight,
}: MadeLoopFitInput): number {
  if (!showsMade || !compact || drawerOpen || stepOpen) return 0;
  if (doneNeed <= 0 || workbenchHeight <= 0) return 0;
  // One pixel of slack keeps measurement rounding from squeezing the panel.
  return workbenchHeight - stageHeight + doneNeed + 1;
}
