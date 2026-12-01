/**
 * card-redraw-wave — how a choreo card redraws when its sequence changes.
 *
 * A card that already shows a sequence and is handed a different one (Fuse's
 * Regenerate, a new variation, the next pick) redraws its cells on the
 * generation wave the step grid and the Generate preview use: a diagonal
 * front starting at the top-left cell, one band per row plus column
 * (`waveBandAt`). As the front reaches a cell, the old drawing leaves along
 * the wave's down-right axis, then the new one rises in with the step grid's
 * `stepCascade` keyframes. Ahead of the front the card still shows the old
 * sequence, behind it the new one, so the change reads as one sweep across
 * the card instead of every cell snapping on the same frame.
 *
 * The first paint does not wave (nothing was there to replace), and a cell
 * whose drawing did not change stays still. Reduced motion skips the wave:
 * the new drawing is shown at once.
 *
 * `LiveCardPictograph` plays it; the card's render engine stamps each live
 * cell with the moment the card changed and the cell's band, so cells that
 * finish preparing at slightly different moments still move as one front.
 */

import { DURATION, STAGGER } from "@austencloud/motion";
import { waveBandAt } from "#lib/shared/create/utils/grid-calculations.js";
import { motionDuration } from "#lib/shared/transitions/motion.js";

export const CARD_REDRAW_WAVE = {
  /** Gap between diagonal bands, the step grid's wave spacing. */
  bandMs: STAGGER.normal,
  /** The old drawing leaving (CSS: --duration-fast). */
  outMs: DURATION.fast,
  /** The new drawing arriving (CSS: --duration-dramatic). */
  inMs: DURATION.dramatic,
} as const;

/** Stamped on a live cell when its card changed to a different sequence. */
export interface CardRedrawWave {
  /** `performance.now()` when the card received the new sequence. */
  readonly startedAt: number;
  /** The cell's diagonal band: its zero-based row plus column. */
  readonly band: number;
}

/** The cell's band from its one-based card grid placement. */
export function cardRedrawBand(gridRow: number, gridColumn: number): number {
  return waveBandAt(Math.max(0, gridRow - 1), Math.max(0, gridColumn - 1));
}

/**
 * How long a cell keeps its old drawing before it leaves, measured from `now`.
 * Time the cell spent preparing its new drawing comes off the wait, so the
 * front stays straight; a cell that is late leaves at once.
 */
export function cardRedrawDelay(
  wave: CardRedrawWave | undefined,
  now: number
): number {
  if (!wave) return 0;
  const due = wave.startedAt + motionDuration(wave.band * CARD_REDRAW_WAVE.bandMs);
  return Math.max(0, Math.round(due - now));
}

/** False under reduced motion: the card shows the new drawing at once. */
export function cardRedrawWaveEnabled(): boolean {
  return motionDuration(CARD_REDRAW_WAVE.outMs) > 0;
}
